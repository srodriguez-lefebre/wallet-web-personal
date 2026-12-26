import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

import { sql } from "drizzle-orm";

import { createDb, type DbClient } from "../server/db/client.js";
import { pgErrorDetails } from "../server/db/pg-error.js";
import { assertProductionTarget } from "./production-target.js";

class PreflightInputError extends Error {}
export function endpointFingerprint(connection: string) {
  let url: URL;
  try {
    url = new URL(connection);
  } catch {
    throw new PreflightInputError("Invalid PostgreSQL connection URL");
  }
  if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname.endsWith(".neon.tech"))
    throw new PreflightInputError("Expected a Neon PostgreSQL endpoint");
  return createHash("sha256")
    .update(url.hostname.replace("-pooler.", ".").toLowerCase())
    .digest("hex");
}
export function verifyEndpoint(connection: string, expected: string) {
  if (!/^[a-f0-9]{64}$/.test(expected) || endpointFingerprint(connection) !== expected)
    throw new PreflightInputError(
      "Endpoint fingerprint mismatch; no database connection attempted",
    );
}
// Production journal used Windows CRLF for exactly these six SQL files. Their
// SHA-256 and timestamps were matched to the byte-exact CRLF form of tracked SQL.
// Never rewrite that journal, replay those migrations, or accept arbitrary drift.
const legacyCrlfTags = new Set([
  "0015_financial_integrity",
  "0016_credit_card_payment_idempotency",
  "0017_review_financial_guards",
  "0018_amusing_union_jack",
  "0019_review_activity_accounting",
  "0020_merchant_match_mode",
]);
export async function migrationManifest() {
  const folder = new URL("../drizzle/migrations/", import.meta.url);
  const journal = JSON.parse(await readFile(new URL("meta/_journal.json", folder), "utf8")) as {
    entries: { tag: string; when: number }[];
  };
  return Promise.all(
    journal.entries.map(async (entry) => {
      const text = await readFile(new URL(`${entry.tag}.sql`, folder), "utf8");
      const digest = (value: string) => createHash("sha256").update(value).digest("hex");
      return {
        ...entry,
        hash: digest(text),
        legacyHashes: legacyCrlfTags.has(entry.tag)
          ? [digest(text.replace(/\r\n/g, "\n").replace(/\n/g, "\r\n"))]
          : [],
      };
    }),
  );
}

