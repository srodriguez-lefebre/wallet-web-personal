import { and, eq, isNull, sql } from "drizzle-orm";

import { installmentAmount, schedule } from "../../../shared/card-installments.js";
import { conflictError, validationError } from "../../api/errors.js";
import { batchAssert } from "../batch.js";
import { mapCreditCard, toNumeric } from "../mappers.js";
import { isPgError } from "../pg-error.js";
import { creditCards, creditCardRecords } from "../schema.js";
import { cardStatementSyncQueries } from "./cycles.js";
import { lockCreditCard } from "./guards.js";

import type { Db, NewRecord } from "../input-types.js";
import type { PurchasePlan } from "../../../shared/schemas/records.js";

type Original = typeof creditCardRecords.$inferSelect;
type Terms = typeof creditCards.$inferSelect;
type Purchase = Pick<
  Original,
  "id" | "walletRecordId" | "occurredAt" | "amount" | "accountAmount" | "amountInLimitCurrency"
>;

// Both the record editor and the independent reschedule action execute these
// writes under the same card lock, before synchronizing statements.
function scheduleWrites(
  db: Db,
  card: Terms,
  row: Purchase,
  input: PurchasePlan,
  previous?: Original,
) {
  const { id } = row;
  const cardId = card.id;
  const { count } = input;
  const deferred = count > 1 && input.deferred;
  const original = previous?.installment;
  const total = original?.total ?? Number(row.amount);
  const limitTotal = original?.limitTotal ?? Number(row.amountInLimitCurrency);
  const accountTotal =
    original?.accountTotal ?? (row.accountAmount === null ? undefined : Number(row.accountAmount));
  if (!card.isActive || card.deletedAt) throw validationError("Select an active credit card.");
  if (Math.round(Math.min(total, limitTotal, accountTotal ?? total) * 100) < count)
    throw validationError("Each installment must be at least one cent in each currency");
  const parts = schedule(mapCreditCard(card), row.occurredAt.toISOString(), total, count, deferred);
  if (input.expectedClose && Date.parse(input.expectedClose) !== Date.parse(parts[0]!.close))
    throw conflictError("The billing cycle changed. Review the schedule again.");
  const values = parts.map(({ amount, close, due }, i) => ({
    installment:
      count === 1
        ? null
        : {
            root: id,
            number: i + 1,
            count,
            linked: Boolean(row.walletRecordId),
            total,
            limitTotal,
            accountTotal,
            close,
            due,
            deferred,
            closingDay: card.closingDay,
            dueDay: card.dueDay,
            billingTimeZone: card.billingTimeZone,
          },
    cycleRule: null,
    statementId: null,
    amount: toNumeric(amount),
    amountInLimitCurrency: toNumeric(installmentAmount(limitTotal, count, i)),
    accountAmount:
      accountTotal === undefined ? null : toNumeric(installmentAmount(accountTotal, count, i)),
    updatedAt: new Date(),
  }));
  const group = sql`p.credit_card_id=${cardId}::uuid AND (p.id=${id}::uuid OR p.installment->>'root'=${id}::text)`;
  const dates = JSON.stringify(parts.map((p) => p.close));
  return [
    batchAssert(
      db,
      sql`EXISTS(SELECT 1 FROM credit_card_records p JOIN credit_cards c ON c.id=p.credit_card_id
    WHERE p.id=${id}::uuid AND p.deleted_at IS NULL AND p.kind='purchase'
    AND c.id=${cardId}::uuid AND c.is_active AND c.deleted_at IS NULL AND c.closing_day=${card.closingDay}
    AND c.due_day=${card.dueDay} AND c.billing_time_zone=${card.billingTimeZone} AND c.limit_currency=${card.limitCurrency}
    AND p.wallet_record_id IS NOT DISTINCT FROM ${row.walletRecordId}::uuid
    AND p.amount=${row.amount}::numeric AND p.amount_in_limit_currency=${row.amountInLimitCurrency}::numeric
    AND p.account_amount IS NOT DISTINCT FROM ${row.accountAmount}::numeric
    AND date_trunc('milliseconds',p.occurred_at)=${row.occurredAt.toISOString()}::timestamptz
    AND ${previous ? sql`date_trunc('milliseconds',p.updated_at)=${previous.updatedAt.toISOString()}::timestamptz` : sql`true`}
    AND p.installment IS NOT DISTINCT FROM ${original ? JSON.stringify(original) : null}::jsonb)
    AND NOT EXISTS(SELECT 1 FROM credit_card_records r WHERE r.original_record_id=${id}::uuid AND r.deleted_at IS NULL)
    AND NOT EXISTS(SELECT 1 FROM credit_card_payments pay JOIN credit_card_statements s ON s.id=pay.statement_id
      WHERE pay.credit_card_id=${cardId}::uuid AND pay.deleted_at IS NULL AND (
       EXISTS(SELECT 1 FROM credit_card_records p WHERE ${group} AND p.deleted_at IS NULL AND p.statement_id=s.id)
       OR s.cycle_end IN (SELECT value::timestamptz FROM jsonb_array_elements_text(${dates}::jsonb))))`,
    ),
    db.execute(sql`SELECT set_config('wallet.scheduling','on',true)`),
    db.execute(
      sql`UPDATE credit_card_records p SET deleted_at=now() WHERE ${group} AND id<>${id}::uuid AND deleted_at IS NULL`,
    ),
    db.update(creditCardRecords).set(values[0]!).where(eq(creditCardRecords.id, id)),
    ...(count > 1
      ? [
          db.execute(sql`INSERT INTO credit_card_records(credit_card_id,kind,amount,currency,amount_in_limit_currency,exchange_rate_to_limit_currency,category_id,counterparty_name,note,account_id,account_amount,account_impact_at_creation,occurred_at,installment)
     SELECT p.credit_card_id,'purchase',v.amount,p.currency,v."amountInLimitCurrency",p.exchange_rate_to_limit_currency,p.category_id,p.counterparty_name,p.note,p.account_id,v."accountAmount",p.account_impact_at_creation,p.occurred_at,v.installment
     FROM credit_card_records p CROSS JOIN jsonb_to_recordset(${JSON.stringify(values.slice(1))}::jsonb)
       v(amount numeric,"amountInLimitCurrency" numeric,"accountAmount" numeric,installment jsonb)
     WHERE p.id=${id}::uuid`),
        ]
      : []),
    db.execute(sql`SELECT set_config('wallet.scheduling','off',true)`),
  ];
}

