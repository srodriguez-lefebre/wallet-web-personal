import { randomUUID } from "node:crypto";

import { neonConfig } from "@neondatabase/serverless";
import { afterAll, beforeAll, expect, test } from "vitest";

import { createPostgresTestDatabase } from "../../scripts/sandbox/postgres-test.js";
import { getCardStatementAgenda } from "./cards/read-models.js";
import { createDb } from "./client.js";
import { bootstrapWallet, getWalletDataset } from "./dataset.js";
import { bootstrapWalletReference, getWalletReference } from "./reference.js";

let fixture: Awaited<ReturnType<typeof createPostgresTestDatabase>>;
const account = randomUUID(),
  archived = randomUUID(),
  category = randomUUID();
beforeAll(async () => {
  fixture = await createPostgresTestDatabase();
  await fixture.pool.query(
    "INSERT INTO settings(primary_currency,review_seen_through) VALUES('UYU','2026-11-09T00:00:00Z')",
  );
  await fixture.pool.query(
    "INSERT INTO accounts(id,name,type,currency,initial_balance,color,icon,deleted_at) VALUES($1,'Synthetic active','bank','UYU',100,'blue','bank',NULL),($2,'Synthetic archived','bank','UYU',0,'blue','bank',now())",
    [account, archived],
  );
  await fixture.pool.query(
    "INSERT INTO categories(id,name,color,icon) VALUES($1,'Synthetic reference','blue','tag')",
    [category],
  );
  await fixture.pool.query(
    "INSERT INTO goals(name,target_amount,currency,color,icon) VALUES('Synthetic reference goal',100,'UYU','blue','flag')",
  );
  await fixture.pool.query(
    `INSERT INTO records(type,amount,currency,account_id,category_id,payment_type,payment_status,exchange_rate_to_primary,occurred_at,created_at,deleted_at) VALUES
    ('expense',10,'UYU',$1,$2,'debit','needs_review',1,'2020-06-01T01:30:00Z','2026-11-10T12:00:00Z',NULL),
    ('expense',20,'UYU',$1,$2,'debit','cancelled',1,'2020-07-01T12:00:00Z','2026-11-08T12:00:00Z',NULL),
    ('expense',30,'UYU',$1,$2,'debit','needs_review',1,'2010-01-01T12:00:00Z','2026-11-11T12:00:00Z',now())`,
    [account, category],
  );
}, 30_000);
afterAll(async () => fixture?.close());

test("reference reads one batch without writes or history payloads and keeps local calendar/review metadata", async () => {
  const previous = neonConfig.fetchFunction!;
  const queries: string[] = [];
  let calls = 0;
  neonConfig.fetchFunction = (input: string, init: RequestInit) => {
    calls++;
    const body = JSON.parse(init.body as string) as { queries: { query: string }[] };
    queries.push(...body.queries.map((row) => row.query));
    return previous(input, init);
  };
  try {
    const data = await getWalletReference(createDb(), { timeZone: "America/Montevideo" });
    expect(calls).toBe(1);
    expect(queries.some((query) => /\b(insert|update|delete)\b/i.test(query))).toBe(false);
    expect(data.accounts.map((row) => row.id)).toEqual([account]);
    expect(data.categories.some((row) => row.id === category)).toBe(true);
    expect(data.goals[0]).toMatchObject({ autoCaptureEnabled: false, tagIds: [] });
    for (const field of [
      "records",
      "creditCardRecords",
      "creditCardStatements",
      "creditCardPayments",
      "creditCardPaymentAllocations",
      "goalReservationMovements",
    ])
      expect(data).not.toHaveProperty(field);
    expect(data.recordSummary).toEqual({
      from: "2020-05-31",
      to: "2020-07-01",
      months: ["2020-07", "2020-05"],
      total: 2,
      review: 1,
      newReviews: 1,
      latestReviewAt: "2026-11-10T12:00:00.000Z",
    });
  } finally {
    neonConfig.fetchFunction = previous;
  }
});
test("reference bootstrap preserves its first page while the legacy snapshot/bootstrap contracts remain intact", async () => {
  const data = await bootstrapWalletReference(
    createDb(),
    { recordsLimit: 1, timeZone: "America/Montevideo" },
    new Date("2026-11-14T12:00:00Z"),
  );
  expect(data.reference).not.toHaveProperty("records");
  expect(data.recordsPage.items).toHaveLength(1);
  expect(data.recordsPage.hasMore).toBe(true);
  expect(data.recordsPage.nextCursor).toEqual(expect.any(String));
  expect(data.serverDate).toBe("2026-11-14");
  expect(data.generatedDebts).toEqual([]);
  const legacy = await getWalletDataset(createDb());
  expect(legacy.records).toHaveLength(2);
  const oldBootstrap = await bootstrapWallet(
    createDb(),
    { recordsLimit: 1 },
    new Date("2026-11-14T12:00:00Z"),
  );
  expect(oldBootstrap.dataset.records).toHaveLength(1);
  expect(oldBootstrap.recordsPage.hasMore).toBe(true);
});

