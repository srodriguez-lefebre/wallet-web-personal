import { randomUUID } from "node:crypto";

import { and, eq, isNull, sql } from "drizzle-orm";

import { installmentAmount, schedule } from "../../../shared/card-installments.js";
import { conflictError, validationError } from "../../api/errors.js";
import { batchAssert } from "../batch.js";
import { mapCreditCard, toNumeric } from "../mappers.js";
import { isPgError } from "../pg-error.js";
import { creditCards, creditCardRecords } from "../schema.js";
import { cardStatementSyncQueries } from "./cycles.js";
import { lockCreditCard } from "./guards.js";

import type { Db } from "../input-types.js";

export async function schedulePurchase(
  db: Db,
  cardId: string,
  id: string,
  input: { count: number; deferred: boolean; total: number },
) {
  const [row] = await db
    .select()
    .from(creditCardRecords)
    .where(
      and(
        eq(creditCardRecords.id, id),
        eq(creditCardRecords.creditCardId, cardId),
        isNull(creditCardRecords.deletedAt),
      ),
    );
  const [card] = await db.select().from(creditCards).where(eq(creditCards.id, cardId));
  if (
    !row ||
    !card?.isActive ||
    row.kind !== "purchase" ||
    (row.installment && row.installment.root !== id)
  )
    throw validationError("Select the original purchase on an active card");
  const { count, deferred } = input;
  const total = row.installment?.total ?? Number(row.amount),
    limitTotal = row.installment?.limitTotal ?? Number(row.amountInLimitCurrency),
    accountTotal =
      row.installment?.accountTotal ??
      (row.accountAmount === null ? undefined : Number(row.accountAmount));
  if (total !== input.total) throw conflictError("Purchase changed. Refresh and try again.");
  if (Math.min(total, limitTotal, accountTotal ?? total) * 100 + 0.00001 < count)
    throw validationError("Each installment must be at least one cent in each currency");
  const parts = schedule(mapCreditCard(card), row.occurredAt.toISOString(), total, count, deferred);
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
          },
    statementId: null,
    amount: toNumeric(amount),
    amountInLimitCurrency: toNumeric(installmentAmount(limitTotal, count, i)),
    accountAmount:
      accountTotal === undefined ? null : toNumeric(installmentAmount(accountTotal, count, i)),
    updatedAt: new Date(),
  }));
  const group = sql`p.credit_card_id=${cardId}::uuid AND (p.id=${id}::uuid OR p.installment->>'root'=${id}::text)`;
  // Reject changes to both the source and destination cycles once payments exist.
  const dates = JSON.stringify(
    (count === 1
      ? schedule(mapCreditCard(card), row.occurredAt.toISOString(), total, 1, false)
      : parts
    ).map((p) => p.close),
  );
  try {
    await db.batch([
      lockCreditCard(db, cardId),
      batchAssert(
        db,
        sql`EXISTS(SELECT 1 FROM credit_card_records p JOIN credit_cards c ON c.id=p.credit_card_id WHERE p.id=${id}::uuid AND c.id=${cardId}::uuid AND c.is_active AND c.closing_day=${card.closingDay} AND c.due_day=${card.dueDay} AND p.deleted_at IS NULL AND date_trunc('milliseconds',p.updated_at)=${row.updatedAt.toISOString()}::timestamptz AND p.installment IS NOT DISTINCT FROM ${row.installment ? JSON.stringify(row.installment) : null}::jsonb)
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
            db.insert(creditCardRecords).values(
              values.slice(1).map((v) => ({
                ...row,
                ...v,
                id: randomUUID(),
                walletRecordId: null,
                createdAt: new Date(),
              })),
            ),
          ]
        : []),
      ...cardStatementSyncQueries(db, cardId),
    ] as unknown as Parameters<Db["batch"]>[0]);
  } catch (error) {
    if (isPgError(error, "22012"))
      throw conflictError(
        "Check for payments, refunds or changes to this purchase before rescheduling.",
      );
    throw error;
  }
  return { saved: true as const };
}
