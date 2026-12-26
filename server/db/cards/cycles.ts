import { desc, eq, sql } from "drizzle-orm";

import { cycleOnDate } from "../../../shared/card-cycle.js";
import { mapCreditCardStatement } from "../mappers.js";
import { creditCards, creditCardStatements } from "../schema.js";
import { effectivePositions } from "./positions.js";
import { lockCreditCard } from "./guards.js";

import type { CreditCard } from "../../../shared/types.js";
import type { Db } from "../input-types.js";

// All card mutations use the same lock and refresh balances in their atomic batch.
export function refreshCreditCardStatements(db: Db, creditCardId?: string, now = new Date()) {
  const asOf = now.toISOString();
  return db.execute(sql`WITH ${effectivePositions(now, creditCardId ? sql`credit_card_id=${creditCardId}::uuid` : undefined)},
   purchases AS (
     SELECT statement_id,sum(net) AS total FROM card_positions WHERE statement_id IS NOT NULL GROUP BY statement_id
   ), totals AS (
     SELECT s.id,coalesce(t.total,0) AS total,coalesce(p.amount,0) AS paid,s.due_at
     FROM credit_card_statements s
       LEFT JOIN purchases t ON t.statement_id=s.id LEFT JOIN payment_pools p ON p.statement_id=s.id
     WHERE s.closed_at<=${asOf}::timestamptz ${creditCardId ? sql`AND s.credit_card_id=${creditCardId}::uuid` : sql``}
   ), balances AS (
     SELECT id, CASE WHEN total<=paid THEN 'paid' WHEN due_at<${asOf}::timestamptz THEN 'overdue'
       WHEN paid>0 THEN 'partial' ELSE 'pending' END AS status FROM totals
   ) UPDATE credit_card_statements s SET status=b.status,
     paid_at=CASE WHEN b.status='paid' THEN coalesce(s.paid_at,(SELECT max(occurred_at) FROM payments WHERE statement_id=s.id),${asOf}::timestamptz) END,
     updated_at=now()
   FROM balances b WHERE b.id=s.id AND (s.status IS DISTINCT FROM b.status OR (s.paid_at IS NOT NULL)<>(b.status='paid'))`);
}

export function cardCycle(card: CreditCard, occurredAt: Date) {
  return cycleOnDate(card, occurredAt);
}

export async function ensureCreditCardStatements(db: Db, now = new Date()) {
  const cardRows = await db
    .select({ id: creditCards.id })
    .from(creditCards)
    .orderBy(creditCards.id);
  await syncSelectedCards(db, cardRows, now);
}

/** The explicit session bootstrap also runs when no card has been opened.
 * Check for missed closes first, so ordinary starts do not write or lock cards. */
export async function catchUpClosedStatements(db: Db, now: Date) {
  const cards = await db.execute<{ id: string }>(sql`${closedCycles(now)}
    SELECT DISTINCT credit_card_id AS id FROM closed ORDER BY credit_card_id`);
  await syncSelectedCards(db, cards.rows, now);
}

async function syncSelectedCards(db: Db, cardRows: { id: string }[], now: Date) {
  if (!cardRows.length) return;
  await db.batch([
    ...cardRows.map((card) => lockCreditCard(db, card.id)),
    ...cardRows.flatMap((card) => cardStatementSyncQueries(db, card.id, now)),
  ] as unknown as Parameters<Db["batch"]>[0]);
}

export async function listCreditCardStatements(db: Db, creditCardId: string) {
  const rows = await db
    .select()
    .from(creditCardStatements)
    .where(eq(creditCardStatements.creditCardId, creditCardId))
    .orderBy(desc(creditCardStatements.cycleEnd));
  return rows.map(mapCreditCardStatement);
}