const baselineColumns = Object.fromEntries([
  ...[
    "budgets.deleted_at",
    "credit_card_payments.deleted_at",
    "debts.deleted_at",
    "installment_plans.deleted_at",
    "investments.deleted_at",
    "recurring_debts.deleted_at",
    "settings.auth_attempts_pruned_at",
    "tags.deleted_at",
  ].map((name) => [name, { type: "timestamp with time zone", nullable: "YES", default: null }]),
  ...[
    "debts.created_at",
    "debts.updated_at",
    "installment_plans.created_at",
    "installment_plans.updated_at",
  ].map((name) => [name, { type: "timestamp with time zone", nullable: "NO", default: "now()" }]),
  ["settings.singleton", { type: "boolean", nullable: "NO", default: "true" }],
  ["settings.session_version", { type: "integer", nullable: "NO", default: "1" }],
] as [string, { type: string; nullable: string; default: string | null }][]);
const baselineIndexes = {
  credit_card_records_original_record_idx: ["credit_card_records", "original_record_id"],
  credit_card_records_category_idx: ["credit_card_records", "category_id"],
  records_category_idx: ["records", "category_id"],
  records_destination_account_idx: ["records", "destination_account_id"],
  records_payment_status_active_idx: ["records", "payment_status"],
  records_debt_idx: ["records", "debt_id"],
  settings_singleton_idx: ["settings", "singleton"],
};
/** Read-only metadata and aggregate guards. Never returns records, credentials or financial amounts. */
export async function inspectMigrationState(db: DbClient) {
  const results = await db.batch([
    db.execute(sql`SET TRANSACTION READ ONLY`),
    db.execute(
      sql`SELECT current_database() AS database,to_regclass('drizzle.__drizzle_migrations')::text AS journal`,
    ),
    db.execute(
      sql`SELECT table_name,column_name,data_type,is_nullable,column_default,numeric_precision,numeric_scale
        FROM information_schema.columns WHERE table_schema='public'`,
    ),
    db.execute(sql`SELECT count(*)<=1 AS singleton_ready FROM settings`),
    db.execute(
      sql`SELECT EXISTS(SELECT 1 FROM records r WHERE r.debt_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM debts d WHERE d.id=r.debt_id)) AS orphan_debts`,
    ),
    db.execute(
      sql`SELECT p.indexname,p.indexdef,p.tablename,i.indisvalid FROM pg_indexes p JOIN pg_class c ON c.relname=p.indexname JOIN pg_namespace n ON n.oid=c.relnamespace AND n.nspname=p.schemaname JOIN pg_index i ON i.indexrelid=c.oid WHERE p.schemaname='public' AND p.indexname IN (${sql.join(
        Object.keys(baselineIndexes).map((name) => sql`${name}`),
        sql`, `,
      )})`,
    ),
    db.execute(
      sql`SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid='settings'::regclass AND conname='settings_singleton_true'`,
    ),
    db.execute(
      sql`SELECT pg_get_constraintdef(oid) AS definition, convalidated
        FROM pg_constraint WHERE conrelid='categories'::regclass AND conname='categories_kind_check'`,
    ),
    db.execute(sql`SELECT
      count(*) FILTER(WHERE amount <> round(amount, 2))::int AS amounts_to_round,
      count(*) FILTER(WHERE round(amount, 2) <= 0 OR round(amount, 2) >= 1000000000000)::int AS invalid_amounts
      FROM record_templates`),
    db.execute(sql`SELECT to_regclass('public.spending_records') IS NOT NULL AS projection,
      EXISTS(SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.card_installment_number') AND indisunique AND indisvalid) AS numbered,
      EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='protect_card_installment' AND tgrelid='credit_card_records'::regclass AND tgenabled IN ('O','A')) AS protected`),
    db.execute(sql`SELECT
      (SELECT pg_get_indexdef(indexrelid) FROM pg_index WHERE indexrelid=to_regclass('public.credit_card_statements_card_cycle_idx') AND indisunique AND indisvalid) AS cycle_index,
      (SELECT count(*)::int FROM pg_constraint WHERE connamespace='public'::regnamespace AND conname IN
        ('records_debt_id_debts_id_fk','card_billing_time_zone_check','statement_billing_time_zone_check','legacy_debt_exclusive','transfer_parts_bounds')) AS constraints,
      EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='records'::regclass AND confrelid='debts'::regclass
        AND conname='records_debt_id_debts_id_fk' AND contype='f' AND pg_get_constraintdef(oid) LIKE 'FOREIGN KEY (debt_id) REFERENCES debts(id)%') AS debt_fk,
      (SELECT count(*)::int FROM pg_trigger WHERE (tgrelid,tgname) IN (
        ('debts'::regclass,'wallet_protect_debt_identity'),('records'::regclass,'wallet_validate_record_amount'),
        ('credit_card_records'::regclass,'wallet_protect_paid_purchase')) AND tgenabled IN ('O','A')) AS guards,
      (SELECT count(*)::int FROM pg_index WHERE indrelid=to_regclass('public.wallet_transfer_parts') AND indisvalid
        AND ((indexrelid=to_regclass('public.wallet_transfer_parts_key') AND indisunique)
              OR indexrelid=to_regclass('public.wallet_transfer_expiry_idx'))) AS indexes`),
  ]);
  const columnDetails = new Map(
    results[2].rows.map((row) => [`${String(row.table_name)}.${String(row.column_name)}`, row]),
  );
  const columns = new Set(columnDetails.keys());
  const missingBaseline = Object.keys(baselineColumns).filter((column) => !columns.has(column));
  const invalidColumns = Object.entries(baselineColumns)
    .filter(([name, expected]) => {
      const row = columnDetails.get(name);
      return (
        row &&
        (row.data_type !== expected.type ||
          row.is_nullable !== expected.nullable ||
          row.column_default !== expected.default)
      );
    })
    .map(([name]) => name);
  const indexDefinitions = new Map(
    results[5].rows.map((row) => [
      String(row.indexname),
      {
        definition: String(row.indexdef).replaceAll('"', "").replace(/\s+/g, "").toLowerCase(),
        table: row.tablename,
        valid: row.indisvalid,
      },
    ]),
  );
  const missingIndexes = Object.keys(baselineIndexes).filter((name) => !indexDefinitions.has(name));
  const invalidIndexes = Object.entries(baselineIndexes)
    .filter(([name, [table, column]]) => {
      const index = indexDefinitions.get(name);
      if (!index) return false;
      const unique = name === "settings_singleton_idx" ? "unique" : "";
      const predicate =
        name === "records_payment_status_active_idx" ? "where(deleted_atisnull)" : "";
      const expected = `create${unique}index${name}onpublic.${table}usingbtree(${column})${predicate}`;
      return !index.valid || index.table !== table || index.definition !== expected;
    })
    .map(([name]) => name);
  const singletonConstraint = results[6].rows[0]?.definition;
  const singletonConstraintReady =
    typeof singletonConstraint === "string" &&
    singletonConstraint.replace(/\s+/g, "").toLowerCase() === "check(singleton)";
  const manifest = await migrationManifest();
  const hasJournal = Boolean(results[1].rows[0]?.journal);
  const applied = hasJournal
    ? (
        await db.batch([
          db.execute(sql`SET TRANSACTION READ ONLY`),
          db.execute(
            sql`SELECT hash,created_at FROM drizzle.__drizzle_migrations ORDER BY created_at`,
          ),
        ])
      )[1].rows
    : [];
  const knownHashes = new Map(
    manifest.flatMap((entry) =>
      [entry.hash, ...entry.legacyHashes].map((hash) => [hash, entry] as const),
    ),
  );
  const recognized = applied.map((row) => knownHashes.get(String(row.hash)));
  const appliedTags = new Set(
    recognized.filter((entry) => entry !== undefined).map((entry) => entry.tag),
  );
  const unknownHashes =
    appliedTags.size !== applied.length ||
    applied.some(
      (row, index) =>
        !recognized[index] || String(row.created_at) !== String(recognized[index]?.when),
    );
  const pending = manifest.filter((entry) => !appliedTags.has(entry.tag)).map((entry) => entry.tag);
  const legacyCrlfMigrations = applied.flatMap((row, index) => {
    const entry = recognized[index];
    return entry &&
      String(row.created_at) === String(entry.when) &&
      entry.legacyHashes.includes(String(row.hash)) &&
      row.hash !== entry.hash
      ? [entry.tag]
      : [];
  });
  const singletonReady = results[3].rows[0]?.singleton_ready === true;
  const ready =
    hasJournal &&
    !unknownHashes &&
    singletonReady &&
    columns.has("goal_reservations.id") &&
    pending.length === 1 &&
    pending[0] === "0022_repository_baseline" &&
    missingBaseline.length === Object.keys(baselineColumns).length &&
    missingIndexes.length === Object.keys(baselineIndexes).length &&
    !singletonConstraint;
  const kindColumn = columnDetails.get("categories.kind");
  const kindConstraint = results[7].rows[0];
  const categoryKindSchemaReady =
    kindColumn?.data_type === "text" &&
    kindColumn.is_nullable === "NO" &&
    kindColumn.column_default === "'both'::text" &&
    kindConstraint?.convalidated === true &&
    String(kindConstraint.definition).replace(/\s|[()]|::text/g, "") ===
      "CHECKkind=ANYARRAY['expense','income','both']";
  const categoryKindReadyToApply =
    hasJournal &&
    !unknownHashes &&
    singletonReady &&
    columns.has("goal_reservations.id") &&
    pending.length === 1 &&
    pending[0] === "0024_category_kind" &&
    !columns.has("categories.kind") &&
    !kindConstraint &&
    missingBaseline.length === 0 &&
    invalidColumns.length === 0 &&
    missingIndexes.length === 0 &&
    invalidIndexes.length === 0 &&
    singletonConstraintReady;
  const templateAmount = columnDetails.get("record_templates.amount");
  const moneyPrecisionSchemaReady =
    templateAmount?.data_type === "numeric" &&
    templateAmount.numeric_precision === 14 &&
    templateAmount.numeric_scale === 2;
  const templateAmountsToRound = Number(results[8].rows[0]?.amounts_to_round);
  const moneyPrecisionReadyToApply =
    hasJournal &&
    !unknownHashes &&
    singletonReady &&
    columns.has("goal_reservations.id") &&
    pending.length === 1 &&
    pending[0] === "0025_money_precision" &&
    categoryKindSchemaReady &&
    templateAmount?.data_type === "numeric" &&
    templateAmount.numeric_scale === null &&
    results[8].rows[0]?.invalid_amounts === 0 &&
    missingBaseline.length === 0 &&
    invalidColumns.length === 0 &&
    missingIndexes.length === 0 &&
    invalidIndexes.length === 0 &&
    singletonConstraintReady;
  const objects = results[9].rows[0];
  const installmentSchemaReady =
    columnDetails.get("credit_card_records.installment")?.data_type === "jsonb" &&
    objects?.projection === true &&
    objects.numbered === true &&
    objects.protected === true;
  const integrity = results[10].rows[0];
  const integrityColumns = {
    "records.legacy_debt_id": "uuid",
    "credit_card_records.cycle_rule": "jsonb",
    "debts.adjustments": "jsonb",
    "credit_cards.billing_time_zone": "text",
    "credit_card_statements.billing_time_zone": "text",
    "spending_records.statement_day": "date",
    "settings.local_classification_only": "boolean",
    "wallet_transfer_parts.transfer_id": "uuid",
    "wallet_transfer_parts.part": "integer",
    "wallet_transfer_parts.total": "integer",
    "wallet_transfer_parts.owner": "text",
    "wallet_transfer_parts.checksum": "text",
    "wallet_transfer_parts.payload": "text",
    "wallet_transfer_parts.expires_at": "timestamp with time zone",
  };
  const integritySchemaReady =
    Object.entries(integrityColumns).every(([key, type]) => {
      const row = columnDetails.get(key);
      return (
        row?.data_type === type &&
        row.is_nullable ===
          (key === "spending_records.statement_day" ||
          key === "records.legacy_debt_id" ||
          key === "credit_card_records.cycle_rule"
            ? "YES"
            : "NO")
      );
    }) &&
    integrity?.debt_fk === true &&
    String(integrity.cycle_index).endsWith("(credit_card_id, cycle_start, cycle_end, due_at)") &&
    integrity.constraints === 5 &&
    integrity.guards === 3 &&
    integrity.indexes === 2;
  const baseReady =
    installmentSchemaReady &&
    hasJournal &&
    !unknownHashes &&
    singletonReady &&
    columns.has("goal_reservations.id") &&
    categoryKindSchemaReady &&
    moneyPrecisionSchemaReady &&
    missingBaseline.length === 0 &&
    invalidColumns.length === 0 &&
    missingIndexes.length === 0 &&
    invalidIndexes.length === 0 &&
    singletonConstraintReady;
  const complete = baseReady && pending.length === 0 && integritySchemaReady;
  const integrityReadyToApply =
    baseReady &&
    pending.length === 1 &&
    pending[0] === "0028_wallet_integrity" &&
    Object.keys(integrityColumns).every((key) => !columns.has(key)) &&
    integrity?.constraints === 0 &&
    String(integrity.cycle_index).endsWith("(credit_card_id, cycle_start, cycle_end)") &&
    integrity.guards === 0 &&
    integrity.indexes === 0;
  const database = results[1].rows[0]?.database;
  return {
    database: typeof database === "string" ? database : "",
    targetVerified: false,
    journalPresent: hasJournal,
    unknownMigrationHashes: unknownHashes,
    legacyCrlfMigrations,
    pendingMigrations: pending,
    missingBaselineColumns: missingBaseline,
    invalidBaselineColumns: invalidColumns,
    missingBaselineIndexes: missingIndexes,
    invalidBaselineIndexes: invalidIndexes,
    singletonConstraintReady,
    settingsSingletonReady: singletonReady,
    legacyReservationTablePresent: columns.has("goal_reservations.id"),
    hasOrphanDebts: results[4].rows[0]?.orphan_debts === true,
    categoryKindReadyToApply,
    categoryKindSchemaReady,
    moneyPrecisionReadyToApply,
    moneyPrecisionSchemaReady,
    templateAmountsToRound,
    installmentSchemaReady,
    integritySchemaReady,
    integrityReadyToApply,
    baselineReadyToApply: ready,
    baselineAlreadyApplied: complete,
  };
}
async function main() {
  const args = process.argv.slice(2);
  const value = (flag: string) => {
    const index = args.indexOf(flag);
    return index >= 0 ? args[index + 1] : undefined;
  };
  const expected = value("--expected-endpoint-sha256");
  const production = args.includes("--production");
  if (!expected && !production)
    throw new PreflightInputError(
      "--expected-endpoint-sha256 is required; no database connection attempted",
    );
  const envFile = value("--env-file");
  if (envFile) {
    try {
      process.loadEnvFile(envFile);
    } catch {
      throw new PreflightInputError("Could not load the explicit environment file");
    }
  }
  const connection = process.env.DATABASE_URL;
  if (!connection) throw new PreflightInputError("DATABASE_URL is not configured");
  if (production) assertProductionTarget(connection);
  else verifyEndpoint(connection, expected!);
  const state = await inspectMigrationState(createDb());
  const configured = decodeURIComponent(new URL(connection).pathname.slice(1));
  const { database, ...report } = state;
  console.log(
    JSON.stringify(
      { ...report, targetVerified: true, databaseMatchesConfiguredPath: database === configured },
      null,
      2,
    ),
  );
  if (
    database !== configured ||
    (!state.baselineReadyToApply &&
      !state.baselineAlreadyApplied &&
      !state.categoryKindReadyToApply &&
      !state.moneyPrecisionReadyToApply &&
      !state.integrityReadyToApply)
  )
    process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main().catch((error: unknown) => {
    console.error(
      JSON.stringify({
        error: error instanceof PreflightInputError ? error.message : "Database preflight failed",
        code: pgErrorDetails(error).code ?? null,
      }),
    );
    process.exitCode = 1;
  });
}
