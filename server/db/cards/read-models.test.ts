import { randomUUID } from "node:crypto";

import { neonConfig } from "@neondatabase/serverless";
import { afterAll, beforeAll, expect, test, vi } from "vitest";

import { getCardActivity, getCardSchedule } from "./activity.js";
import { createPostgresTestDatabase } from "../../../scripts/sandbox/postgres-test.js";
import { calculateCreditCardCategoryUsage } from "../../../shared/cards.js";
import { selectPendingCardStatements } from "../../../src/lib/cards-presentation.js";
import { getAnalyticsSummary } from "../analytics.js";
import { createDb } from "../client.js";
import { getWalletBackup, getWalletDataset } from "../dataset.js";
import { listRecords } from "../records/list.js";
import { restoreWalletBackup } from "../wallet-restore.js";
import { payCreditCardStatement } from "./payments.js";
import { updateCreditCard } from "./movements.js";
import { cardStatementSyncQueries, ensureCreditCardStatements } from "./cycles.js";
import { schedulePurchase } from "./installments.js";
import { getCreditCardSummaries, getCreditCardSummary } from "./summary.js";
import { getCardCategoryUsage, getCardLedger, getCardStatementAgenda } from "./read-models.js";

let fixture: Awaited<ReturnType<typeof createPostgresTestDatabase>>;
const card = randomUUID(),
  archived = randomUUID(),
  statement = randomUUID(),
  archivedStatement = randomUUID(),
  futureStatement = randomUUID();
const root = randomUUID(),
  child = randomUUID(),
  other = randomUUID(),
  bank = randomUUID();
const purchase = randomUUID(),
  second = randomUUID(),
  linked = randomUUID(),
  payment = randomUUID(),
  deletedPayment = randomUUID();