test("compact reference metadata keeps global merchant rules and debt counts beyond the first records page", async () => {
  const debt = randomUUID();
  const ids = Array.from(
    { length: 8 },
    (_, index) => `11111111-1111-4111-8111-${String(index + 1).padStart(12, "0")}`,
  );
  await fixture.pool.query(
    "INSERT INTO debts(id,name,direction,original_amount,pending_amount,currency,counterparty_name,started_at,category_id) VALUES($1,'Synthetic metadata debt','payable',100,50,'UYU','Synthetic party','2020-01-01',$2)",
    [debt, category],
  );
  try {
    for (const [index, id] of ids.entries()) {
      const savedAt =
        index === 1
          ? "2026-11-10T12:00:00.000Z"
          : index < 3
            ? "2026-11-12T12:00:00.000Z"
            : `2026-11-${String(20 + index).padStart(2, "0")}T12:00:00.000Z`;
      await fixture.pool.query(
        "INSERT INTO records(id,type,amount,currency,account_id,category_id,debt_id,payment_type,payment_status,exchange_rate_to_primary,occurred_at,import_merchant,merchant_correction,note,deleted_at) VALUES($1,$2,10,'UYU',$3,$4,$5,$6,$7,1,$8,$9,$10::jsonb,'Synthetic private note',$11)",
        [
          id,
          index === 5 ? "income" : "expense",
          account,
          index === 4 ? null : category,
          debt,
          index === 6 ? "transfer" : "debit",
          index === 3 ? "cancelled" : "cleared",
          index === 1 ? "2027-01-01T12:00:00Z" : "2000-01-01T12:00:00Z",
          index % 2 ? "  Synthetic  Café " : "Ｓｙｎｔｈｅｔｉｃ Ｃａｆé",
          JSON.stringify({ savedAt, autoApply: index === 0 }),
          index === 7 ? new Date() : null,
        ],
      );
    }
    const data = await bootstrapWalletReference(
      createDb(),
      { recordsLimit: 1, timeZone: "America/Montevideo" },
      new Date("2026-11-14T12:00:00Z"),
    );
    expect(data.recordsPage.items.map((row) => row.id)).toEqual([ids[1]]);
    expect(data.reference.merchantCorrections.map((row) => row.id)).toEqual([ids[2]]);
    expect(data.reference.debtRecordCounts[debt]).toBe(7);
    expect(data.reference.archivedDebtRecordCounts?.[debt]).toBe(1);
    for (const rule of data.reference.merchantCorrections) {
      expect(rule).not.toHaveProperty("amount");
      expect(rule).not.toHaveProperty("currency");
      expect(rule).not.toHaveProperty("note");
      expect(rule).not.toHaveProperty("occurredAt");
      expect(rule.merchantCorrection).toEqual({
        savedAt: "2026-11-12T12:00:00.000Z",
        autoApply: false,
      });
    }
  } finally {
    await fixture.pool.query("DELETE FROM records WHERE id=ANY($1::uuid[])", [ids]);
    await fixture.pool.query("DELETE FROM debts WHERE id=$1", [debt]);
  }
});

test("opening the wallet catches up closed cycles once, using the issuer clock and leaving reads and open cycles untouched", async () => {
  const id = randomUUID();
  const now = new Date("2026-12-04T03:00:00Z");
  const db = createDb();
  await fixture.pool.query(
    "INSERT INTO credit_cards(id,name,issuer,last_four,credit_limit,limit_currency,closing_day,due_day,billing_time_zone,color,icon) VALUES($1,'Start up','QA bank','0061',5000,'UYU',3,12,'America/Montevideo','blue','credit-card')",
    [id],
  );
  await fixture.pool.query(
    "INSERT INTO credit_card_records(credit_card_id,kind,amount,currency,amount_in_limit_currency,exchange_rate_to_limit_currency,category_id,counterparty_name,occurred_at) VALUES($1,'purchase',10,'UYU',10,1,$2,'Closed','2026-11-18T15:00Z'),($1,'purchase',12,'UYU',12,1,$2,'Still open','2026-12-04T03:00Z')",
    [id, category],
  );
  const params = { recordsLimit: 1 };
  const query = { timeZone: "America/Montevideo" };
  const read = async () =>
    (await getCardStatementAgenda(db, query, now)).filter((e) => e.card.id === id);
  await bootstrapWalletReference(db, params, new Date("2026-12-04T02:59:00Z"));
  await getWalletReference(db, query);
  expect(await read()).toEqual([]);
  await bootstrapWalletReference(db, params, now);
  const first = await read();
  expect(first).toMatchObject([
    {
      dueAmountInLimitCurrency: 10,
      statement: { cycleEnd: "2026-12-04T02:59:59.999Z", billingTimeZone: "America/Montevideo" },
    },
  ]);
  await bootstrapWalletReference(db, params, now);
  expect(await read()).toEqual(first);
  const links = await fixture.pool.query(
    "SELECT statement_id FROM credit_card_records WHERE credit_card_id=$1 ORDER BY occurred_at",
    [id],
  );
  expect(links.rows).toEqual([{ statement_id: first[0]!.statement.id }, { statement_id: null }]);
});
