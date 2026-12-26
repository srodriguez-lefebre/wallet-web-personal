import { eq, sql, type SQL } from "drizzle-orm";

import {
  archivePage,
  type ArchiveQuery,
  type ArchiveParams,
} from "../../shared/archive-contract.js";
import { conflictError } from "../api/errors.js";
import { cardStatementSyncQueries, refreshCreditCardStatements } from "./cards/cycles.js";
import { creditCardRecordGuard, cardMutationError, lockCreditCard } from "./cards/guards.js";
import { lockCategoryWrites } from "./category-references.js";
import { mapCreditCardRecord } from "./mappers.js";
import { creditCardRecords, creditCardPayments } from "./schema.js";

import type { Db } from "./input-types.js";

// Only standalone records can be reactivated without replaying compensations.
const standalone = sql`x.credit_card_id IS NULL AND x.debt_id IS NULL AND x.legacy_debt_id IS NULL
 AND NOT EXISTS (SELECT 1 FROM credit_card_records m WHERE m.wallet_record_id=x.id)
 AND NOT EXISTS (SELECT 1 FROM goal_reservation_movements r WHERE r.record_id=x.id)`;
const activeAccount = sql`(x.account_id IS NULL OR EXISTS(SELECT 1 FROM accounts a WHERE a.id=x.account_id AND a.deleted_at IS NULL AND a.is_active))`;
const activeCategory = sql`(x.category_id IS NULL OR EXISTS(SELECT 1 FROM categories c WHERE c.id=x.category_id AND c.deleted_at IS NULL))`;
interface Policy {
  table: string;
  money?: string;
  name?: SQL;
  include?: SQL;
  allowed?: SQL;
  reactivate?: SQL;
  reason?: string;
}
const policies: Record<ArchiveParams["kind"], Policy> = {
  accounts: { table: "accounts", reactivate: sql`,is_active=true,is_visible=true` },
  categories: {
    table: "categories",
    allowed: sql`x.parent_id IS NULL OR EXISTS(SELECT 1 FROM categories c WHERE c.id=x.parent_id AND c.deleted_at IS NULL)`,
    reason: "Restore the parent category first.",
  },
  tags: { table: "tags", reactivate: sql`,is_active=true` },
  cards: { table: "credit_cards", reactivate: sql`,is_active=true` },
  debts: {
    table: "debts",
    money: "pending_amount",
    allowed: sql`${activeAccount} AND ${activeCategory}`,
  },
  recurringDebts: {
    table: "recurring_debts",
    money: "amount",
    allowed: sql`${activeAccount} AND ${activeCategory}`,
    reactivate: sql`,is_active=false`,
  },
  goals: {
    table: "goals",
    money: "target_amount",
    allowed: activeAccount,
    reactivate: sql`,auto_capture_enabled=false`,
  },
  budgets: {
    table: "budgets",
    money: "limit_amount",
    allowed: sql`${activeAccount} AND ${activeCategory}
  AND (x.tag_id IS NULL OR EXISTS(SELECT 1 FROM tags t WHERE t.id=x.tag_id AND t.deleted_at IS NULL))
  AND (x.goal_id IS NULL OR EXISTS(SELECT 1 FROM goals g WHERE g.id=x.goal_id AND g.deleted_at IS NULL))`,
  },
  investments: { table: "investments", money: "current_value" },
  installmentPlans: {
    table: "installment_plans",
    money: "total_amount",
    allowed: sql`${activeAccount} AND ${activeCategory}`,
  },
  cardRecords: {
    table: "credit_card_records",
    money: "amount",
    name: sql`coalesce(nullif(x.counterparty_name,''),(SELECT c.name FROM credit_cards c WHERE c.id=x.credit_card_id),'Card')||' · '||x.kind||' · '||to_char(x.occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD')`,
    include: sql`x.wallet_record_id IS NULL AND x.installment IS NULL`,
    allowed: sql`${activeAccount} AND ${activeCategory}
   AND EXISTS(SELECT 1 FROM credit_cards c WHERE c.id=x.credit_card_id AND c.deleted_at IS NULL)
   AND (x.statement_id IS NULL OR EXISTS(SELECT 1 FROM credit_card_statements s WHERE s.id=x.statement_id AND s.credit_card_id=x.credit_card_id))
   AND (x.kind='purchase' OR (x.kind='refund' AND NOT x.account_impact_at_creation AND EXISTS(
    SELECT 1 FROM credit_card_records p WHERE p.id=x.original_record_id AND p.kind='purchase' AND p.deleted_at IS NULL AND p.installment IS NULL
      AND NOT p.account_impact_at_creation AND p.currency=x.currency AND p.exchange_rate_to_limit_currency=x.exchange_rate_to_limit_currency
      AND p.amount>=x.amount+coalesce((SELECT sum(r.amount) FROM credit_card_records r WHERE r.original_record_id=p.id AND r.deleted_at IS NULL),0)
   )))`,
    reason:
      "Check the card, category, account and refundable balance. Bank refunds require the original linked record.",
  },
  cardPayments: {
    table: "credit_card_payments",
    money: "amount",
    name: sql`coalesce((SELECT c.name FROM credit_cards c WHERE c.id=x.credit_card_id),'Card')||' · '||to_char(x.occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD')`,
    allowed: sql`x.statement_id IS NOT NULL AND ${activeAccount} AND EXISTS(SELECT 1 FROM credit_cards c WHERE c.id=x.credit_card_id AND c.deleted_at IS NULL)`,
    reason:
      "Restore the card and source account first. Unassigned legacy credits require reconciliation.",
  },
  records: {
    table: "records",
    money: "amount",
    name: sql`coalesce(nullif(x.counterparty_name,''),x.type::text)||' · '||to_char(x.occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD')`,
    allowed: sql`${standalone} AND ${activeAccount} AND ${activeCategory} AND (x.destination_account_id IS NULL OR EXISTS(SELECT 1 FROM accounts a WHERE a.id=x.destination_account_id AND a.deleted_at IS NULL))`,
    reason:
      "Check the account and category. Linked financial entries are retained in the full backup.",
  },
};
const canRestore = (policy: Policy) => policy.allowed ?? sql`true`;