const now = new Date("2026-11-14T12:00:00Z");
beforeAll(async () => {
  vi.stubEnv("TZ", "America/Montevideo");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  fixture = await createPostgresTestDatabase();
  await fixture.pool.query("INSERT INTO settings(primary_currency) VALUES('UYU')");
  await fixture.pool.query(
    "INSERT INTO accounts(id,name,type,currency,initial_balance,color,icon) VALUES($1,'Synthetic card bank','bank','UYU',10000,'blue','bank')",
    [bank],
  );
  await fixture.pool.query(
    "INSERT INTO categories(id,name,color,icon) VALUES($1,'Synthetic root','blue','tag'),($2,'Synthetic second root','red','tag')",
    [root, other],
  );
  await fixture.pool.query(
    "INSERT INTO categories(id,name,parent_id,color,icon) VALUES($1,'Synthetic child',$2,'blue','tag')",
    [child, root],
  );
  await fixture.pool.query(
    "INSERT INTO credit_cards(id,name,issuer,last_four,credit_limit,limit_currency,closing_day,due_day,color,icon,is_active) VALUES($1,'Synthetic active','Bank','1234',1000,'USD',31,15,'blue','card',true),($2,'Synthetic archived','Bank','9876',1000,'USD',31,10,'red','card',false)",
    [card, archived],
  );
  await fixture.pool.query(
    "INSERT INTO credit_card_statements(id,credit_card_id,cycle_start,cycle_end,due_at,closed_at,status) VALUES($1,$2,'2026-10-01','2026-10-31','2026-11-15T01:00:00Z','2026-10-31','paid'),($3,$4,'2026-10-01','2026-10-31','2026-11-10','2026-10-31','pending'),($5,$2,'2026-11-01','2026-11-30','2026-12-15','2026-11-30','pending')",
    [statement, card, archivedStatement, archived, futureStatement],
  );
  await fixture.pool.query(
    "INSERT INTO records(id,type,amount,currency,credit_card_id,account_id,account_amount,category_id,payment_type,payment_status,exchange_rate_to_primary,occurred_at) VALUES($1,'expense',100,'USD',$2,$3,4000,$4,'credit','cleared',40,'2026-10-10')",
    [linked, card, bank, child],
  );
  await fixture.pool.query(
    "INSERT INTO credit_card_records(id,credit_card_id,wallet_record_id,statement_id,kind,amount,currency,amount_in_limit_currency,exchange_rate_to_limit_currency,category_id,occurred_at) VALUES($1,$2,$3,$4,'purchase',100,'USD',100,1,$5,'2026-10-10'),($6,$2,NULL,$4,'purchase',50,'EUR',100,2,$7,'2026-10-11')",
    [purchase, card, linked, statement, child, second, other],
  );
  await fixture.pool.query(
    "INSERT INTO credit_card_records(credit_card_id,statement_id,kind,amount,currency,amount_in_limit_currency,exchange_rate_to_limit_currency,category_id,occurred_at,deleted_at) VALUES($1,$2,'purchase',40,'USD',40,1,$3,'2026-10-12',NULL),($4,$5,'purchase',7,'USD',7,1,$3,'2026-10-29',NULL),($4,$5,'purchase',99,'USD',99,1,$3,'2026-11-20',NULL),($4,$5,'purchase',777,'USD',777,1,$3,'2026-10-13',now())",
    [archived, archivedStatement, root, card, futureStatement],
  );
  await fixture.pool.query(
    "INSERT INTO credit_card_records(credit_card_id,kind,original_record_id,amount,currency,amount_in_limit_currency,exchange_rate_to_limit_currency,category_id,occurred_at) VALUES($1,'refund',$2,20,'USD',20,1,$3,'2026-11-01')",
    [card, purchase, child],
  );
  await fixture.pool.query(
    "INSERT INTO credit_card_payments(id,credit_card_id,statement_id,amount,currency,amount_in_limit_currency,occurred_at,deleted_at) VALUES($1,$2,$3,50,'USD',50,'2026-11-02',NULL),($4,$2,$3,999,'USD',999,'2026-11-03',now()),($5,$2,$3,30,'USD',30,'2026-11-20',NULL)",
    [payment, card, statement, deletedPayment, randomUUID()],
  );
  await fixture.pool.query(
    "INSERT INTO credit_card_payment_allocations(payment_id,credit_card_record_id,amount,amount_in_limit_currency) VALUES($1,$2,50,50),($3,$2,999,999)",
    [payment, purchase, deletedPayment],
  );
  await fixture.pool.query(
    "INSERT INTO records(type,amount,currency,credit_card_id,category_id,payment_type,payment_status,exchange_rate_to_primary,occurred_at,deleted_at) VALUES('expense',10,'USD',$1,NULL,'credit','cleared',40,'2026-10-14',NULL),('income',5,'USD',$1,NULL,'credit','cleared',40,'2026-11-01',NULL),('expense',15,'BRL',$1,$2,'credit','needs_review',0,'2026-10-15',NULL),('expense',999,'USD',$1,$2,'credit','cancelled',40,'2026-10-16',NULL),('expense',888,'USD',$1,$2,'credit','cleared',40,'2026-10-16',now())",
    [card, child],
  );
}, 60_000);
afterAll(async () => {
  await fixture?.close();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});