/** Discovery and the locked update must use the same frozen terms and cutoff. */
function closedCycles(now: Date, creditCardId?: string) {
  const monthEnd = (month: ReturnType<typeof sql>, day: ReturnType<typeof sql>) => sql`(
    ${month} + (least(${day}::int, extract(day from ${month} + interval '1 month' - interval '1 day')::int)-1)*interval '1 day'
    + interval '1 day' - interval '1 millisecond')`;
  const previousEnd = monthEnd(sql`closing_month - interval '1 month'`, sql`closing_day`);
  const cycleEnd = monthEnd(sql`closing_month`, sql`closing_day`);
  const due = monthEnd(
    sql`closing_month + CASE WHEN due_day > closing_day THEN interval '0 months' ELSE interval '1 month' END`,
    sql`due_day`,
  );
  return sql`WITH rules AS (
    SELECT r.id,r.credit_card_id,r.occurred_at,(r.installment->>'close')::timestamptz AS fixed_close,
      (r.installment->>'due')::timestamptz AS fixed_due,
      coalesce((r.installment->>'closingDay')::int,(r.cycle_rule->>'closingDay')::int,
        CASE WHEN r.installment IS NOT NULL THEN
          (SELECT max(extract(day FROM (p.installment->>'close')::timestamptz AT TIME ZONE 'UTC')::int)
           FROM credit_card_records p WHERE p.installment->>'root'=r.installment->>'root' AND p.deleted_at IS NULL)
        END,c.closing_day::int) AS closing_day,
      coalesce((r.installment->>'dueDay')::int,(r.cycle_rule->>'dueDay')::int,c.due_day::int) AS due_day,
      CASE WHEN r.installment IS NOT NULL THEN coalesce(r.installment->>'billingTimeZone','UTC')
           ELSE coalesce(r.cycle_rule->>'billingTimeZone',c.billing_time_zone) END AS zone
    FROM credit_card_records r JOIN credit_cards c ON c.id=r.credit_card_id
    WHERE r.statement_id IS NULL AND r.deleted_at IS NULL
      ${creditCardId ? sql`AND r.credit_card_id=${creditCardId}::uuid` : sql``}
  ), base AS (
    SELECT *,occurred_at AT TIME ZONE zone AS occurred_local,
      date_trunc('month',coalesce(fixed_close,occurred_at) AT TIME ZONE zone) AS month_start FROM rules
  ), closing AS (
    SELECT *,CASE WHEN fixed_close IS NULL AND occurred_local > ${monthEnd(sql`month_start`, sql`closing_day`)}
      THEN month_start+interval '1 month' ELSE month_start END AS closing_month FROM base
  ), cycles AS (
    SELECT id,credit_card_id,zone,(${previousEnd}+interval '1 millisecond') AT TIME ZONE zone AS cycle_start,
      coalesce(fixed_close,${cycleEnd} AT TIME ZONE zone) AS cycle_end,coalesce(fixed_due,${due} AT TIME ZONE zone) AS due_at FROM closing
  ), closed AS (SELECT * FROM cycles WHERE cycle_end <= ${now.toISOString()}::timestamptz)`;
}

/** Derived statement writes run after the financial write, inside its locked batch. */
export function cardStatementSyncQueries(db: Db, creditCardId: string, now = new Date()) {
  const candidates = closedCycles(now, creditCardId);
  return [
    db.execute(sql`${candidates}
      INSERT INTO credit_card_statements(credit_card_id,cycle_start,cycle_end,due_at,closed_at,billing_time_zone)
      SELECT DISTINCT credit_card_id,cycle_start,cycle_end,due_at,cycle_end,zone FROM closed ON CONFLICT DO NOTHING`),
    db.execute(sql`${candidates}
      UPDATE credit_card_records r SET statement_id=s.id FROM closed c
      JOIN credit_card_statements s ON s.credit_card_id=c.credit_card_id AND s.cycle_start=c.cycle_start AND s.cycle_end=c.cycle_end AND s.due_at=c.due_at
      WHERE r.id=c.id AND r.deleted_at IS NULL AND r.statement_id IS NULL`),
    refreshCreditCardStatements(db, creditCardId, now),
  ];
}
