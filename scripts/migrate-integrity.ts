import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

import { sql } from "drizzle-orm";

import { createDb, type DbClient } from "../server/db/client.js";
import { pgErrorDetails } from "../server/db/pg-error.js";
import { inspectMigrationState, migrationManifest } from "./db-preflight.js";
import { assertProductionTarget } from "./production-target.js";

const tag = "0028_wallet_integrity";

export async function applyIntegrityMigration(db: DbClient) {
  const before = await inspectMigrationState(db);
  if (before.baselineAlreadyApplied && before.integritySchemaReady)
    return { status: "already_applied" as const };
  if (!before.integrityReadyToApply)
    throw new Error("Unexpected schema or journal. No DDL attempted.");
  const manifest = await migrationManifest();
  const entry = manifest.at(-1);
  if (entry?.tag !== tag || manifest.at(-2)?.tag !== "0027_card_installments")
    throw Error("Unexpected migration plan");
  const source = await readFile(
    new URL(`../drizzle/migrations/${tag}.sql`, import.meta.url),
    "utf8",
  );
  if (createHash("sha256").update(source).digest("hex") !== entry.hash)
    throw Error("Migration changed during preflight");
  const history = manifest.slice(0, -1).map(({ tag, when, hash, legacyHashes }) => ({
    stamp: when,
    digest: before.legacyCrlfMigrations.includes(tag) ? legacyHashes[0] : hash,
  }));
  // Lock and compare the entire journal again inside the DDL transaction.
  const queries: [...Parameters<DbClient["batch"]>[0]] = [
    db.execute(sql`SET LOCAL lock_timeout='8s'`),
    db.execute(sql`SELECT pg_advisory_xact_lock(1794715773)`),
    db.execute(sql`LOCK TABLE drizzle.__drizzle_migrations IN SHARE ROW EXCLUSIVE MODE`),
    db.execute(sql`WITH expected AS (SELECT * FROM jsonb_to_recordset(${JSON.stringify(history)}::jsonb) AS m(stamp bigint,digest text))
    SELECT 1 / CASE WHEN (SELECT count(*) FROM drizzle.__drizzle_migrations)=${history.length}
      AND NOT EXISTS (SELECT stamp,digest FROM expected EXCEPT SELECT created_at,hash FROM drizzle.__drizzle_migrations)
      THEN 1 ELSE 0 END AS valid`),
  ];
  for (const statement of source
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter(Boolean))
    queries.push(db.execute(sql.raw(statement)));
  queries.push(
    db.execute(
      sql`INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES(${entry.hash},${entry.when})`,
    ),
  );
  let uncertainResponseRecovered = false;
  try {
    await db.batch(queries);
  } catch (error) {
    // A lost HTTP response may follow a commit. Inspect instead of replaying.
    const state = await inspectMigrationState(db).catch(() => undefined);
    if (!state?.baselineAlreadyApplied) throw error;
    uncertainResponseRecovered = true;
  }
  const after = await inspectMigrationState(db);
  if (
    !after.baselineAlreadyApplied ||
    !after.integritySchemaReady ||
    JSON.stringify(after.legacyCrlfMigrations) !== JSON.stringify(before.legacyCrlfMigrations)
  )
    throw Error("Post-migration verification failed. Inspect schema before retrying.");
  return { status: "applied" as const, journalRows: manifest.length, uncertainResponseRecovered };
}

async function main() {
  const args = process.argv.slice(2);
  if (!args.includes("--production") || !args.includes("--apply"))
    throw Error("Explicit --production --apply required");
  const at = args.indexOf("--env-file");
  if (at !== -1) process.loadEnvFile(args[at + 1]);
  assertProductionTarget(process.env.DATABASE_URL);
  const db = createDb();
  const preflight = await inspectMigrationState(db);
  if (
    preflight.database !== decodeURIComponent(new URL(process.env.DATABASE_URL!).pathname.slice(1))
  )
    throw Error("Wrong database");
  console.log(JSON.stringify({ migration: tag, ...(await applyIntegrityMigration(db)) }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main().catch((error: unknown) => {
    console.error(
      JSON.stringify({
        error: "Migration stopped. Inspect the read-only preflight.",
        code: pgErrorDetails(error).code ?? null,
      }),
    );
    process.exitCode = 1;
  });
}
