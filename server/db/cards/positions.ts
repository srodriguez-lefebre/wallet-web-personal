import { sql, type SQL } from "drizzle-orm";

// Input CTEs "movements" and "payments" must already share a time cutoff.
// Allocations keep their original bank attribution. Refund credit is re-used
// only inside the corresponding statement, in stable purchase order.
export const cardPositions = sql`
 allocations AS (
    SELECT a.* FROM credit_card_payment_allocations a JOIN payments p ON p.id=a.payment_id
    WHERE p.statement_id IS NOT NULL
 ), allocated_amounts AS (
    SELECT payment_id,sum(amount_in_limit_currency) AS amount FROM allocations GROUP BY payment_id
 ), applied_payments AS (
    SELECT p.*,CASE WHEN p.statement_id IS NULL THEN 0 ELSE least(p.amount_in_limit_currency,
      coalesce(a.amount,p.amount_in_limit_currency)) END AS applied
    FROM payments p LEFT JOIN allocated_amounts a ON a.payment_id=p.id
 ), payment_pools AS (
    SELECT credit_card_id,statement_id,sum(applied) AS amount FROM applied_payments
    WHERE statement_id IS NOT NULL GROUP BY credit_card_id,statement_id
 ), card_refunds AS (
    SELECT credit_card_id,original_record_id,sum(amount_in_limit_currency) AS refunded
    FROM movements WHERE kind='refund' AND original_record_id IS NOT NULL GROUP BY credit_card_id,original_record_id
 ), net_purchases AS (
    SELECT p.*,greatest(0,p.amount_in_limit_currency-coalesce(r.refunded,0)) AS net
    FROM movements p LEFT JOIN card_refunds r ON p.credit_card_id=r.credit_card_id AND r.original_record_id=p.id
    WHERE p.kind='purchase'
 ), ordered_purchases AS (
    SELECT p.*,coalesce(sum(net) OVER(PARTITION BY credit_card_id,statement_id ORDER BY occurred_at,id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) AS prior
    FROM net_purchases p
 ), paid_purchases AS (
    SELECT p.*,least(p.net,greatest(0,coalesce(pool.amount,0)-p.prior)) AS paid,
      coalesce((SELECT sum(a.amount_in_limit_currency) FROM allocations a WHERE a.credit_card_record_id=p.id),0) AS historical_paid
    FROM ordered_purchases p LEFT JOIN payment_pools pool ON pool.credit_card_id=p.credit_card_id AND pool.statement_id=p.statement_id
 ), card_positions AS (
    SELECT p.*,p.net-p.paid AS remaining_limit,
      CASE WHEN p.installment IS NOT NULL THEN round((p.net-p.paid)*p.amount/nullif(p.amount_in_limit_currency,0),2)
      ELSE (p.net-p.paid)/nullif(p.exchange_rate_to_limit_currency,0) END AS remaining
    FROM paid_purchases p
 )`;
export function effectivePositions(asOf: Date, cardFilter?: SQL) {
  const instant = asOf.toISOString();
  const filter = cardFilter ?? sql`true`;
  return sql`movements AS (
    SELECT * FROM credit_card_records WHERE deleted_at IS NULL AND occurred_at<=${instant}::timestamptz AND (${filter})
 ), payments AS (
    SELECT * FROM credit_card_payments WHERE deleted_at IS NULL AND occurred_at<=${instant}::timestamptz AND (${filter})
 ), ${cardPositions}`;
}
