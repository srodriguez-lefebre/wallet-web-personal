import { desc, eq, sql } from "drizzle-orm";

import { creditCardCycleDates, presentCardSummary } from "../../../shared/cards.js";
import { mapCreditCard } from "../mappers.js";
import { creditCards } from "../schema.js";
import { cardPositions } from "./positions.js";

import type { NextCardInstallment } from "../../../shared/card-read-contract.js";
import type {
  CreditCard,
  CreditCardCurrencyAmount,
  CreditCardSummary,
} from "../../../shared/types.js";
import type { Db } from "../input-types.js";

type Row = {
  id: string;
  used: string;
  unassigned: string;
  credit: string;
  partial: boolean;
  oldest: string | null;
  zone: CreditCard["billingTimeZone"];
  outstanding: CreditCardCurrencyAmount[];
  due: CreditCardCurrencyAmount[];
  current_cycle: CreditCardCurrencyAmount[];
  plans: NextCardInstallment[];
};

// A bounded card catalog and one set of aggregates. No per-card request or ledger.
export async function getCreditCardSummaries(
  db: Db,
  asOf = new Date(),
  id?: string,
): Promise<Array<CreditCardSummary & { upcomingPlans?: NextCardInstallment[] }>> {
  const cards = (
    await db
      .select()
      .from(creditCards)
      .where(id ? eq(creditCards.id, id) : undefined)
      .orderBy(desc(creditCards.createdAt), creditCards.id)
  ).map(mapCreditCard);
  if (!cards.length) return [];
  const calendar = cards.map((card) => {
    const d = creditCardCycleDates(card, asOf);
    return {
      card: card.id,
      start_at: d.currentCycleStart,
      end_at: d.currentCycleEnd,
      last_close: d.lastClosingDate,
      currency: card.limitCurrency,
    };
  });
  const instant = asOf.toISOString();
  const result = await db.execute<Row>(sql`WITH calendar AS (
    SELECT * FROM jsonb_to_recordset(${JSON.stringify(calendar)}::jsonb) c(card uuid,start_at timestamptz,end_at timestamptz,last_close timestamptz,currency text)
 ), movements AS (
    SELECT m.id,m.credit_card_id,m.kind,m.original_record_id,m.statement_id,m.amount,m.currency,m.amount_in_limit_currency,
      m.exchange_rate_to_limit_currency,m.occurred_at,m.installment,coalesce((m.installment->>'close')::timestamptz,m.occurred_at) AS billed_at
    FROM credit_card_records m JOIN calendar c ON c.card=m.credit_card_id
    WHERE m.deleted_at IS NULL AND m.occurred_at<=${instant}::timestamptz
    UNION ALL
    SELECT r.id,r.credit_card_id,CASE WHEN r.type='income' THEN 'refund' ELSE 'purchase' END,NULL::uuid,NULL::uuid,r.amount,r.currency,
      coalesce(r.amount_in_limit_currency,r.amount*coalesce(r.exchange_rate_to_limit_currency,1)),coalesce(r.exchange_rate_to_limit_currency,1),r.occurred_at,NULL::jsonb,r.occurred_at
    FROM records r JOIN calendar c ON c.card=r.credit_card_id WHERE r.deleted_at IS NULL AND r.payment_status<>'cancelled'
     AND r.occurred_at<=${instant}::timestamptz
     AND (r.currency=c.currency OR r.amount_in_limit_currency>0 OR r.exchange_rate_to_limit_currency>0)
     AND NOT EXISTS (SELECT 1 FROM credit_card_records linked WHERE linked.wallet_record_id=r.id AND linked.credit_card_id=c.card AND linked.deleted_at IS NULL)
 ), payments AS (
   SELECT p.* FROM credit_card_payments p JOIN calendar c ON c.card=p.credit_card_id
   WHERE p.deleted_at IS NULL AND p.occurred_at<=${instant}::timestamptz
 ), ${cardPositions}, due_parts AS (
   SELECT p.credit_card_id,p.statement_id,p.currency,p.remaining,
     coalesce(s.due_at,(p.installment->>'due')::timestamptz) AS due_at,
     coalesce(s.billing_time_zone,p.installment->>'billingTimeZone','UTC') AS zone
   FROM card_positions p JOIN calendar c ON c.card=p.credit_card_id
   LEFT JOIN credit_card_statements s ON s.id=p.statement_id AND s.credit_card_id=p.credit_card_id
   WHERE p.remaining_limit>0 AND CASE WHEN s.id IS NOT NULL THEN s.closed_at<=${instant}::timestamptz
     WHEN p.installment IS NOT NULL THEN p.billed_at<=${instant}::timestamptz ELSE p.occurred_at<=c.last_close END
 ), oldest AS (
   SELECT DISTINCT ON (credit_card_id) credit_card_id,statement_id,due_at,zone FROM due_parts
   WHERE due_at IS NOT NULL ORDER BY credit_card_id,due_at,statement_id,zone
 ), grouped AS (
   SELECT credit_card_id,currency,'outstanding' AS section,remaining AS amount FROM card_positions
   UNION ALL SELECT credit_card_id,currency,'outstanding',-amount FROM movements WHERE kind='refund' AND original_record_id IS NULL
   UNION ALL SELECT credit_card_id,currency,'due',remaining FROM due_parts
   UNION ALL SELECT credit_card_id,m.currency,'cycle',CASE WHEN kind='refund' THEN -amount ELSE amount END
     FROM movements m JOIN calendar c ON c.card=m.credit_card_id WHERE billed_at BETWEEN c.start_at AND c.end_at
 ), currencies AS (
   SELECT credit_card_id,section,currency,sum(amount) AS amount FROM grouped GROUP BY credit_card_id,section,currency HAVING sum(amount)>0.000001
 ), breakdown AS (
   SELECT credit_card_id,section,jsonb_agg(jsonb_build_object('currency',currency,'amount',amount) ORDER BY currency) AS items FROM currencies GROUP BY credit_card_id,section
 ), spend AS (
   SELECT credit_card_id,sum(CASE WHEN kind='refund' THEN -amount_in_limit_currency ELSE amount_in_limit_currency END) AS total FROM movements GROUP BY credit_card_id
 ), paid AS (
   SELECT credit_card_id,sum(amount_in_limit_currency) AS total,sum(applied) AS applied FROM applied_payments GROUP BY credit_card_id
 ), assigned AS (
   SELECT credit_card_id,sum(paid) AS used FROM card_positions GROUP BY credit_card_id
 ), plans AS (
   SELECT credit_card_id,(installment->>'root')::uuid AS root,sum(remaining) AS remaining,
     count(*) FILTER(WHERE remaining_limit=0 AND statement_id IS NOT NULL) AS paid,
     min((installment->>'number')::int) FILTER(WHERE remaining_limit>0) AS upcoming
   FROM card_positions WHERE installment IS NOT NULL GROUP BY credit_card_id,root HAVING sum(remaining_limit)>0
 ), next_parts AS (
   SELECT pl.credit_card_id,(p.installment->>'due')::timestamptz AS due,
     jsonb_build_object('id',r.id,'walletId',r.wallet_record_id,'name',coalesce(r.counterparty_name,'Card purchase'),
      'count',(p.installment->>'count')::int,'paid',pl.paid,'number',pl.upcoming,'currency',p.currency,'total',(p.installment->>'total')::numeric,
      'remaining',pl.remaining,'nextAmount',p.remaining,'due',to_char((p.installment->>'due')::timestamptz AT TIME ZONE coalesce(p.installment->>'billingTimeZone','UTC'),'YYYY-MM-DD'),'statementId',p.statement_id) AS item
   FROM plans pl JOIN credit_card_records r ON r.id=pl.root JOIN card_positions p ON p.installment->>'root'=pl.root::text AND (p.installment->>'number')::int=pl.upcoming
 )
 SELECT c.card AS id,coalesce((SELECT jsonb_agg(v.item ORDER BY v.due,v.item->>'id') FROM
      (SELECT n.* FROM next_parts n WHERE n.credit_card_id=c.card ORDER BY n.due,n.item->>'id' LIMIT 3) v),'[]'::jsonb) AS plans,greatest(0,coalesce(spend.total,0)-coalesce(paid.total,0)) AS used,
   coalesce(paid.total-paid.applied,0) AS unassigned,greatest(0,coalesce(paid.applied,0)-coalesce(assigned.used,0)) AS credit,
   o.due_at AS oldest,o.zone,coalesce(pool.amount,0)>0 AS partial,
   coalesce(outstanding.items,'[]'::jsonb) AS outstanding,coalesce(due.items,'[]'::jsonb) AS due,coalesce(cycle.items,'[]'::jsonb) AS current_cycle
 FROM calendar c LEFT JOIN spend ON spend.credit_card_id=c.card
   LEFT JOIN paid ON paid.credit_card_id=c.card LEFT JOIN assigned ON assigned.credit_card_id=c.card
   LEFT JOIN oldest o ON o.credit_card_id=c.card LEFT JOIN payment_pools pool ON pool.credit_card_id=c.card AND pool.statement_id=o.statement_id
   LEFT JOIN breakdown outstanding ON outstanding.credit_card_id=c.card AND outstanding.section='outstanding'
   LEFT JOIN breakdown due ON due.credit_card_id=c.card AND due.section='due'
   LEFT JOIN breakdown cycle ON cycle.credit_card_id=c.card AND cycle.section='cycle'`);
  const byId = new Map(result.rows.map((row) => [row.id, row]));
  return cards.map((card) => {
    const row = byId.get(card.id)!;
    const summary = presentCardSummary(card, asOf, {
      usedLimit: Number(row.used),
      partial: row.partial,
      unassignedCredit: Number(row.unassigned),
      statementCredit: Number(row.credit),
      currentCycle: row.current_cycle,
      outstanding: row.outstanding,
      statementDue: row.due,
      oldestDue: row.oldest ? new Date(row.oldest) : undefined,
      dueZone: row.zone ?? undefined,
    });
    return id || !row.plans.length ? summary : { ...summary, upcomingPlans: row.plans };
  });
}

export async function getCreditCardSummary(db: Db, id: string, asOf = new Date()) {
  return (await getCreditCardSummaries(db, asOf, id))[0] ?? null;
}