export async function listArchives(db: Db, { kind, offset }: ArchiveQuery) {
  const size = 40;
  const sources = Object.entries(policies)
    .filter(([key]) => !kind || key === kind)
    .map(
      ([key, p]) => sql`
  SELECT ${key}::text AS kind,x.id,${p.name ?? sql`x.name`} AS name,x.deleted_at,
     ${p.money ? sql.identifier(p.money) : sql`NULL::numeric`} AS amount,
     ${p.money ? sql`x.currency` : sql`NULL::text`} AS currency,
     CASE WHEN ${canRestore(p)} THEN NULL::text ELSE ${p.reason ?? "Restore linked items first."}::text END AS blocked
   FROM ${sql.identifier(p.table)} x WHERE x.deleted_at IS NOT NULL AND (${p.include ?? sql`true`})`,
    );
  const result = await db.execute(sql`WITH archived AS (${sql.join(sources, sql` UNION ALL `)})
  SELECT (SELECT count(*)::int FROM archived) AS total,
  (SELECT count(*)::int FROM records r WHERE legacy_debt_id IS NOT NULL OR (debt_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM debts d WHERE d.id=r.debt_id))) AS historic,
  coalesce((SELECT jsonb_agg(jsonb_build_object('kind',kind,'id',id,'name',name,'deletedAt',
   to_char(deleted_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'amount',amount,'currency',currency,'blocked',blocked) ORDER BY deleted_at DESC,id,kind)
    FROM (SELECT * FROM archived ORDER BY deleted_at DESC,id,kind LIMIT ${size} OFFSET ${offset}) page),'[]'::jsonb) AS items`);
  const row = result.rows[0]!;
  return archivePage.parse({
    items: row.items,
    total: Number(row.total),
    next: Number(row.total) > offset + size ? offset + size : null,
    historicReferences: Number(row.historic),
  });
}