export function recordScheduleWrites(
  db: Db,
  card: Terms | undefined,
  id: string,
  walletRecordId: string,
  input: NewRecord,
  plan: PurchasePlan,
) {
  if (
    !card ||
    !input.creditCardId ||
    card.id !== input.creditCardId ||
    input.type !== "expense" ||
    input.paymentType !== "credit" ||
    !input.categoryId ||
    input.paymentStatus === "cancelled" ||
    plan.count < 2
  )
    throw validationError("Installments require an active credit purchase and category.");
  return scheduleWrites(
    db,
    card,
    {
      id,
      walletRecordId,
      occurredAt: new Date(input.occurredAt),
      amount: toNumeric(input.amount),
      amountInLimitCurrency: toNumeric(input.amountInLimitCurrency ?? input.amount),
      accountAmount: input.accountId ? toNumeric(input.accountAmount ?? input.amount) : null,
    },
    plan,
  );
}

export async function schedulePurchase(
  db: Db,
  cardId: string,
  id: string,
  input: PurchasePlan & { total: number },
) {
  const [[row], [card]] = await db.batch([
    db
      .select()
      .from(creditCardRecords)
      .where(
        and(
          eq(creditCardRecords.id, id),
          eq(creditCardRecords.creditCardId, cardId),
          isNull(creditCardRecords.deletedAt),
        ),
      ),
    db.select().from(creditCards).where(eq(creditCards.id, cardId)),
  ]);
  if (!row || !card || row.kind !== "purchase" || (row.installment && row.installment.root !== id))
    throw validationError("Select the original purchase on an active card");
  if ((row.installment?.total ?? Number(row.amount)) !== input.total)
    throw conflictError("Purchase changed. Refresh and try again.");
  try {
    await db.batch([
      lockCreditCard(db, cardId),
      ...scheduleWrites(db, card, row, input, row),
      ...cardStatementSyncQueries(db, cardId),
    ]);
  } catch (error) {
    if (isPgError(error, "22012"))
      throw conflictError(
        "Check for payments, refunds or changes to this purchase before rescheduling.",
      );
    throw error;
  }
  return { saved: true as const };
}
