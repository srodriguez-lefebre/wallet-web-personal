import { getTableColumns, getTableName, sql, type Table } from "drizzle-orm";

import { lockCategoryWrites } from "./category-references.js";
import { categoryKindAvailable, categoryReadColumns } from "./category-metadata.js";
import { cardMailSettingsAvailable } from "./cards/mail-settings.js";
import { walletBackupSchema } from "../../shared/schemas.js";
import { conflictError, validationError } from "../api/errors.js";
import { type DbClient } from "./client.js";
import { getWalletDataset } from "./dataset.js";
import { batchAssert } from "./batch.js";
import { pgErrorDetails } from "./pg-error.js";
import * as schema from "./schema.js";

import type { RestoreReceipt } from "../../shared/backup-contract.js";
const collections: Array<[string, Table, string?]> = [
  ["accounts", schema.accounts],
  ["categories", schema.categories, "parentId"],
  ["tags", schema.tags],
  ["creditCards", schema.creditCards],
  ["recordTemplates", schema.recordTemplates],
  ["merchants", schema.merchants],
  ["merchantAliases", schema.merchantAliases],
  ["merchantCategoryRules", schema.merchantCategoryRules],
  ["goals", schema.goals],
  ["recurringDebts", schema.recurringDebts],
  ["debts", schema.debts],
  ["creditCardStatements", schema.creditCardStatements],
  ["records", schema.records],
  ["creditCardRecords", schema.creditCardRecords, "originalRecordId"],
  ["creditCardPayments", schema.creditCardPayments],
  ["creditCardPaymentAllocations", schema.creditCardPaymentAllocations],
  ["goalReservationMovements", schema.goalReservationMovements, "reversesMovementId"],
  ["budgets", schema.budgets],
  ["exchangeRates", schema.exchangeRates],
  ["investments", schema.investments],
  ["installmentPlans", schema.installmentPlans],
  ["ingestionEvents", schema.ingestionEvents, "duplicateOfId"],
];
// Group rows by supplied columns so old backups still receive database defaults.
// Only schema-owned names become identifiers. All backup values remain parameters.
function bulkInsert(db: DbClient, table: Table, rows: Record<string, unknown>[], defer?: string) {
  const fields = getTableColumns(table);
  const groups = new Map<string, { names: string[]; rows: Record<string, unknown>[] }>();
  for (const row of rows) {
    const entries = Object.entries(fields).filter(
      ([key]) => key !== defer && row[key] !== undefined,
    );
    const names = entries.map(([, column]) => column.name);
    const key = names.join(",");
    const group = groups.get(key) ?? { names, rows: [] };
    group.rows.push(Object.fromEntries(entries.map(([name, column]) => [column.name, row[name]])));
    groups.set(key, group);
  }
  const queries = [];
  for (const { names, rows: values } of groups.values()) {
    const columns = sql.join(
      names.map((n) => sql.identifier(n)),
      sql`, `,
    );
    for (let i = 0; i < values.length; i += 1000) {
      const json = JSON.stringify(values.slice(i, i + 1000));
      queries.push(
        db.execute(sql`INSERT INTO ${table} (${columns}) SELECT ${columns}
       FROM jsonb_populate_recordset(NULL::${sql.identifier(getTableName(table))},${json}::jsonb)`),
      );
    }
  }
  if (defer) {
    const links = rows.filter((row) => row[defer]).map((row) => ({ id: row.id, ref: row[defer] }));
    if (links.length)
      queries.push(
        db.execute(sql`UPDATE ${table} AS t SET ${sql.identifier(fields[defer]!.name)}=src.ref
    FROM jsonb_to_recordset(${JSON.stringify(links)}::jsonb) src(id uuid,ref uuid) WHERE t.id=src.id`),
      );
  }
  return queries;
}

