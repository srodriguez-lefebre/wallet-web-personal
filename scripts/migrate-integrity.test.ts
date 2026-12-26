import { readFile } from "node:fs/promises";

import { expect, test } from "vitest";

import { createDb } from "../server/db/client.js";
import { createPostgresTestDatabase } from "./sandbox/postgres-test.js";
import { applyIntegrityMigration } from "./migrate-integrity.js";
import { inspectMigrationState, migrationManifest } from "./db-preflight.js";

test("0028 rolls back as a unit and enforces new links without rewriting old orphans", async () => {
  const fixture = await createPostgresTestDatabase({ empty: true });
  const { pool } = fixture;
  try {
    const manifest = await migrationManifest();
    await pool.query(
      "CREATE SCHEMA drizzle; CREATE TABLE drizzle.__drizzle_migrations (id serial primary key,hash text NOT NULL, created_at bigint)",
    );
    for (const entry of manifest.filter((e) => e.tag < "0028")) {
      await pool.query(
        await readFile(new URL(`../drizzle/migrations/${entry.tag}.sql`, import.meta.url), "utf8"),
      );
      await pool.query("INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES($1,$2)", [
        entry.legacyHashes[0] ?? entry.hash,
        entry.when,
      ]);
    }
    const orphan =
      "INSERT INTO records(type,amount,currency,payment_type,payment_status,exchange_rate_to_primary,occurred_at,debt_id) VALUES('expense',12,'UYU','debit','needs_review',1,'2026-01-01',gen_random_uuid())";
    await pool.query(orphan);
    const historic = await pool.query("SELECT id,amount,debt_id,updated_at FROM records");
    const before = await pool.query("SELECT * FROM drizzle.__drizzle_migrations ORDER BY id");
    const db = createDb();
    expect(await inspectMigrationState(db)).toMatchObject({
      integrityReadyToApply: true,
      hasOrphanDebts: true,
      integritySchemaReady: false,
    });
    await pool.query(
      "CREATE FUNCTION wallet_paid_purchase_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$",
    );
    await expect(applyIntegrityMigration(db)).rejects.toThrow();
    expect(
      (await pool.query("SELECT to_regclass('wallet_transfer_parts') AS staged")).rows,
    ).toEqual([{ staged: null }]);
    expect(
      (await pool.query("SELECT * FROM drizzle.__drizzle_migrations ORDER BY id")).rows,
    ).toEqual(before.rows);
    await pool.query("DROP FUNCTION wallet_paid_purchase_guard()");
    expect(await applyIntegrityMigration(db)).toMatchObject({ status: "applied" });
    expect(await inspectMigrationState(db)).toMatchObject({
      baselineAlreadyApplied: true,
      integritySchemaReady: true,
      hasOrphanDebts: true,
    });
    expect((await pool.query("SELECT id,amount,debt_id,updated_at FROM records")).rows).toEqual(
      historic.rows,
    );
    await pool.query("UPDATE records SET note='kept' WHERE debt_id IS NOT NULL");
    await expect(pool.query(orphan)).rejects.toMatchObject({ code: "23503" });
    expect(await applyIntegrityMigration(db)).toMatchObject({ status: "already_applied" });
    await pool.query("ALTER TABLE records DISABLE TRIGGER wallet_validate_record_amount");
    await expect(applyIntegrityMigration(db)).rejects.toThrow("Unexpected schema");
  } finally {
    await fixture.close();
  }
}, 60000);
