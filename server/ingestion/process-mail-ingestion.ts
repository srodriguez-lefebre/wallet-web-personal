import { randomUUID } from "node:crypto";

import { and, eq, gte, isNull, lt, lte, ne, sql } from "drizzle-orm";

import { categoryReferenceQueries } from "../db/category-references.js";
import { roundMoney, scaleMoney } from "../../shared/money.js";
import { suggestionNote } from "../../shared/mail-installments.js";
import { categoryImportWarning } from "../../shared/record-review.js";
import { type DbClient } from "../db/client.js";
import { prepareRecordGoalWrites } from "../db/index.js";
import {
  accounts,
  creditCardRecords,
  creditCards,
  ingestionEvents,
  records,
  settings,
} from "../db/schema.js";
import { resolveFrozenRate, type FrozenRate } from "./exchange-rates.js";
import { normalizeMerchantTerm } from "./normalization.js";
import { routeCardNotice } from "./card-notice-routing.js";
import { completeCategoryResolution, resolveCategoryRules } from "./category-resolution.js";
import { pruneExpiredMetadata } from "./metadata.js";
export { resolveCategory } from "./category-resolution.js";

import type { MailIngestionInput } from "../../shared/schemas.js";
import type { BankExchangeRateProfile } from "../../shared/schemas/card-mail-settings.js";
import type { CurrencyCode, MailIngestionResult } from "../../shared/types.js";
export class IngestionInProgressError extends Error {}
function money(value: number) {
  return roundMoney(value).toFixed(2);
}
function rate(value: number) {
  return value.toFixed(6);
}
function addDays(date: Date, days: number) {
  return new Date(date.getTime() + days * 86400000);
}
function sanitizedPayload(input: MailIngestionInput) {
  const mask = (value: string | undefined) =>
    value ? `****${value.replace(/\D/g, "").slice(-4)}` : undefined;
  return {
    integration: input.integration,
    email: { ...input.email },
    transaction: {
      ...input.transaction,
      accountNumber: mask(input.transaction.accountNumber),
      destinationAccountNumber: mask(input.transaction.destinationAccountNumber),
    },
    destination: { ...input.destination },
  };
}
async function convert(
  db: DbClient,
  amount: number,
  from: CurrencyCode,
  to: CurrencyCode,
  occurredAt: Date,
  profile?: BankExchangeRateProfile,
) {
  const frozen = await resolveFrozenRate(
    db,
    from,
    to,
    occurredAt,
    profile ? { profile, amount } : undefined,
  );
  return frozen ? { amount: scaleMoney(amount, frozen.rate), frozen } : null;
}
function conversionNote(from: CurrencyCode, to: CurrencyCode, frozen: FrozenRate) {
  if (from === to) return undefined;
  const provenance = frozen.side
    ? `${frozen.source} ${frozen.side}, ${frozen.date.toISOString()}`
    : `${frozen.source}, ${frozen.date.toISOString().slice(0, 10)}`;
  return `${from}/${to} ${frozen.rate.toFixed(6)} (${provenance})`;
}
export async function processMailIngestion(
  db: DbClient,
  input: MailIngestionInput,
): Promise<MailIngestionResult> {
  await pruneExpiredMetadata(db);
  const eventId = randomUUID();
  const now = new Date();
  const occurredAt = new Date(input.transaction.occurredAt);
  const merchantNormalized = normalizeMerchantTerm(input.transaction.merchantRaw);
  // An abandoned worker may be retried after its lease; its old event ID cannot write again.
  await db
    .delete(ingestionEvents)
    .where(
      and(
        eq(ingestionEvents.idempotencyKey, input.idempotencyKey),
        eq(ingestionEvents.status, "processing"),
        lt(ingestionEvents.updatedAt, new Date(now.getTime() - 5 * 60000)),
      ),
    );
  const [claimed] = await db
    .insert(ingestionEvents)
    .values({
      id: eventId,
      idempotencyKey: input.idempotencyKey,
      source: sql`${input.transaction.source}`,
      status: "processing",
      merchantNormalized,
      amount: money(input.transaction.amount),
      currency: input.transaction.currency,
      occurredAt,
      emailMessageId: input.email.messageId,
      emailThreadId: input.email.threadId,
      emailSubject: input.email.subject,
      emailFrom: input.email.from,
      sanitizedPayload: sanitizedPayload(input),
      metadataExpiresAt: addDays(now, 90),
    })
    .onConflictDoNothing()
    .returning();
  if (!claimed) {
    const [existing] = await db
      .select()
      .from(ingestionEvents)
      .where(eq(ingestionEvents.idempotencyKey, input.idempotencyKey))
      .limit(1);
    if (existing?.status === "processing")
      throw new IngestionInProgressError("Ingestion is still processing");
    return {
      status: "already_processed",
      recordId: existing?.recordId ?? undefined,
      creditCardRecordId: existing?.creditCardRecordId ?? undefined,
    };
  }
  try {
    if (input.transaction.amount === 0) {
      await db
        .update(ingestionEvents)
        .set({
          status: "completed",
          action: "ignored",
          completedAt: now,
          updatedAt: now,
        })
        .where(eq(ingestionEvents.id, eventId));
      return { status: "ignored" };
    }
    const isCredit = input.transaction.paymentType === "credit_card";
    const isTransfer = input.transaction.paymentType === "transfer";
    const routing = isCredit ? await routeCardNotice(db, input) : undefined;
    const destination = routing?.destination ?? input.destination;
    const [account] = destination.accountId
      ? await db
          .select()
          .from(accounts)
          .where(
            and(
              eq(accounts.id, destination.accountId),
              isNull(accounts.deletedAt),
              eq(accounts.isActive, true),
            ),
          )
          .limit(1)
      : [];
    const [destinationAccount] =
      isTransfer && destination.destinationAccountId
        ? await db
            .select()
            .from(accounts)
            .where(
              and(
                eq(accounts.id, destination.destinationAccountId),
                isNull(accounts.deletedAt),
                eq(accounts.isActive, true),
              ),
            )
            .limit(1)
        : [];
    if (
      isTransfer &&
      destination.destinationAccountId &&
      (!account || !destinationAccount || destinationAccount.id === account.id)
    ) {
      throw new Error("Invalid owned transfer destination or source account");
    }
    const isOwnedTransfer = Boolean(isTransfer && destinationAccount);
    const recordType = isOwnedTransfer ? "transfer" : "expense";
    const paymentType =
      input.transaction.paymentType === "credit_card" ? "credit" : input.transaction.paymentType;
    const [card] =
      isCredit && destination.creditCardId
        ? await db
            .select()
            .from(creditCards)
            .where(and(eq(creditCards.id, destination.creditCardId), isNull(creditCards.deletedAt)))
            .limit(1)
        : [];
    const accountWasInvalid = Boolean(destination.accountId && !account);
    const cardWasInvalid = Boolean(isCredit && destination.creditCardId && !card);
    const merchantRaw = input.transaction.merchantRaw;
    const categoryLookup = isOwnedTransfer
      ? {
          categoryId: undefined,
          merchantName: merchantRaw,
          source: "transfer" as const,
          needsReview: false,
        }
      : await resolveCategoryRules(db, merchantRaw, !isTransfer);
    const canonicalMerchantNormalized = normalizeMerchantTerm(categoryLookup.merchantName);
    // Keep existing credit fingerprints stable; bank methods cannot collide with them.
    const targetKey = `account:${account?.id ?? "none"}|card:${card?.id ?? "none"}${isCredit ? "" : `|method:${paymentType}|destination:${destinationAccount?.id ?? "none"}`}`;
    const fingerprint = [
      input.transaction.currency,
      money(input.transaction.amount),
      canonicalMerchantNormalized,
      targetKey,
    ].join("|");
    const duplicateWindowStart = new Date(occurredAt.getTime() - 10 * 60000);
    const duplicateWindowEnd = new Date(occurredAt.getTime() + 10 * 60000);
    const duplicateWhere = and(
      eq(ingestionEvents.fingerprint, fingerprint),
      ne(ingestionEvents.source, sql`${input.transaction.source}`),
      eq(ingestionEvents.status, "completed"),
      gte(ingestionEvents.occurredAt, duplicateWindowStart),
      lte(ingestionEvents.occurredAt, duplicateWindowEnd),
    );
    const findDuplicate = () => db.select().from(ingestionEvents).where(duplicateWhere).limit(1);
    const completeDuplicate = async (duplicateId: string): Promise<MailIngestionResult> => {
      const completed = await db
        .update(ingestionEvents)
        .set({
          status: "completed",
          action: "duplicate",
          duplicateOfId: duplicateId,
          fingerprint,
          targetKey,
          merchantNormalized: canonicalMerchantNormalized,
          completedAt: now,
          updatedAt: now,
        })
        .where(and(eq(ingestionEvents.id, eventId), eq(ingestionEvents.status, "processing")))
        .returning({ id: ingestionEvents.id });
      if (!completed.length) throw new IngestionInProgressError("Ingestion claim expired");
      return { status: "duplicate", duplicateOfId: duplicateId };
    };
    const [duplicate] = await findDuplicate();
    if (duplicate) return await completeDuplicate(duplicate.id);
    const [settingsRow] = await db.select().from(settings).limit(1);
    const category = await completeCategoryResolution(
      db,
      categoryLookup,
      merchantRaw,
      !isTransfer && !settingsRow?.localClassificationOnly,
    );
    console.info(
      JSON.stringify({
        event: "mail_category_classification",
        ingestionEventId: eventId,
        source: category.source,
        categoryId: category.categoryId,
        suggestedCategoryId: category.suggestedCategoryId,
        needsReview: category.needsReview,
        reason: category.reason,
        modelAttempt: category.modelAttempt,
      }),
    );
    const primaryCurrency = (settingsRow?.primaryCurrency ?? "UYU") as CurrencyCode;
    const warnings = routing?.warning ? [routing.warning] : [];
    const conversions = new Map<CurrencyCode, ReturnType<typeof convert>>();
    const convertTo = (currency: CurrencyCode) => {
      const existing = conversions.get(currency);
      if (existing) return existing;
      const pending = convert(
        db,
        input.transaction.amount,
        input.transaction.currency,
        currency,
        occurredAt,
        routing?.rateProfile,
      );
      conversions.set(currency, pending);
      return pending;
    };
    const primary = await convertTo(primaryCurrency);
    const accountConversion = account ? await convertTo(account.currency as CurrencyCode) : null;
    const cardConversion = card ? await convertTo(card.limitCurrency as CurrencyCode) : null;
    const destinationConversion = destinationAccount
      ? await convertTo(destinationAccount.currency as CurrencyCode)
      : null;
    [
      primary?.frozen,
      accountConversion?.frozen,
      cardConversion?.frozen,
      destinationConversion?.frozen,
    ].forEach((item) => {
      if (item?.warning && !warnings.includes(item.warning)) warnings.push(item.warning);
    });
    const unavailableConversion =
      !primary ||
      (account && !accountConversion) ||
      (card && !cardConversion) ||
      (destinationAccount && !destinationConversion);
    if (unavailableConversion && routing?.rateProfile)
      warnings.push(
        `No valid exchange rate for ${routing.rateProfile}; review the converted amounts.`,
      );
    if (!isCredit && !account)
      warnings.push(
        "Bank account mapping unavailable; assign the correct account before confirming this notice.",
      );
    // A transfer notice identifies its destination, not the merchant's activity.
    // An external destination or generic category does not invalidate a mapped origin.
    const categoryRequiresReview = !isTransfer && category.needsReview;
    if (categoryRequiresReview && category.source !== "user_suggestion")
      warnings.push(categoryImportWarning);
    const hint = isCredit ? input.transaction.suggestedInstallments : undefined;
    if (hint) warnings.push(suggestionNote(hint));
    const requiresReview =
      Boolean(hint) ||
      accountWasInvalid ||
      cardWasInvalid ||
      (isCredit ? !card : !account) ||
      unavailableConversion ||
      categoryRequiresReview;
    const effectiveAccount = isOwnedTransfer
      ? account
      : !accountWasInvalid && (isCredit ? Boolean(card) : true) && accountConversion
        ? account
        : undefined;
    const effectiveCard = cardConversion ? card : undefined;
    const noteParts = [
      input.transaction.sourceLabel || `Imported from ${input.transaction.source}`,
      isCredit && input.transaction.source === "itau_credit_card"
        ? `Merchant: ${input.transaction.merchantRaw}`
        : undefined,
      isTransfer && input.transaction.source === "itau_payment"
        ? `Payment to: ${input.transaction.merchantRaw} · ${input.transaction.currency} ${money(input.transaction.amount)} · from ${input.transaction.accountNumber ? `****${input.transaction.accountNumber.replace(/\D/g, "").slice(-4)}` : "unknown account"}`
        : undefined,
      primary && conversionNote(input.transaction.currency, primaryCurrency, primary.frozen),
      accountConversion &&
        account &&
        conversionNote(
          input.transaction.currency,
          account.currency as CurrencyCode,
          accountConversion.frozen,
        ),
      cardConversion &&
        card &&
        conversionNote(
          input.transaction.currency,
          card.limitCurrency as CurrencyCode,
          cardConversion.frozen,
        ),
    ].filter(Boolean);
    const importHistory = [
      ...warnings,
      isCredit && (cardWasInvalid || (!card && input.transaction.cardNumber))
        ? `Unknown card: ${input.transaction.cardAlias || input.transaction.cardNumber}`
        : undefined,
      accountWasInvalid ? `Unknown account: ${destination.accountId}` : undefined,
      unavailableConversion
        ? "Currency conversion unavailable; unresolved amounts remain under review."
        : undefined,
    ].filter(Boolean);
    if (destinationConversion && destinationAccount) {
      noteParts.push(
        conversionNote(
          input.transaction.currency,
          destinationAccount.currency as CurrencyCode,
          destinationConversion.frozen,
        ),
      );
    }
    if (isTransfer && input.transaction.destinationAccountNumber) {
      noteParts.push(
        `Destination: ${input.transaction.destinationBank || "bank"} · ${input.transaction.destinationAccountNumber}`,
      );
    }
    const recordId =
      effectiveAccount || !effectiveCard || requiresReview ? randomUUID() : undefined;
    const cardRecordId = effectiveCard ? randomUUID() : undefined;
    const goalWrites = recordId
      ? await prepareRecordGoalWrites(db, recordId, {
          type: recordType,
          amount: input.transaction.amount,
          currency: input.transaction.currency,
          accountId: effectiveAccount?.id,
          accountAmount: effectiveAccount ? accountConversion?.amount : undefined,
          destinationAccountId: destinationAccount?.id,
          destinationAmount: destinationConversion?.amount,
          creditCardId: effectiveCard?.id,
          categoryId: category.categoryId,
          counterpartyName: category.merchantName,
          paymentType,
          paymentStatus: requiresReview ? "needs_review" : "cleared",
          exchangeRateToPrimary: primary?.frozen.rate ?? 0,
          occurredAt: occurredAt.toISOString(),
          tagIds: [],
          amountInLimitCurrency: effectiveCard ? cardConversion?.amount : undefined,
          exchangeRateToLimitCurrency: effectiveCard ? cardConversion?.frozen.rate : undefined,
        })
      : null;
    for (const warning of goalWrites?.warnings ?? []) {
      if (!warnings.includes(warning)) warnings.push(warning);
      importHistory.push(warning);
    }
    const note = [...new Set(noteParts.filter(Boolean))].join(" | ");
    const recordInsert = recordId
      ? db.insert(records).values({
          id: recordId,
          type: recordType,
          amount: money(input.transaction.amount),
          currency: input.transaction.currency,
          accountId: effectiveAccount?.id ?? null,
          accountAmount:
            effectiveAccount && accountConversion ? money(accountConversion.amount) : null,
          creditCardId: effectiveCard?.id ?? null,
          destinationAccountId: destinationAccount?.id ?? null,
          destinationAmount: destinationConversion ? money(destinationConversion.amount) : null,
          categoryId: category.categoryId,
          counterpartyName: category.merchantName,
          paymentType,
          paymentStatus: requiresReview ? "needs_review" : "cleared",
          exchangeRateToPrimary: rate(primary?.frozen.rate ?? 0),
          amountInLimitCurrency:
            effectiveCard && cardConversion ? money(cardConversion.amount) : null,
          exchangeRateToLimitCurrency:
            effectiveCard && cardConversion ? rate(cardConversion.frozen.rate) : null,
          occurredAt,
          note,
          importMerchant: input.transaction.merchantRaw,
          importHistory: [
            ...new Set(importHistory.filter((part): part is string => Boolean(part))),
          ],
        })
      : null;
    const cardInsert =
      cardRecordId && effectiveCard && cardConversion && category.categoryId
        ? db.insert(creditCardRecords).values({
            id: cardRecordId,
            creditCardId: effectiveCard.id,
            walletRecordId: recordId ?? null,
            kind: "purchase",
            amount: money(input.transaction.amount),
            currency: input.transaction.currency,
            amountInLimitCurrency: money(cardConversion.amount),
            exchangeRateToLimitCurrency: rate(cardConversion.frozen.rate),
            categoryId: category.categoryId,
            counterpartyName: category.merchantName,
            note,
            accountId: effectiveAccount?.id ?? null,
            accountAmount:
              effectiveAccount && accountConversion ? money(accountConversion.amount) : null,
            accountImpactAtCreation: Boolean(effectiveAccount),
            occurredAt,
          })
        : null;
    const eventUpdate = db
      .update(ingestionEvents)
      .set({
        status: "completed",
        action: requiresReview ? "needs_review" : "created",
        fingerprint,
        targetKey,
        merchantNormalized: canonicalMerchantNormalized,
        recordId: recordId ?? null,
        creditCardRecordId: cardRecordId ?? null,
        sanitizedPayload: { ...sanitizedPayload(input), classification: category },
        completedAt: now,
        updatedAt: now,
      })
      .where(eq(ingestionEvents.id, eventId));
    const claimLock = db
      .update(ingestionEvents)
      .set({ updatedAt: new Date() })
      .where(and(eq(ingestionEvents.id, eventId), eq(ingestionEvents.status, "processing")));
    const claimGuard = db.execute(
      sql`SELECT 1 / count(*)::int AS owned FROM ${ingestionEvents} WHERE id = ${eventId}::uuid AND status = 'processing'`,
    );
    const cardLocks = effectiveCard
      ? [
          db
            .update(creditCards)
            .set({ updatedAt: new Date() })
            .where(eq(creditCards.id, effectiveCard.id)),
        ]
      : [];
    const bankAccountIds = [
      ...new Set(
        [effectiveAccount?.id, destinationAccount?.id].filter((id): id is string => Boolean(id)),
      ),
    ].sort();
    const bankReferences = bankAccountIds.length
      ? [
          db.execute(
            sql`SELECT id FROM ${accounts} WHERE id IN (${sql.join(
              bankAccountIds.map((id) => sql`${id}::uuid`),
              sql`, `,
            )}) ORDER BY id FOR UPDATE`,
          ),
          db.execute(sql`SELECT 1 / CASE WHEN count(*) = ${bankAccountIds.length} THEN 1 ELSE 0 END AS valid_bank_accounts
        FROM ${accounts} WHERE id IN (${sql.join(
          bankAccountIds.map((id) => sql`${id}::uuid`),
          sql`, `,
        )}) AND is_active AND deleted_at IS NULL`),
        ]
      : [];
    // Serialize matching cross-source notifications before rechecking the window.
    // Separate statements let READ COMMITTED see the prior worker's commit after
    // the advisory lock wait; no financial query runs if the guard finds a match.
    const fingerprintLock = db.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${fingerprint}, 0))`,
    );
    const duplicateGuard = db.execute(sql`SELECT 1 / CASE WHEN EXISTS (
      SELECT 1 FROM ${ingestionEvents} WHERE ${duplicateWhere}
    ) THEN 0 ELSE 1 END AS unique_notification`);
    try {
      await db.batch([
        ...categoryReferenceQueries(db, [category.categoryId]),
        fingerprintLock,
        ...cardLocks,
        ...bankReferences,
        claimLock,
        claimGuard,
        duplicateGuard,
        ...(goalWrites?.lockQueries ?? []),
        ...(recordInsert ? [recordInsert] : []),
        ...(cardInsert ? [cardInsert] : []),
        ...(goalWrites?.queries ?? []),
        eventUpdate,
      ] as unknown as Parameters<DbClient["batch"]>[0]);
    } catch (error) {
      const failure = error as {
        code?: string;
        cause?: {
          code?: string;
        };
      };
      if (failure.code === "22012" || failure.cause?.code === "22012") {
        const [concurrentDuplicate] = await findDuplicate();
        if (concurrentDuplicate) return await completeDuplicate(concurrentDuplicate.id);
      }
      throw error;
    }
    return {
      status: requiresReview ? "needs_review" : "created",
      recordId,
      creditCardRecordId: cardRecordId,
      warnings: warnings.length ? warnings : undefined,
    };
  } catch (error) {
    await db
      .delete(ingestionEvents)
      .where(and(eq(ingestionEvents.id, eventId), eq(ingestionEvents.status, "processing")));
    throw error;
  }
}
