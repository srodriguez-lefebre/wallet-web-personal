import { and, desc, eq, isNull, sql } from "drizzle-orm";

import {
  cardActivitySchema,
  cardScheduleSchema,
  type CardActivityQuery,
  type ScheduleQuery,
} from "../../../shared/card-read-contract.js";
import { namedBatch } from "../batch.js";
import { mapCreditCardRecord, mapCreditCardPayment, mapCreditCardStatement } from "../mappers.js";
import {
  creditCardRecords as records,
  creditCardPayments as payments,
  creditCardStatements as statements,
} from "../schema.js";
import { effectivePositions } from "./positions.js";

import type { Db } from "../input-types.js";

// A receipt remains bounded by 60 installments even on a card with years of
// history. FIFO runs on the entire statement, never only the selected purchase.
export async function getCardSchedule(
  db: Db,
  cardId: string,
  query: ScheduleQuery,
  now = new Date(),
) {
  const root = sql`(SELECT coalesce((m.installment->>'root')::uuid,m.id) FROM credit_card_records m
   WHERE m.credit_card_id=${cardId}::uuid AND m.deleted_at IS NULL AND m.kind='purchase'
     AND ${query.movementId ? sql`m.id=${query.movementId}::uuid` : sql`m.wallet_record_id=${query.walletId!}::uuid`})`;
  const rows = await namedBatch(db, {
    isolation: db.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`),
    items: db
      .select()
      .from(records)
      .where(
        and(
          eq(records.creditCardId, cardId),
          isNull(records.deletedAt),
          sql`coalesce((${records.installment}->>'root')::uuid,${records.id})=${root}`,
        ),
      )
      .orderBy(sql`(${records.installment}->>'number')::int`)
      .limit(60),
    positions: db.execute(sql`WITH ${effectivePositions(now, sql`credit_card_id=${cardId}::uuid`)}
      SELECT id,round(paid*amount/nullif(amount_in_limit_currency,0),2) AS paid,round(remaining,2) AS remaining FROM card_positions WHERE coalesce((installment->>'root')::uuid,id)=${root}`),
    locks: db.execute(sql`SELECT CASE
     WHEN NOT EXISTS(SELECT 1 FROM credit_cards WHERE id=${cardId} AND deleted_at IS NULL AND is_active) THEN 'archived'
     WHEN EXISTS(SELECT 1 FROM credit_card_records r WHERE r.original_record_id=${root} AND r.deleted_at IS NULL) THEN 'refund'
     WHEN EXISTS(SELECT 1 FROM credit_card_records m JOIN credit_card_payments p ON p.statement_id=m.statement_id
       WHERE m.deleted_at IS NULL AND p.deleted_at IS NULL AND coalesce((m.installment->>'root')::uuid,m.id)=${root}) THEN 'payment'
     ELSE NULL END AS reason`),
  });
  if (!rows.items.length) return null;
  const positions = new Map(rows.positions.rows.map((row) => [String(row.id), row]));
  return cardScheduleSchema.parse({
    parts: rows.items.map((row) => {
      const position = positions.get(row.id);
      return {
        movement: mapCreditCardRecord(row),
        paid: Number(position?.paid ?? 0),
        remaining: Number(position?.remaining ?? row.amount),
      };
    }),
    lockedReason: rows.locks.rows[0]?.reason ?? null,
  });
}

const pageSize = 40;
export async function getCardActivity(
  db: Db,
  id: string,
  offset = 0,
  now = new Date(),
  view: CardActivityQuery["view"] = "full",
) {
  // Infinite scrolling reuses the first page's statements and forecast. The
  // per-movement states below still use every effective payment on the card.
  const full = view === "full";
  const rows = await namedBatch(db, {
    isolation: db.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`),
    items: db
      .select()
      .from(records)
      .where(
        and(
          eq(records.creditCardId, id),
          isNull(records.deletedAt),
          sql`(${records.installment} IS NULL OR ${records.installment}->>'number'='1')`,
        ),
      )
      .orderBy(desc(records.occurredAt), desc(records.id))
      .limit(pageSize + 1)
      .offset(offset),
    payments: db
      .select()
      .from(payments)
      .where(and(eq(payments.creditCardId, id), isNull(payments.deletedAt)))
      .orderBy(desc(payments.occurredAt), desc(payments.id))
      .limit(pageSize + 1)
      .offset(offset),
    statements: db
      .select()
      .from(statements)
      .where(
        and(
          full ? undefined : sql`false`,
          eq(statements.creditCardId, id),
          sql`${statements.closedAt}<=${now.toISOString()}::timestamptz`,
        ),
      )
      .orderBy(desc(statements.cycleEnd), desc(statements.id)),
    totals: db.execute(sql`WITH ${effectivePositions(now, sql`credit_card_id=${id}::uuid`)},
     currencies AS (
       SELECT statement_id,currency,sum(remaining) AS amount FROM card_positions WHERE statement_id IS NOT NULL GROUP BY statement_id,currency HAVING sum(remaining)>0
     ), upcoming AS (
       SELECT statement_id,sum(amount_in_limit_currency) AS amount FROM credit_card_payments
       WHERE credit_card_id=${id} AND deleted_at IS NULL AND occurred_at>${now.toISOString()}::timestamptz GROUP BY statement_id
     ), by_statement AS (
       SELECT p.statement_id,sum(p.net) AS total,coalesce(max(pool.amount),0) AS paid,coalesce(max(u.amount),0) AS upcoming,
         (SELECT jsonb_agg(jsonb_build_object('currency',c.currency,'amount',c.amount) ORDER BY currency) FROM currencies c WHERE c.statement_id=p.statement_id) AS breakdown,
         jsonb_agg(jsonb_build_object('id',p.id,'name',coalesce(p.counterparty_name,'Installment'),'number',(p.installment->>'number')::int,
            'count',(p.installment->>'count')::int,'currency',p.currency,'amount',p.remaining) ORDER BY p.occurred_at,p.id)
            FILTER(WHERE p.installment IS NOT NULL AND p.remaining_limit>0) AS installments
       FROM card_positions p LEFT JOIN payment_pools pool ON pool.statement_id=p.statement_id
       LEFT JOIN upcoming u ON u.statement_id=p.statement_id WHERE p.statement_id IS NOT NULL GROUP BY p.statement_id
     ), forecast AS (
       SELECT to_char((installment->>'due')::timestamptz AT TIME ZONE coalesce(installment->>'billingTimeZone','UTC'),'YYYY-MM') AS month,
         currency,sum(remaining) AS amount FROM card_positions WHERE installment IS NOT NULL AND remaining_limit>0
       GROUP BY month,currency ORDER BY month,currency
     ), visible AS (
       SELECT * FROM credit_card_records WHERE deleted_at IS NULL AND credit_card_id=${id}::uuid AND (installment IS NULL OR installment->>'number'='1')
       ORDER BY occurred_at DESC,id DESC LIMIT ${pageSize} OFFSET ${offset}
     ), states AS (
       SELECT v.id,CASE WHEN v.installment IS NOT NULL THEN
         (SELECT count(*) FROM card_positions x WHERE x.installment->>'root'=v.id::text AND x.statement_id IS NOT NULL AND x.remaining_limit=0) END AS settled,
         greatest(0,v.amount-coalesce((SELECT sum(r.amount) FROM credit_card_records r WHERE r.original_record_id=v.id AND r.deleted_at IS NULL),0)) AS refundable,
         (EXISTS(SELECT 1 FROM credit_card_payments pay WHERE pay.statement_id=v.statement_id AND pay.deleted_at IS NULL)
          OR EXISTS(SELECT 1 FROM credit_card_records r WHERE r.original_record_id=v.id AND r.deleted_at IS NULL)) AS locked
       FROM visible v
     ) SELECT (SELECT jsonb_object_agg(id::text,to_jsonb(s)) FROM states s) AS states,
        CASE WHEN ${full}::boolean THEN (SELECT jsonb_object_agg(statement_id::text,to_jsonb(s)) FROM by_statement s) END AS balances,
        CASE WHEN ${full}::boolean THEN (SELECT jsonb_agg(to_jsonb(f) ORDER BY month,currency) FROM forecast f) END AS forecast`),
  });
  const result = rows.totals.rows[0]!;
  const balances = (result.balances ?? {}) as Record<
    string,
    { total: number; paid: number; upcoming: number; breakdown: unknown; installments: unknown }
  >;
  const states = (result.states ?? {}) as Record<
    string,
    { settled: number | null; refundable: number; locked: boolean }
  >;
  return cardActivitySchema.parse({
    movements: rows.items.slice(0, pageSize).map((row) => ({
      ...mapCreditCardRecord(row),
      settledParts: states[row.id]?.settled ?? undefined,
      refundable: states[row.id]?.refundable,
      locked: states[row.id]?.locked,
    })),
    payments: rows.payments.slice(0, pageSize).map(mapCreditCardPayment),
    next: Math.max(rows.items.length, rows.payments.length) > pageSize ? offset + pageSize : null,
    statements: rows.statements.map((s) => {
      const b = balances[s.id];
      const due = Math.max(0, (b?.total ?? 0) - (b?.paid ?? 0));
      return {
        statement: {
          ...mapCreditCardStatement(s),
          paidAt: due === 0 && s.paidAt && s.paidAt <= now ? s.paidAt.toISOString() : undefined,
          status: due === 0 ? "paid" : s.dueAt < now ? "overdue" : b?.paid ? "partial" : "pending",
        },
        totalAmountInLimitCurrency: b?.total ?? 0,
        paidAmountInLimitCurrency: b?.paid ?? 0,
        dueAmountInLimitCurrency: due,
        upcomingPayments: b?.upcoming ?? 0,
        currencyBreakdown: b?.breakdown ?? [],
        installments: b?.installments ?? [],
      };
    }),
    forecast: result.forecast ?? [],
  });
}