test("statement agenda preserves FIFO, viewer dates, archived cards and ignores future payments or stale status", async () => {
  const data = await getWalletDataset(createDb());
  const actual = await getCardStatementAgenda(createDb(), { timeZone: "America/Montevideo" }, now);
  expect(actual).toEqual(selectPendingCardStatements(data, now));
  expect(actual.find((row) => row.statement.id === statement)).toMatchObject({
    dueAmountInLimitCurrency: 130,
    daysUntilDue: 0,
    urgency: "today",
    currencyBreakdown: [
      { currency: "EUR", amount: 50 },
      { currency: "USD", amount: 30 },
    ],
  });
  expect(actual.some((row) => row.card.id === archived)).toBe(true);
  expect(actual.some((row) => row.statement.id === futureStatement)).toBe(false);
});
test("agenda derives calendar days in the requested timezone", async () => {
  vi.stubEnv("TZ", "Europe/Paris");
  try {
    const data = await getWalletDataset(createDb());
    const actual = await getCardStatementAgenda(createDb(), { timeZone: "Europe/Paris" }, now);
    expect(actual).toEqual(selectPendingCardStatements(data, now));
    expect(actual.find((row) => row.statement.id === statement)?.daysUntilDue).toBe(1);
  } finally {
    vi.stubEnv("TZ", "America/Montevideo");
  }
});
test("category usage retains root descendants, legacy wallet movements, uncategorized share and frozen card values", async () => {
  const data = await getWalletDataset(createDb());
  for (const item of data.creditCards) {
    const expected = calculateCreditCardCategoryUsage(data, item, now),
      actual = await getCardCategoryUsage(createDb(), item.id, now);
    expect(actual.map((row) => row.id).sort()).toEqual(expected.map((row) => row.id).sort());
    for (const row of expected)
      expect(actual.find((value) => value.id === row.id)?.amount).toBeCloseTo(row.amount, 10);
  }
});
test("one read-only ledger batch only sends this card's active history and allocations of active payments", async () => {
  const data = await getWalletDataset(createDb());
  let calls = 0;
  const previous = neonConfig.fetchFunction!;
  neonConfig.fetchFunction = (input: string, init: RequestInit) => {
    calls++;
    return previous(input, init);
  };
  try {
    const ledger = await getCardLedger(createDb(), card);
    expect(calls).toBe(1);
    expect(ledger).not.toHaveProperty("records");
    expect(ledger.creditCardRecords.map((row) => row.id).sort()).toEqual(
      data.creditCardRecords
        .filter((row) => row.creditCardId === card)
        .map((row) => row.id)
        .sort(),
    );
    expect(ledger.creditCardPayments.map((row) => row.id).sort()).toEqual(
      data.creditCardPayments
        .filter((row) => row.creditCardId === card)
        .map((row) => row.id)
        .sort(),
    );
    expect(ledger.creditCardStatements.map((row) => row.id).sort()).toEqual(
      data.creditCardStatements
        .filter((row) => row.creditCardId === card)
        .map((row) => row.id)
        .sort(),
    );
    expect(ledger.creditCardPaymentAllocations).toHaveLength(1);
    expect(ledger.creditCardPaymentAllocations[0]?.paymentId).toBe(payment);
  } finally {
    neonConfig.fetchFunction = previous;
  }
});