interface RestoreClaim {
  owner: string;
  total: number;
  receipt: RestoreReceipt;
}
/** Explicitly replaces a complete backup in one Neon transaction. No individual write can escape rollback. */
export async function restoreWalletBackup(db: DbClient, input: unknown) {
  await replaceWalletData(db, input);
  return getWalletDataset(db);
}
export async function replaceWalletData(db: DbClient, input: unknown, claim?: RestoreClaim) {
  const dataset = walletBackupSchema.parse(input);
  const snapshot = dataset as unknown as Record<string, unknown>;
  // Old backups can contain the identifier of an already removed debt. Keep
  // that identifier as provenance, never invent a debt or an active FK.
  const debtIds = new Set(dataset.debts.map((d) => d.id));
  snapshot.records = dataset.records.map((r) =>
    r.debtId && !debtIds.has(r.debtId) ? { ...r, legacyDebtId: r.debtId, debtId: undefined } : r,
  );
  if (dataset.merchants === undefined) {
    const [currentCategories, currentMerchants, currentAliases] = await db.batch([
      db.select(categoryReadColumns).from(schema.categories),
      db.select().from(schema.merchants),
      db.select().from(schema.merchantAliases),
    ]);
    const normalize = (name: string) => name.normalize("NFKC").trim().toLocaleLowerCase("es");
    snapshot.merchants = currentMerchants.map((merchant) => {
      const oldCategory = currentCategories.find((category) => category.id === merchant.categoryId);
      const exact = dataset.categories.find((category) => category.id === merchant.categoryId);
      const keyed = oldCategory?.systemKey
        ? dataset.categories.filter((category) => category.systemKey === oldCategory.systemKey)
        : [];
      const matches = exact
        ? [exact]
        : keyed.length
          ? keyed
          : dataset.categories.filter(
              (category) =>
                !category.systemKey &&
                oldCategory &&
                normalize(category.name) === normalize(oldCategory.name),
            );
      if (matches.length !== 1)
        throw validationError(
          "The backup cannot preserve a merchant category; include merchant rules or restore matching categories",
        );
      return { ...merchant, categoryId: matches[0]!.id };
    });
    snapshot.merchantAliases = currentAliases;
  }
  if (
    dataset.categories.some(({ kind }) => kind !== undefined) &&
    !(await categoryKindAvailable(db))
  )
    throw conflictError("Category types are available after the database migration");
  const preserveIngestion = dataset.ingestionEvents === undefined;
  const preservePolicies = dataset.merchantCategoryRules === undefined;
  const hasCardMailSettings = await cardMailSettingsAvailable(db);
  if (!hasCardMailSettings && dataset.cardMailSettings?.length)
    throw conflictError("Bank notice settings require the database migration");
  const restoreCollections = [...collections];
  if (hasCardMailSettings) restoreCollections.push(["cardMailSettings", schema.cardMailSettings]);
  const preserveCardMailSettings = hasCardMailSettings && dataset.cardMailSettings === undefined;
  const tables = [
    schema.recordTags,
    schema.recordGoals,
    schema.goalTags,
    schema.settings,
    schema.goalReservations,
    ...restoreCollections.map(([, table]) => table),
  ];
  const queries: unknown[] = [
    db.execute(sql`SELECT set_config('wallet.restoring','on',true)`),
    db.execute(
      sql`LOCK TABLE ${sql.join(
        tables.map((table) => sql.identifier(getTableName(table))),
        sql`, `,
      )} IN ACCESS EXCLUSIVE MODE`,
    ),
  ];
  if (claim) {
    const { owner, total, receipt } = claim;
    // Consume all parts and persist the receipt under the same table locks
    // as the replacement. Any later failure restores the staged ciphertext.
    queries.push(
      db.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${receipt.transferId}, 2))`),
      batchAssert(
        db,
        sql`(SELECT count(*) FROM wallet_transfer_parts WHERE owner=${owner} AND transfer_id=${receipt.transferId}
        AND checksum=${receipt.checksum} AND total=${total} AND expires_at>clock_timestamp() AND left(payload,1)<>'{')=${total}`,
      ),
      db.execute(
        sql`DELETE FROM wallet_transfer_parts WHERE owner=${owner} AND transfer_id=${receipt.transferId}`,
      ),
      db.execute(sql`INSERT INTO wallet_transfer_parts(owner,transfer_id,part,total,checksum,payload,expires_at)
       VALUES(${owner},${receipt.transferId},0,1,${receipt.checksum},${JSON.stringify(receipt)},now()+interval '30 minutes')`),
    );
  }
  queries.push(
    db.execute(sql`CREATE TEMP TABLE wallet_restore_session_state ON COMMIT DROP AS
    SELECT session_version,auth_attempts_pruned_at FROM settings`),
  );
  if (preservePolicies)
    queries.push(
      db.execute(
        sql`CREATE TEMP TABLE wallet_restore_policies ON COMMIT DROP AS SELECT * FROM merchant_category_rules`,
      ),
    );
  queries.push(
    db.execute(
      sql`CREATE TEMP TABLE wallet_restore_category_keys ON COMMIT DROP AS SELECT id,name,system_key FROM categories WHERE system_key IS NOT NULL`,
    ),
  );
  if (preserveIngestion) {
    // Capture after acquiring the lock: preparation must not discard a concurrent
    // ingestion's retry identity. The transaction owns and drops this staging table.
    const recordIds = JSON.stringify(dataset.records.map((record) => record.id));
    const cardIds = JSON.stringify(dataset.creditCardRecords.map((record) => record.id));
    queries.push(
      db.execute(sql`CREATE TEMP TABLE wallet_restore_ingestion ON COMMIT DROP AS
      WITH RECURSIVE excluded(id) AS (
        SELECT id FROM ingestion_events WHERE
          (record_id IS NOT NULL AND record_id NOT IN (SELECT value::uuid FROM jsonb_array_elements_text(${recordIds}::jsonb)))
          OR (credit_card_record_id IS NOT NULL AND credit_card_record_id NOT IN (SELECT value::uuid FROM jsonb_array_elements_text(${cardIds}::jsonb)))
        UNION
        SELECT child.id FROM ingestion_events child JOIN excluded parent ON child.duplicate_of_id = parent.id
      )
      SELECT event.* FROM ingestion_events event WHERE NOT EXISTS (SELECT 1 FROM excluded WHERE excluded.id = event.id)`),
    );
  }
  if (preserveCardMailSettings) {
    const cardIds = JSON.stringify(dataset.creditCards.map((card) => card.id));
    const accountIds = JSON.stringify(dataset.accounts.map((account) => account.id));
    queries.push(
      db.execute(sql`CREATE TEMP TABLE wallet_restore_card_mail ON COMMIT DROP AS
      SELECT * FROM card_mail_settings
      WHERE credit_card_id IN (SELECT value::uuid FROM jsonb_array_elements_text(${cardIds}::jsonb))
      AND (account_id IS NULL OR account_id IN (SELECT value::uuid FROM jsonb_array_elements_text(${accountIds}::jsonb)))`),
    );
  }
  for (const table of tables.slice(0, 5)) queries.push(db.execute(sql`DELETE FROM ${table}`));
  for (const [, table] of [...restoreCollections].reverse())
    queries.push(db.execute(sql`DELETE FROM ${table}`));
  for (const [key, table, defer] of restoreCollections) {
    let rows = (snapshot[key] ?? []) as Record<string, unknown>[];
    if (key === "goalReservationMovements" && !rows.length)
      rows = dataset.goalReservations.map((row) => ({ ...row, type: "reserve" }));
    queries.push(...bulkInsert(db, table, rows, defer));
  }
  if (preserveIngestion)
    queries.push(
      db.execute(sql`INSERT INTO ingestion_events SELECT * FROM wallet_restore_ingestion`),
    );
  if (preserveCardMailSettings)
    queries.push(
      db.execute(sql`INSERT INTO card_mail_settings SELECT * FROM wallet_restore_card_mail`),
    );
  if (preservePolicies)
    queries.push(
      db.execute(sql`INSERT INTO merchant_category_rules SELECT * FROM wallet_restore_policies`),
    );
  queries.push(
    db.execute(sql`UPDATE categories c SET system_key=previous.system_key
    FROM wallet_restore_category_keys previous
    WHERE c.id=previous.id AND c.system_key IS NULL
    AND NOT EXISTS(SELECT 1 FROM categories existing WHERE existing.system_key=previous.system_key)`),
    db.execute(sql`CREATE TEMP TABLE wallet_restore_key_matches ON COMMIT DROP AS
      SELECT c.id,previous.system_key FROM categories c JOIN wallet_restore_category_keys previous
      ON lower(btrim(normalize(c.name,NFKC)))=lower(btrim(normalize(previous.name,NFKC)))
      WHERE c.system_key IS NULL AND c.deleted_at IS NULL
      AND NOT EXISTS(SELECT 1 FROM categories existing WHERE existing.id=previous.id OR existing.system_key=previous.system_key)`),
    db.execute(sql`DO $$ BEGIN
      IF EXISTS(SELECT 1 FROM wallet_restore_key_matches GROUP BY id HAVING count(*)>1)
      OR EXISTS(SELECT 1 FROM wallet_restore_key_matches GROUP BY system_key HAVING count(*)>1)
      THEN RAISE EXCEPTION 'Ambiguous legacy category identity'
      USING ERRCODE='23514', CONSTRAINT='wallet_restore_category_key_ambiguous'; END IF;
      END $$`),
    db.execute(
      sql`UPDATE categories c SET system_key=matched.system_key FROM wallet_restore_key_matches matched WHERE c.id=matched.id`,
    ),
    db.execute(sql`SELECT wallet_assign_category_keys(true)`),
  );
  queries.push(...bulkInsert(db, schema.settings, [dataset.settings]));
  queries.push(
    db.execute(sql`UPDATE settings SET
    session_version=greatest(session_version,coalesce((SELECT max(session_version) FROM wallet_restore_session_state),1)),
    auth_attempts_pruned_at=(SELECT max(auth_attempts_pruned_at) FROM wallet_restore_session_state)`),
  );
  queries.push(
    ...bulkInsert(
      db,
      schema.recordTags,
      dataset.records.flatMap((record) =>
        record.tagIds.map((tagId) => ({ recordId: record.id, tagId })),
      ),
    ),
    ...bulkInsert(
      db,
      schema.recordGoals,
      dataset.records.flatMap((record) => {
        const links = record.goalAssociations.length
          ? record.goalAssociations
          : record.goalIds.map((goalId) => ({ goalId }));
        return links.map((link) => ({ ...link, recordId: record.id }));
      }),
    ),
    ...bulkInsert(
      db,
      schema.goalTags,
      dataset.goals.flatMap((goal) => goal.tagIds.map((tagId) => ({ goalId: goal.id, tagId }))),
    ),
  );
  try {
    await db.batch([lockCategoryWrites(db), ...queries] as unknown as Parameters<
      DbClient["batch"]
    >[0]);
  } catch (error) {
    if (pgErrorDetails(error).constraint === "wallet_restore_category_key_ambiguous")
      throw validationError(
        "Ambiguous category identities in backup; include explicit system keys or unique category names",
      );
    if (claim && pgErrorDetails(error).code === "22012")
      throw conflictError("The transfer expired or was already committed.");
    throw error;
  }
}
