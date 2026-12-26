import { readFile } from "node:fs/promises";

import { z } from "zod";
import { generateDrizzleJson, generateMigration, type DrizzleSnapshotJSON } from "drizzle-kit/api";

import * as schema from "../server/db/schema.js";

// Offline only. SQL-only objects (views, triggers and expression indexes) are
// verified by preflight and the integration tests, not by drizzle-kit.
const meta = new URL("../drizzle/migrations/meta/", import.meta.url);
const { entries } = JSON.parse(await readFile(new URL("_journal.json", meta), "utf8")) as {
  entries: { tag: string; idx: number; when: number }[];
};
if (
  !entries.length ||
  entries.some((e, i) => e.idx !== i || (i > 0 && entries[i - 1]!.when >= e.when))
)
  throw Error("Invalid migration order");
const tag = entries.at(-1)!.tag.split("_")[0]!;
const snapshot = z
  .looseObject({
    id: z.uuid(),
    dialect: z.literal("postgresql"),
    tables: z.record(z.string(), z.unknown()),
  })
  .parse(JSON.parse(await readFile(new URL(tag + "_snapshot.json", meta), "utf8")));
const changes = await generateMigration(
  snapshot as DrizzleSnapshotJSON,
  generateDrizzleJson(schema, snapshot.id),
);
if (changes.length) throw Error("Drizzle snapshot differs from the schema: " + changes.join("\n"));
console.log("Drizzle snapshot " + tag + " matches the schema.");