async function reactivateMovement(db: Db, id: string) {
  const [row] = await db.select().from(creditCardRecords).where(eq(creditCardRecords.id, id));
  if (!row?.deletedAt || row.walletRecordId || row.installment)
    throw conflictError("This movement is no longer available for restoration.");
  const policy = policies.cardRecords;
  try {
    const [, , , result] = await db.batch([
      lockCategoryWrites(db),
      lockCreditCard(db, row.creditCardId),
      creditCardRecordGuard(db, row.creditCardId, mapCreditCardRecord(row), id),
      db.execute(sql`UPDATE credit_card_records x SET deleted_at=NULL,updated_at=now()
      WHERE x.id=${id} AND x.credit_card_id=${row.creditCardId} AND x.deleted_at IS NOT NULL
        AND date_trunc('milliseconds', x.deleted_at)=${row.deletedAt.toISOString()}::timestamptz
        AND (${policy.include!}) AND (${canRestore(policy)}) RETURNING x.id`),
      ...cardStatementSyncQueries(db, row.creditCardId),
    ]);
    if (!result.rows.length) throw conflictError(policy.reason!);
  } catch (error) {
    cardMutationError(error);
  }
}

async function reactivatePayment(db: Db, id: string) {
  const [payment] = await db.select().from(creditCardPayments).where(eq(creditCardPayments.id, id));
  if (!payment?.deletedAt) throw conflictError("This payment is no longer void.");
  const [, result] = await db.batch([
    lockCreditCard(db, payment.creditCardId),
    db.execute(sql`WITH restored AS (
    UPDATE credit_card_payments x SET deleted_at=NULL WHERE x.id=${id} AND x.deleted_at IS NOT NULL
      AND x.credit_card_id=${payment.creditCardId} AND ${canRestore(policies.cardPayments)}
      AND EXISTS(SELECT 1 FROM credit_card_statements s WHERE s.id=x.statement_id AND s.credit_card_id=x.credit_card_id)
      AND NOT EXISTS (SELECT 1 FROM credit_card_payments p WHERE p.statement_id=x.statement_id
        AND p.deleted_at IS NULL AND p.created_at>x.deleted_at)
      AND x.amount_in_limit_currency + coalesce((SELECT sum(p.amount_in_limit_currency) FROM credit_card_payments p
          WHERE p.statement_id=x.statement_id AND p.deleted_at IS NULL),0) <= coalesce((
        SELECT sum(p.amount_in_limit_currency - coalesce((SELECT sum(r.amount_in_limit_currency) FROM credit_card_records r
          WHERE r.original_record_id=p.id AND r.deleted_at IS NULL AND r.kind='refund'),0))
        FROM credit_card_records p WHERE p.statement_id=x.statement_id AND p.kind='purchase' AND p.deleted_at IS NULL),0)
      AND NOT EXISTS (SELECT 1 FROM credit_card_payment_allocations a
        LEFT JOIN credit_card_records m ON m.id=a.credit_card_record_id
        WHERE a.payment_id=x.id AND (m.id IS NULL OR m.deleted_at IS NOT NULL OR m.credit_card_id<>x.credit_card_id
          OR m.statement_id IS DISTINCT FROM x.statement_id OR m.kind<>'purchase' OR m.updated_at>x.deleted_at
          OR a.amount_in_limit_currency>m.amount_in_limit_currency))
    RETURNING id) SELECT id FROM restored`),
    refreshCreditCardStatements(db, payment.creditCardId),
  ]);
  if (!result.rows.length)
    throw conflictError(
      "The statement or its purchases changed. Review the balance and enter a new payment.",
    );
}

export async function restoreArchive(db: Db, { kind, id }: ArchiveParams) {
  if (kind === "cardPayments") await reactivatePayment(db, id);
  else if (kind === "cardRecords") await reactivateMovement(db, id);
  else {
    const policy = policies[kind];
    const [, row] = await db.batch([
      lockCategoryWrites(db),
      db.execute(sql`UPDATE ${sql.identifier(policy.table)} x
    SET deleted_at=NULL,updated_at=now() ${policy.reactivate ?? sql.empty()}
    WHERE x.id=${id} AND x.deleted_at IS NOT NULL AND (${canRestore(policy)}) RETURNING id`),
    ]);
    if (!row.rows.length)
      throw conflictError(
        policy.reason ?? "This item has already changed or requires an archived reference.",
      );
  }
  return { restored: true as const };
}