test("split once, reserve the full limit, project each closing and restore the original charge", async () => {
  const id = randomUUID(),
    wallet = randomUUID(),
    db = createDb();
  await fixture.pool.query(
    "INSERT INTO records(id,type,amount,currency,credit_card_id,category_id,payment_type,payment_status,exchange_rate_to_primary,occurred_at) VALUES($1,'expense',100,'USD',$2,$3,'credit','cleared',40,'2026-11-05')",
    [wallet, card, child],
  );
  await fixture.pool.query(
    "INSERT INTO credit_card_records(id,credit_card_id,wallet_record_id,kind,amount,currency,amount_in_limit_currency,exchange_rate_to_limit_currency,category_id,occurred_at) VALUES($1,$2,$3,'purchase',100,'USD',100,1,$4,'2026-11-05')",
    [id, card, wallet, child],
  );
  const before = await getCreditCardSummary(db, card, now);
  await schedulePurchase(db, card, id, { total: 100, count: 3, deferred: false });
  const byWallet = await getCardSchedule(db, card, { walletId: wallet }, now);
  expect(byWallet?.parts).toHaveLength(3);
  expect(byWallet?.lockedReason).toBeNull();
  const period = { from: "2026-11-01", to: "2026-11-30", timeZone: "America/Montevideo" };
  const december = {
    from: "2026-12-01",
    to: "2026-12-31",
    timeZone: "America/Montevideo",
    installmentsOnly: "true" as const,
  };
  expect((await listRecords(db, december)).items).toHaveLength(0);
  const drill = await listRecords(db, { ...december, spendingBasis: "statement", limit: 1 });
  expect(drill.hasMore).toBe(false);
  expect(drill.items[0]).toMatchObject({
    id: wallet,
    amount: 100,
    billedInstallments: [{ number: 2, amount: 33.33, close: "2026-12-31T23:59:59.999Z" }],
  });
  expect(
    (await listRecords(db, { ...december, from: period.from, spendingBasis: "statement" })).items[0]
      ?.billedInstallments,
  ).toHaveLength(2);
  expect((await getAnalyticsSummary(db, period)).expenses).toBeCloseTo(33.33 * 40);
  expect((await getAnalyticsSummary(db, { ...period, spendingBasis: "purchase" })).expenses).toBe(
    4000,
  );
  const after = await getCreditCardSummary(db, card, now);
  expect(after?.usedLimit).toBe(before?.usedLimit);
  expect(
    (
      await fixture.pool.query(
        "SELECT amount::text FROM spending_records WHERE id=$1 ORDER BY occurred_at",
        [wallet],
      )
    ).rows,
  ).toEqual([{ amount: "33.33" }, { amount: "33.33" }, { amount: "33.34" }]);
  const ledger = await getCardLedger(db, card);
  expect(ledger.creditCardRecords.filter((m) => m.installment?.root === id)).toHaveLength(3);
  await schedulePurchase(db, card, id, { total: 100, count: 2, deferred: true });
  expect(
    (
      await fixture.pool.query(
        "SELECT min(occurred_at) AS first FROM spending_records WHERE id=$1",
        [wallet],
      )
    ).rows[0].first,
  ).toEqual(new Date("2026-12-31T23:59:59.999Z"));
  await schedulePurchase(db, card, id, { total: 100, count: 1, deferred: false });
  expect(await getCreditCardSummary(db, card, now)).toEqual(before);
  await expect(
    schedulePurchase(db, card, purchase, { total: 100, count: 3, deferred: false }),
  ).rejects.toThrow();
  await schedulePurchase(db, card, id, { total: 100, count: 3, deferred: true });
  try {
    vi.setSystemTime(new Date("2027-01-02T12:00:00Z"));
    await ensureCreditCardStatements(db);
    const closed = (await getCardLedger(db, card)).creditCardRecords.filter(
      (m) => m.installment?.root === id && m.statementId,
    );
    expect(closed).toHaveLength(1);
    const statementId = closed[0]!.statementId!;
    await payCreditCardStatement(db, card, statementId, {
      amount: 10,
      amountInLimitCurrency: 10,
      currency: "USD",
      occurredAt: new Date().toISOString(),
    });
    expect(
      (await getCardLedger(db, card)).creditCardPaymentAllocations.find(
        (a) => a.creditCardRecordId === id,
      )?.amountInLimitCurrency,
    ).toBe(10);
    await expect(
      schedulePurchase(db, card, id, { total: 100, count: 1, deferred: false }),
    ).rejects.toThrow();
    const backup = await getWalletBackup(db);
    const second = backup.creditCardRecords.find(
      (m) =>
        m.installment?.root === id &&
        m.installment.deferred &&
        m.installment.count === 3 &&
        m.installment.number === 2,
    )!;
    for (const mutation of [
      { total: 900 },
      { limitTotal: 1 },
      { due: "2040-01-01T00:00:00.000Z" },
      { linked: false },
      { deferred: false },
      { number: 3 },
    ]) {
      await expect(
        restoreWalletBackup(db, {
          ...backup,
          creditCardRecords: backup.creditCardRecords.map((p) =>
            p.id === second.id ? { ...p, installment: { ...p.installment, ...mutation } } : p,
          ),
        }),
      ).rejects.toThrow(/installment schedule/);
    }
    const restored = await restoreWalletBackup(db, backup);
    expect(restored.creditCardRecords.filter((m) => m.installment?.root === id)).toHaveLength(3);
    await expect(
      restoreWalletBackup(db, {
        ...backup,
        creditCardRecords: backup.creditCardRecords.filter((m) => m.id !== id),
      }),
    ).rejects.toThrow(/installment schedule/);
    const progress = async () => (await listRecords(db)).items.find((item) => item.id === wallet);
    expect(await progress()).toMatchObject({ installmentCount: 3, installmentsPaid: 0 });
    await payCreditCardStatement(db, card, statementId, {
      amount: 23.33,
      amountInLimitCurrency: 23.33,
      currency: "USD",
      occurredAt: new Date().toISOString(),
    });
    expect(await progress()).toMatchObject({ installmentCount: 3, installmentsPaid: 1 });
  } finally {
    vi.setSystemTime(now);
  }
});
test("closing dates use issuer wall time and cannot drift after issuer changes", async () => {
  const db = createDb(),
    newId = randomUUID(),
    id = randomUUID(),
    open = randomUUID();
  await fixture.pool.query(
    "INSERT INTO credit_cards(id,name,issuer,last_four,credit_limit,limit_currency,closing_day,due_day,billing_time_zone,color,icon) VALUES ($1,'Local','Test','1234',500,'UYU',15,5,'America/Montevideo','blue','card')",
    [newId],
  );
  await fixture.pool.query(
    "INSERT INTO credit_card_records(id,credit_card_id,category_id,kind,amount,currency,amount_in_limit_currency,exchange_rate_to_limit_currency,occurred_at) VALUES($1,$2,$3,'purchase',120,'UYU',120,1,'2032-04-16T01:30:00Z'),($4,$2,$3,'purchase',10,'UYU',10,1,'2032-04-16T03:05:00Z')",
    [id, newId, child, open],
  );
  await schedulePurchase(db, newId, id, { count: 3, total: 120, deferred: false });
  await updateCreditCard(db, newId, { closingDay: 10, dueDay: 7, billingTimeZone: "UTC" });
  const later = new Date("2033-01-01T12:00:00Z");
  for (let i = 0; i < 2; i++) {
    const queries = cardStatementSyncQueries(db, newId, later);
    await db.batch([queries[0]!, ...queries.slice(1)]);
  }
  const ledger = await getCardLedger(db, newId);
  const rows = ledger.creditCardRecords.filter((m) => m.installment);
  expect(rows).toHaveLength(3);
  expect(rows.find((m) => m.id === id)?.installment).toMatchObject({
    close: "2032-04-16T02:59:59.999Z",
    due: "2032-05-06T02:59:59.999Z",
  });
  for (const part of rows)
    expect(ledger.creditCardStatements.find((s) => s.id === part.statementId)).toMatchObject({
      billingTimeZone: "America/Montevideo",
      cycleEnd: part.installment!.close,
      dueAt: part.installment!.due,
    });
  const plain = ledger.creditCardRecords.find((m) => m.id === open)!;
  expect(ledger.creditCardStatements.find((s) => s.id === plain.statementId)?.cycleEnd).toBe(
    "2032-05-16T02:59:59.999Z",
  );
  expect(ledger.creditCardStatements).toHaveLength(3);
});
test("upcoming totals, unassigned credit and oldest unpaid statement agree after a partial and a future payment", async () => {
  const db = createDb(),
    cardId = randomUUID(),
    purchaseId = randomUUID();
  await fixture.pool.query(
    "INSERT INTO credit_cards(id,name,issuer,last_four,credit_limit,limit_currency,closing_day,due_day,color,icon) VALUES ($1,'Upcoming','Test','9876',50,'UYU',17,5,'blue','card')",
    [cardId],
  );
  await fixture.pool.query(
    "INSERT INTO credit_card_records(id,credit_card_id,category_id,kind,amount,currency,amount_in_limit_currency,exchange_rate_to_limit_currency,occurred_at) VALUES($1,$2,$3,'purchase',120,'UYU',120,1,'2024-04-16')",
    [purchaseId, cardId, child],
  );
  await schedulePurchase(db, cardId, purchaseId, { count: 3, total: 120, deferred: false });
  const item = (await getCardLedger(db, cardId)).creditCardRecords.find(
    (m) => m.id === purchaseId,
  )!;
  const april = new Date("2024-04-21T12:00:00Z");
  const totals = async (asOf = april) =>
    getAnalyticsSummary(
      db,
      { from: "2024-04-01", to: "2024-04-30", timeZone: "America/Montevideo" },
      asOf,
    );
  expect((await totals()).nextInstallments).toEqual([{ currency: "UYU", amount: 40 }]);
  await fixture.pool.query(
    "INSERT INTO credit_card_payments(credit_card_id,amount,currency,amount_in_limit_currency,occurred_at) VALUES($1,20,'UYU',20,'2024-04-19')",
    [cardId],
  );
  expect((await totals()).nextInstallments).toEqual([{ currency: "UYU", amount: 40 }]);
  expect(await getCreditCardSummary(db, cardId, april)).toMatchObject({
    overLimit: true,
    unassignedCredit: 20,
    status: "ok",
  });
  await payCreditCardStatement(db, cardId, item.statementId!, {
    amount: 15,
    amountInLimitCurrency: 15,
    currency: "UYU",
    occurredAt: "2024-04-20T12:00:00Z",
  });
  expect(await totals()).toMatchObject({
    installmentMonth: "2024-05",
    nextInstallments: [{ amount: 25 }],
    scheduledInstallments: [{ amount: 40 }],
  });
  expect(await getCreditCardSummary(db, cardId, april)).toMatchObject({
    overLimit: true,
    status: "partial",
  });
  await payCreditCardStatement(db, cardId, item.statementId!, {
    amount: 25,
    amountInLimitCurrency: 25,
    currency: "UYU",
    occurredAt: "2024-04-24T12:00:00Z",
  });
  expect((await totals()).nextInstallments).toEqual([{ currency: "UYU", amount: 25 }]);
  expect((await totals(new Date("2024-04-25"))).nextInstallments).toEqual([]);
  const plan = await getCardSchedule(db, cardId, { movementId: purchaseId }, april);
  expect(plan?.lockedReason).toBe("payment");
  expect(plan?.parts.map((p) => p.remaining)).toEqual([25, 40, 40]);
  expect(await getCardSchedule(db, card, { movementId: purchaseId })).toBeNull();
  const atCutoff = await getCardActivity(db, cardId, 0, april);
  expect(atCutoff.statements[0]).toMatchObject({
    totalAmountInLimitCurrency: 40,
    paidAmountInLimitCurrency: 15,
    dueAmountInLimitCurrency: 25,
    upcomingPayments: 25,
    statement: { status: "partial" },
  });
  expect(atCutoff.statements[0]?.statement.paidAt).toBeUndefined();
  expect(atCutoff.forecast).toEqual([
    { month: "2024-05", currency: "UYU", amount: 25 },
    { month: "2024-06", currency: "UYU", amount: 40 },
    { month: "2024-07", currency: "UYU", amount: 40 },
  ]);
  await fixture.pool.query(
    "INSERT INTO credit_card_records(credit_card_id,category_id,kind,amount,currency,amount_in_limit_currency,exchange_rate_to_limit_currency,occurred_at) SELECT $1,$2,'purchase',10,'UYU',10,1,'2024-04-20' FROM generate_series(1,47)",
    [cardId, child],
  );
  const first = await getCardActivity(db, cardId, 0, april);
  const lastPage = await getCardActivity(db, cardId, first.next!, april);
  expect(first.movements).toHaveLength(40);
  expect(lastPage.movements).toHaveLength(8);
  expect(lastPage.next).toBeNull();
  expect(lastPage.statements).toEqual(first.statements);
  expect(first.statements).toEqual(atCutoff.statements);
  expect(lastPage.forecast).toEqual(atCutoff.forecast);
  const history = await getCardActivity(db, cardId, first.next!, april, "history");
  expect(history).toEqual({ ...lastPage, statements: [], forecast: [] });
  expect(history.movements.find((m) => m.id === purchaseId)).toMatchObject({
    locked: true,
    settledParts: 0,
  });
  const grouped = await getCreditCardSummaries(db, new Date("2024-08-19"));
  expect(grouped.find((row) => row.card.id === cardId)).toMatchObject({
    status: "overdue",
    dueDate: "2024-06-05",
    upcomingPlans: [
      {
        id: purchaseId,
        paid: 1,
        number: 2,
        nextAmount: 40,
        total: 120,
        remaining: 80,
        due: "2024-06-05",
      },
    ],
    overLimit: true,
    unassignedCredit: 20,
  });
  expect(await getCreditCardSummary(db, cardId, new Date("2024-05-21"))).toMatchObject({
    status: "ok",
    dueDate: "2024-06-05",
  });
});

