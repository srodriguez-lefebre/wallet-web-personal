import { sql, type SQL } from "drizzle-orm";

import { accountBalanceMetricsSchema } from "../../shared/read-model-contract.js";
import { cardPositions } from "./cards/positions.js";
import { exchangeRateSql } from "./fx.js";
import { asNumber } from "./mappers.js";

import type { AccountBalanceQuery } from "../../shared/read-model-contract.js";
import type { Db } from "./input-types.js";

type BalanceRow = {
  accountId: string;
  balance: string;
  totalBalance: string;
  reserved: string;
  freeBalance: string;
  projectedBalance?: string;
  balanceInPrimary: string | null;
  totalBalanceInPrimary: string | null;
};

/** One SQL read, shared by current balances and calendar-cutoff comparisons. */
export function accountBalanceMetricsSql(cutoff: SQL, now: Date, accountId?: string): SQL {
  const sourceAmount = sql`CASE WHEN r.account_amount IS NOT NULL THEN CASE WHEN r.account_amount>0 AND r.account_amount<'Infinity'::numeric THEN r.account_amount ELSE 0 END WHEN r.currency=a.currency THEN r.amount ELSE 0 END`;
  const destinationAmount = sql`CASE WHEN r.destination_amount IS NOT NULL THEN CASE WHEN r.destination_amount>0 AND r.destination_amount<'Infinity'::numeric THEN r.destination_amount ELSE 0 END WHEN r.currency=a.currency THEN r.amount ELSE 0 END`;
  return sql`WITH prefs AS (
    SELECT coalesce((SELECT primary_currency FROM settings LIMIT 1),'UYU') AS currency, (${cutoff})::timestamptz AS cutoff
  ), active_accounts AS (SELECT * FROM accounts WHERE deleted_at IS NULL AND ${accountId ? sql`id=${accountId}::uuid` : sql`true`}),
  financial_records AS (
    SELECT r.* FROM records r CROSS JOIN prefs WHERE r.deleted_at IS NULL AND r.payment_status<>'cancelled' AND (prefs.cutoff IS NULL OR r.occurred_at<prefs.cutoff)
  ), record_deltas AS (
    SELECT a.id,coalesce(sum(CASE
      WHEN r.type='income' AND r.account_id=a.id THEN ${sourceAmount}
      WHEN r.type='expense' AND r.account_id=a.id THEN -(${sourceAmount})
      WHEN r.type='transfer' AND r.account_id=a.id THEN -(${sourceAmount})
      WHEN r.type='transfer' AND r.destination_account_id=a.id THEN ${destinationAmount} ELSE 0 END),0) AS delta
    FROM active_accounts a LEFT JOIN financial_records r ON r.account_id=a.id OR r.destination_account_id=a.id GROUP BY a.id
  ), movements AS (
    SELECT c.* FROM credit_card_records c CROSS JOIN prefs WHERE c.deleted_at IS NULL AND (prefs.cutoff IS NULL OR c.occurred_at<prefs.cutoff)
  ), payments AS (
    SELECT p.* FROM credit_card_payments p CROSS JOIN prefs WHERE p.deleted_at IS NULL AND (prefs.cutoff IS NULL OR p.occurred_at<prefs.cutoff)
  ), ${cardPositions}, released AS (
    SELECT account_id,sum(greatest(0,
      round(account_amount*least(amount_in_limit_currency,paid)/nullif(amount_in_limit_currency,0),2)
      -round(account_amount*least(amount_in_limit_currency,historical_paid)/nullif(amount_in_limit_currency,0),2))) AS amount
    FROM paid_purchases WHERE account_impact_at_creation AND account_amount IS NOT NULL AND amount_in_limit_currency>0 GROUP BY account_id
  ), reservation_groups AS (
    SELECT m.goal_id,m.account_id,m.currency,sum(CASE WHEN m.type IN('reserve','restore') THEN m.amount ELSE -m.amount END) AS amount
    FROM goal_reservation_movements m CROSS JOIN prefs WHERE prefs.cutoff IS NULL OR m.created_at<prefs.cutoff
    GROUP BY m.goal_id,m.account_id,m.currency
  ), balances AS (
    SELECT a.id,a.currency,a.initial_balance+d.delta
      +coalesce((SELECT sum(CASE WHEN m.kind='refund' THEN m.account_amount ELSE -m.account_amount END) FROM movements m WHERE m.account_id=a.id AND m.account_impact_at_creation AND m.wallet_record_id IS NULL AND coalesce(m.installment->>'linked','false') <> 'true' AND m.account_amount IS NOT NULL),0)
      +coalesce((SELECT amount FROM released WHERE account_id=a.id),0)
      -coalesce((SELECT sum(account_amount) FROM payments WHERE account_id=a.id AND account_amount IS NOT NULL),0) AS total,
      coalesce((SELECT sum(g.amount) FROM reservation_groups g WHERE g.account_id=a.id AND (prefs.cutoff IS NOT NULL OR g.amount>0.005)),0) AS reserved
    FROM active_accounts a JOIN record_deltas d ON d.id=a.id CROSS JOIN prefs
  ) SELECT b.id::text AS "accountId",b.total-b.reserved AS balance,b.total AS "totalBalance",b.reserved,b.total-b.reserved AS "freeBalance",
    (b.total-b.reserved)*fx.rate AS "balanceInPrimary",b.total*fx.rate AS "totalBalanceInPrimary"
  FROM balances b CROSS JOIN prefs CROSS JOIN LATERAL (SELECT ${exchangeRateSql(sql`b.currency`, sql`prefs.currency`, now)} AS rate) fx`;
}

export async function getAccountBalanceMetrics(
  db: Db,
  query: AccountBalanceQuery = { timeZone: "America/Montevideo" },
  now = new Date(),
) {
  const cutoff = query.cutoff
    ? sql`((${query.cutoff}::date+1)::timestamp AT TIME ZONE ${query.timeZone})`
    : sql`${now.toISOString()}::timestamptz+interval '1 millisecond'`;
  const present = accountBalanceMetricsSql(cutoff, now);
  const result = await db.execute<BalanceRow>(
    query.cutoff
      ? present
      : sql`WITH present AS (${present}),
    projected AS (${accountBalanceMetricsSql(sql`NULL`, now)})
    SELECT present.*,projected.balance AS "projectedBalance" FROM present JOIN projected USING("accountId")`,
  );
  return accountBalanceMetricsSchema.parse(
    result.rows.map((row) => ({
      accountId: row.accountId,
      balance: asNumber(row.balance),
      totalBalance: asNumber(row.totalBalance),
      reserved: asNumber(row.reserved),
      freeBalance: asNumber(row.freeBalance),
      ...(row.projectedBalance !== undefined
        ? { projectedBalance: asNumber(row.projectedBalance) }
        : {}),
      balanceInPrimary: row.balanceInPrimary === null ? null : asNumber(row.balanceInPrimary),
      totalBalanceInPrimary:
        row.totalBalanceInPrimary === null ? null : asNumber(row.totalBalanceInPrimary),
    })),
  );
}
