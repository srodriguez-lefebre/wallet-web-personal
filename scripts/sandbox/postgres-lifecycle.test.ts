import { afterAll, beforeAll, expect, inject, test } from "vitest";

import { createPostgresTestDatabase } from "./postgres-test.js";

type Fixture = Awaited<ReturnType<typeof createPostgresTestDatabase>>;
let first: Fixture, second: Fixture;

// Use the same database setup budget as the other repository tests. This
// case clones twice and must finish both connections before cleanup runs.
beforeAll(async () => {
  first = await createPostgresTestDatabase();
  second = await createPostgresTestDatabase();
}, 60_000);
afterAll(async () => {
  // Unwind the nested Neon transport overrides in reverse order.
  try {
    await second?.close();
  } finally {
    await first?.close();
  }
});

test("files clone a migrated template on one cluster without sharing synthetic rows", async () => {
  const config = inject("walletPostgres");
  expect(config).toBeDefined();
  expect(first.pool.options.port).toBe(config.port);
  expect(second.pool.options.port).toBe(config.port);
  expect(first.pool.options.database).not.toBe(second.pool.options.database);
  expect((await first.pool.query("SHOW server_encoding")).rows[0].server_encoding).toBe("UTF8");
  await first.pool.query("INSERT INTO tags(name,color) VALUES('Isolated fixture','#123456')");
  expect((await first.pool.query("SELECT name FROM tags")).rows).toHaveLength(1);
  expect((await second.pool.query("SELECT name FROM tags")).rows).toHaveLength(0);
  expect(
    (await second.pool.query("SELECT count(*)::int AS n FROM categories")).rows[0].n,
  ).toBeGreaterThan(0);
});