test("an issuer month-end stays in that month in every report and matching drill-down across viewer zones", async () => {
  const db = createDb(),
    cardId = randomUUID(),
    id = randomUUID(),
    wallet = randomUUID();
  await fixture.pool.query(
    "INSERT INTO credit_cards(id,name,issuer,last_four,credit_limit,limit_currency,closing_day,due_day,billing_time_zone,color,icon) VALUES ($1,'Month end','Demo','6638',200,'UYU',31,5,'America/Montevideo','blue','card')",
    [cardId],
  );
  await fixture.pool.query(
    "INSERT INTO records(id,type,amount,currency,credit_card_id,category_id,payment_type,payment_status,exchange_rate_to_primary,occurred_at) VALUES($1,'expense',100,'UYU',$2,$3,'credit','cleared',1,'2032-03-01T01:30:00Z')",
    [wallet, cardId, child],
  );
  await fixture.pool.query(
    "INSERT INTO credit_card_records(id,credit_card_id,wallet_record_id,category_id,kind,amount,currency,amount_in_limit_currency,exchange_rate_to_limit_currency,occurred_at) VALUES($1,$2,$3,$4,'purchase',100,'UYU',100,1,'2032-03-01T01:30:00Z')",
    [id, cardId, wallet, child],
  );
  await schedulePurchase(db, cardId, id, { total: 100, count: 2, deferred: false });
  await updateCreditCard(db, cardId, { billingTimeZone: "UTC" });
  const asOf = new Date("2032-04-10T18:00:00Z");
  const batch = cardStatementSyncQueries(db, cardId, asOf);
  await db.batch([batch[0]!, ...batch.slice(1)]);
  const ledger = await getCardLedger(db, cardId);
  expect(ledger.creditCardStatements).toHaveLength(2);
  expect(ledger.creditCardStatements.every((s) => s.billingTimeZone === "America/Montevideo")).toBe(
    true,
  );
  for (const timeZone of ["UTC", "Europe/Paris", "America/Montevideo"]) {
    const query = {
      timeZone,
      from: "2032-02-01",
      to: "2032-02-29",
      spendingBasis: "statement" as const,
    };
    expect((await getAnalyticsSummary(db, query, asOf)).expenses).toBe(50);
    const detail = await listRecords(db, query);
    expect(detail.items).toHaveLength(1);
    expect(detail.items[0]).toMatchObject({
      id: wallet,
      billedInstallments: [{ number: 1, amount: 50 }],
    });
    const agenda = await getCardStatementAgenda(db, { timeZone }, asOf);
    expect(agenda.find((item) => item.card.id === cardId)?.statement).toMatchObject({
      billingTimeZone: "America/Montevideo",
      cycleEnd: "2032-03-01T02:59:59.999Z",
    });
  }
  const purchase = { from: "2032-02-01", to: "2032-02-29", spendingBasis: "purchase" as const };
  expect((await getAnalyticsSummary(db, { ...purchase, timeZone: "UTC" }, asOf)).expenses).toBe(0);
  expect(
    (await getAnalyticsSummary(db, { ...purchase, timeZone: "America/Montevideo" }, asOf)).expenses,
  ).toBe(100);
});
