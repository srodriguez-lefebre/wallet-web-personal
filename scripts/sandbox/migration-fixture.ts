import { readFile } from "node:fs/promises";

import { migrationManifest } from "../db-preflight.js";
import { createPostgresTestDatabase } from "./postgres-test.js";

/** Rebuild the schema that actually preceded a versioned migration. */
export async function beforeMigration(tag: string) {
  const manifest = await migrationManifest();
  const index = manifest.findIndex((entry) => entry.tag === tag);
  if (index < 1) throw new Error("Unknown migration fixture " + tag);
  const fixture = await createPostgresTestDatabase({ empty: true });
  const { pool } = fixture;
  try {
    await pool.query(
      "CREATE SCHEMA drizzle; CREATE TABLE drizzle.__drizzle_migrations (id serial primary key,hash text NOT NULL, created_at bigint)",
    );
    for (const entry of manifest.slice(0, index)) {
      await pool.query(
        await readFile(
          new URL("../../drizzle/migrations/" + entry.tag + ".sql", import.meta.url),
          "utf8",
        ),
      );
      await pool.query("INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES($1,$2)", [
        entry.legacyHashes[0] ?? entry.hash,
        entry.when,
      ]);
    }
    return fixture;
  } catch (error) {
    await fixture.close();
    throw error;
  }
}
