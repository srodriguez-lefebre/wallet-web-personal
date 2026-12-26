import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";

import { runMailAutomation } from "../../scripts/sandbox/mail.js";
import { createPostgresTestDatabase } from "../../scripts/sandbox/postgres-test.js";
import { calculateAccountBalances } from "../../shared/balances.js";
import { calculateCreditCardSummary } from "../../shared/cards.js";
import { calculateSummary } from "../../shared/analytics.js";
import { walletDataHealth } from "../../shared/data-quality.js";
import { mailIngestionSchema, type MailIngestionInput } from "../../shared/schemas.js";
import { createDb } from "../db/client.js";
import { createGoal, createGoalReservation, getWalletDataset } from "../db/index.js";
import { resolveFrozenRate } from "./exchange-rates.js";
import * as classification from "./openai-category.js";
import { processMailIngestion } from "./process-mail-ingestion.js";
let fixture: Awaited<ReturnType<typeof createPostgresTestDatabase>>;
const accountId = randomUUID(),
  cardId = randomUUID(),
  knownCategoryId = randomUUID();
beforeAll(async () => {
  fixture = await createPostgresTestDatabase();
}, 60000);
afterAll(async () => {
  await fixture?.close();
});
beforeEach(async () => {
  vi.restoreAllMocks();
  await fixture.pool.query(
    "TRUNCATE ingestion_events,records,accounts,credit_cards,goals,settings,exchange_rates,merchants CASCADE",
  );
  await fixture.pool.query(
    "INSERT INTO accounts(id,name,type,currency,initial_balance,color,icon) VALUES($1,'Test','bank','UYU',500,'blue','bank')",
    [accountId],
  );
  await fixture.pool.query(
    "INSERT INTO credit_cards(id,name,issuer,last_four,credit_limit,limit_currency,closing_day,due_day,color,icon,is_active) VALUES($1,'Test','Test','1234',1000,'UYU',20,5,'blue','bank',true)",
    [cardId],
  );
  await fixture.pool.query("INSERT INTO settings(primary_currency) VALUES('UYU')");
  await fixture.pool.query(
    "INSERT INTO categories(id,name,color,icon) VALUES($1,'Restaurant, fast-food','blue','bank') ON CONFLICT(id) DO NOTHING",
    [knownCategoryId],
  );
  const merchantId = randomUUID();
  await fixture.pool.query(
    "INSERT INTO merchants(id,name,category_id) VALUES($1,'Test known merchant',$2)",
    [merchantId, knownCategoryId],
  );
  await fixture.pool.query(
    "INSERT INTO merchant_aliases(merchant_id,alias,normalized_alias) VALUES($1,'Test known merchant','TEST KNOWN MERCHANT')",
    [merchantId],
  );
  vi.spyOn(classification, "inferCategoryWithOpenAi").mockResolvedValue({
    decision: "assign",
    categoryId: knownCategoryId,
  });
});
function input(): MailIngestionInput {
  const messageId = randomUUID();
  return {
    idempotencyKey: `gmail:test:${messageId}`,
    integration: { name: "gmail_apps_script", version: "test" },
    email: {
      provider: "gmail",
      messageId,
      threadId: randomUUID(),
      subject: "Test",
      from: "test@example.com",
      date: "2026-02-01T12:00:00Z",
    },
    transaction: {
      source: "itau_credit_card",
      sourceLabel: "Test",
      occurredAt: "2026-02-01T12:00:00Z",
      amount: 50,
      currency: "UYU",
      merchantRaw: "Test known merchant",
      cardAlias: "Test",
      cardBrand: "VISA",
      cardNumber: "1234",
      paymentType: "credit_card",
    },
    destination: { accountId, creditCardId: cardId },
  };
}

async function configureNotice(profile: string, id = cardId) {
  await fixture.pool.query(
    "INSERT INTO card_mail_settings(credit_card_id,source,alias,account_id,rate_profile) VALUES($1,'itau_credit_card','Internacional',$2,$3)",
    [id, accountId, profile],
  );
}

function itauXml(date: string) {
  return `<cotizaciones><fecha>${date}</fecha>
    <cotizacion><moneda>US.D</moneda><compra>39,30</compra><venta>41,90</venta></cotizacion>
    <cotizacion><moneda>LINK</moneda><compra>39,60</compra><venta>41,60</venta></cotizacion>
    </cotizaciones>`;
}

test("a card's mail settings resolve an alias-only notice to the card and account", async () => {
  await configureNotice("reference");
  const event = input();
  event.destination = {};
  event.transaction.cardNumber = "";
  event.transaction.cardAlias = "  INTERNACIONAL  ";

  expect((await processMailIngestion(createDb(), event)).status).toBe("created");
  const { records, creditCardRecords } = await getWalletDataset(createDb());
  expect(records[0]).toMatchObject({ creditCardId: cardId, accountId, accountAmount: 50 });
  expect(creditCardRecords[0]).toMatchObject({ creditCardId: cardId, accountId });
});

test("two matching card settings send the notice to review without charging either card", async () => {
  const second = randomUUID();
  await fixture.pool.query(
    "INSERT INTO credit_cards(id,name,issuer,last_four,credit_limit,limit_currency,closing_day,due_day,color,icon) VALUES($1,'Second','Itaú','1234',1000,'UYU',3,12,'blue','bank')",
    [second],
  );
  await configureNotice("reference");
  await configureNotice("reference", second);
  const event = input();
  event.destination = {};

  expect((await processMailIngestion(createDb(), event)).status).toBe("needs_review");
  const { records, creditCardRecords } = await getWalletDataset(createDb());
  expect(records[0]?.creditCardId).toBeUndefined();
  expect(creditCardRecords).toHaveLength(0);
});

test("a notice from another source cannot fall through to a configured card with the same termination", async () => {
  await configureNotice("reference");
  const event = input();
  event.destination = {};
  event.transaction.source = "another_bank_credit_card";

  expect((await processMailIngestion(createDb(), event)).status).toBe("needs_review");
  expect((await getWalletDataset(createDb())).creditCardRecords).toHaveLength(0);
});

test.each([false, true])(
  "Itaú LINK sell applies to the selected card and account (legacy ID only: %s)",
  async (legacyIdOnly) => {
    await configureNotice("itau_link");
    await fixture.pool.query(
      "INSERT INTO exchange_rates(from_currency,to_currency,rate,date) VALUES('USD','UYU',40.234,'2026-01-30')",
    );
    const quote = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(itauXml("20260201083000")));
    const event = input();
    event.transaction.currency = "USD";
    if (legacyIdOnly) {
      event.destination = { creditCardId: cardId };
      event.transaction.source = "automation_wallet";
      event.transaction.cardNumber = "";
      event.transaction.cardAlias = "Old integration alias";
    }
    expect((await processMailIngestion(createDb(), event)).status).toBe("created");

    expect(quote).toHaveBeenCalledTimes(1);
    expect(quote.mock.calls[0]?.[0]).toBe("https://www.itau.com.uy/inst/aci/cotiz.xml");
    const { records, creditCardRecords } = await getWalletDataset(createDb());
    expect(records[0]).toMatchObject({
      accountId,
      creditCardId: cardId,
      accountAmount: 2080,
      exchangeRateToPrimary: 41.6,
    });
    expect(creditCardRecords[0]).toMatchObject({
      amountInLimitCurrency: 2080,
      exchangeRateToLimitCurrency: 41.6,
    });
    expect(records[0]?.note).toContain("itau_link sell");
    expect(records[0]?.note).toContain("2026-02-01");
  },
);

test.each(["20260125083000", "20260201100000"])(
  "an out-of-window Itaú quote (%s) leaves a configured card in review without using a stored market rate",
  async (date) => {
    await configureNotice("itau_link");
    await fixture.pool.query(
      "INSERT INTO exchange_rates(from_currency,to_currency,rate,date) VALUES('USD','UYU',40,'2026-01-30')",
    );
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(itauXml(date)));
    const event = input();
    event.transaction.currency = "USD";
    expect((await processMailIngestion(createDb(), event)).status).toBe("needs_review");
    const { records } = await getWalletDataset(createDb());
    expect(records[0]).toMatchObject({ currency: "USD", exchangeRateToPrimary: 0 });
    expect(records[0]?.accountAmount).toBeUndefined();
  },
);

test.each([true, false])(
  "Itau credit notes retain the original merchant after normalization (bank linked: %s)",
  async (bankLinked) => {
    const merchantId = randomUUID();
    await fixture.pool.query(
      "INSERT INTO merchants(id,name,category_id) VALUES($1,'Canonical merchant',$2)",
      [merchantId, knownCategoryId],
    );
    await fixture.pool.query(
      "INSERT INTO merchant_aliases(merchant_id,alias,normalized_alias) VALUES($1,'MERPAGO*MGOML MONTE','MERPAGO MGOML MONTE')",
      [merchantId],
    );
    const event = input();
    event.transaction.merchantRaw = "MERPAGO*MGOML MONTE";
    event.transaction.sourceLabel = "Auto Itaú";
    if (!bankLinked) event.destination = { creditCardId: cardId };
    expect((await processMailIngestion(createDb(), event)).status).toBe("created");
    expect((await processMailIngestion(createDb(), event)).status).toBe("already_processed");
    const dataset = await getWalletDataset(createDb());
    expect(dataset.creditCardRecords).toHaveLength(1);
    expect(dataset.creditCardRecords[0]!).toMatchObject({
      counterpartyName: "Canonical merchant",
      amount: 50,
      categoryId: knownCategoryId,
    });
    expect(dataset.creditCardRecords[0]!.note).toContain("Merchant: MERPAGO*MGOML MONTE");
    expect(dataset.creditCardRecords[0]!.note).toContain("Auto Itaú");
    expect(dataset.records).toHaveLength(bankLinked ? 1 : 0);
    if (bankLinked) expect(dataset.records[0]!.note).toContain("Merchant: MERPAGO*MGOML MONTE");
  },
);
test.each(["automation_wallet", "itau_debit_card", "itau_transfer"])(
  "merchant note addition does not alter %s notices",
  async (source) => {
    const event = input();
    event.transaction.source = source;
    if (source !== "automation_wallet") {
      event.transaction.paymentType = source === "itau_transfer" ? "transfer" : "debit";
      event.destination = { accountId };
    }
    expect((await processMailIngestion(createDb(), event)).status).toBe("created");
    const dataset = await getWalletDataset(createDb());
    expect(dataset.records).toHaveLength(1);
    expect(dataset.creditCardRecords).toHaveLength(source === "automation_wallet" ? 1 : 0);
    for (const record of [...dataset.records, ...dataset.creditCardRecords])
      expect(record.note).not.toContain("Merchant:");
  },
);
test("unknown cards stay under review without changing a valid account balance", async () => {
  const event = input();
  event.destination.creditCardId = randomUUID();
  const result = await processMailIngestion(createDb(), event);
  expect(result.status).toBe("needs_review");
  const dataset = await getWalletDataset(createDb());
  expect(dataset.records[0]!.accountId).toBeUndefined();
  expect(dataset.creditCardRecords).toHaveLength(0);
});
test("missing primary FX remains reviewable while known bank and card currency amounts count", async () => {
  await fixture.pool.query("UPDATE settings SET primary_currency='EUR'");
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Offline"));
  const result = await processMailIngestion(createDb(), input());
  expect(result.status).toBe("needs_review");
  const dataset = await getWalletDataset(createDb());
  expect(dataset.records[0]!).toMatchObject({
    paymentStatus: "needs_review",
    accountId,
    accountAmount: 50,
    creditCardId: cardId,
    exchangeRateToPrimary: 0,
  });
  expect(dataset.creditCardRecords).toHaveLength(1);
  expect(calculateAccountBalances(dataset, new Date())[0]!.totalBalance).toBe(450);
  expect(
    calculateCreditCardSummary(
      dataset,
      dataset.creditCards.find((row) => row.id === cardId)!,
      new Date(),
    ).usedLimit,
  ).toBe(50);
  expect(calculateSummary(dataset, "2026-02", new Date()).expenses).toBe(0);
  expect(walletDataHealth(dataset).conversions).toBe(1);
});
test("zero-amount notifications are ignored without financial writes", async () => {
  const event = input();
  event.transaction.amount = 0;
  expect((await processMailIngestion(createDb(), event)).status).toBe("ignored");
  expect((await getWalletDataset(createDb())).records).toHaveLength(0);
});
test("stored historical quotes take precedence without calling an external service", async () => {
  await fixture.pool.query(
    "INSERT INTO exchange_rates(from_currency,to_currency,rate,date) VALUES('USD','UYU',42,'2026-01-01')",
  );
  const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Offline"));
  expect((await resolveFrozenRate(createDb(), "USD", "UYU", new Date("2026-02-01")))?.rate).toBe(
    42,
  );
  expect(fetch).not.toHaveBeenCalled();
});
test("mail records capture automatic goals and consume reserves only once after retry", async () => {
  const goal = await createGoal(createDb(), {
    name: "Test",
    targetAmount: 100,
    currency: "UYU",
    color: "blue",
    icon: "bank",
    isVisible: true,
    status: "active",
    autoCaptureEnabled: true,
    autoCaptureStart: "2026-02-01",
    autoCaptureEnd: "2026-02-28",
    autoReservationAccountId: accountId,
  });
  await createGoalReservation(createDb(), {
    goalId: goal.id,
    accountId,
    amount: 100,
    currency: "UYU",
    createdAt: "2026-02-01T10:00:00Z",
  });
  const event = input();
  await processMailIngestion(createDb(), event);
  await processMailIngestion(createDb(), event);
  const dataset = await getWalletDataset(createDb());
  expect(dataset.records).toHaveLength(1);
  expect(dataset.records[0]!.goalIds).toEqual([goal.id]);
  expect(dataset.goalReservations[0]!.amount).toBe(50);
});
test("a retry reclaims an abandoned lease and fences the expired original worker", async () => {
  let release: (value: null) => void = () => {},
    entered: () => void = () => {};
  const reached = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const stalled = new Promise<null>((resolve) => {
    release = resolve;
  });
  vi.mocked(classification.inferCategoryWithOpenAi).mockImplementationOnce(() => {
    entered();
    return stalled;
  });
  const event = input();
  event.transaction.merchantRaw = "Synthetic leased merchant";
  const original = processMailIngestion(createDb(), event);
  // Attach a rejection observer before releasing the expired worker.
  const outcome = original.then(
    () => "unexpected success",
    () => "expired",
  );
  await reached;
  await fixture.pool.query(
    "UPDATE ingestion_events SET updated_at=now()-interval '10 minutes' WHERE idempotency_key=$1",
    [event.idempotencyKey],
  );
  expect((await processMailIngestion(createDb(), event)).status).toBe("needs_review");
  release(null);
  expect(await outcome).toBe("expired");
  const dataset = await getWalletDataset(createDb());
  expect(dataset.records).toHaveLength(1);
  expect(dataset.creditCardRecords).toHaveLength(1);
  expect((await fixture.pool.query("SELECT status FROM ingestion_events")).rows).toEqual([
    { status: "completed" },
  ]);
});
function bankInput(
  paymentType: "debit" | "transfer",
  destinationAccountId?: string,
): MailIngestionInput {
  const event = input();
  return mailIngestionSchema.parse({
    ...event,
    transaction: {
      ...event.transaction,
      source: `itau_${paymentType}`,
      paymentType,
      cardNumber: "1234",
      accountNumber: "****7777",
      destinationAccountNumber: paymentType === "transfer" ? "123456789012" : undefined,
      destinationBank: paymentType === "transfer" ? "Test bank" : undefined,
    },
    destination: { accountId, destinationAccountId },
  });
}
test("debit notices debit the mapped bank account without matching a credit card with the same last four", async () => {
  const event = bankInput("debit");
  expect((await processMailIngestion(createDb(), event)).status).toBe("created");
  expect((await processMailIngestion(createDb(), event)).status).toBe("already_processed");
  const dataset = await getWalletDataset(createDb());
  expect(dataset.records).toHaveLength(1);
  expect(dataset.records[0]!).toMatchObject({
    type: "expense",
    accountId,
    accountAmount: 50,
    paymentType: "debit",
    paymentStatus: "cleared",
  });
  expect(dataset.records[0]!.creditCardId).toBeUndefined();
  expect(dataset.creditCardRecords).toHaveLength(0);
  expect(calculateAccountBalances(dataset, new Date())[0]!.totalBalance).toBe(450);
});
test("a debit notice without an account mapping stays reviewable without guessing a bank account", async () => {
  const event = bankInput("debit");
  event.destination = {};
  expect((await processMailIngestion(createDb(), event)).status).toBe("needs_review");
  const dataset = await getWalletDataset(createDb());
  expect(dataset.records[0]!).toMatchObject({
    paymentType: "debit",
    paymentStatus: "needs_review",
  });
  expect(dataset.records[0]!.accountId).toBeUndefined();
  expect(calculateAccountBalances(dataset, new Date())[0]!.totalBalance).toBe(500);
  expect(dataset.creditCardRecords).toHaveLength(0);
});
test("inactive bank mappings are not used for debit notices", async () => {
  await fixture.pool.query("UPDATE accounts SET is_active=false WHERE id=$1", [accountId]);
  expect((await processMailIngestion(createDb(), bankInput("debit"))).status).toBe("needs_review");
  expect((await getWalletDataset(createDb())).records[0]!.accountId).toBeUndefined();
});
test("a bank account deactivated during ingestion cannot receive a cleared debit", async () => {
  let reached: () => void = () => {},
    release: (value: null) => void = () => {};
  const entered = new Promise<void>((resolve) => {
    reached = resolve;
  });
  const stalled = new Promise<null>((resolve) => {
    release = resolve;
  });
  vi.mocked(classification.inferCategoryWithOpenAi).mockImplementationOnce(() => {
    reached();
    return stalled;
  });
  const event = bankInput("debit");
  event.transaction.merchantRaw = "Synthetic in-flight merchant";
  const attempt = processMailIngestion(createDb(), event);
  const outcome = attempt.then(
    () => "created",
    () => "rejected",
  );
  await entered;
  await fixture.pool.query("UPDATE accounts SET is_active=false WHERE id=$1", [accountId]);
  release(null);
  expect(await outcome).toBe("rejected");
  expect((await getWalletDataset(createDb())).records).toHaveLength(0);
  expect((await fixture.pool.query("SELECT id FROM ingestion_events")).rows).toHaveLength(0);
});
test("a positively mapped owned transfer moves both balances once without creating expenses or card activity", async () => {
  const destinationAccountId = randomUUID();
  await fixture.pool.query(
    "INSERT INTO accounts(id,name,type,currency,initial_balance,color,icon) VALUES($1,'Savings','bank','UYU',100,'blue','bank')",
    [destinationAccountId],
  );
  const event = bankInput("transfer", destinationAccountId);
  expect((await processMailIngestion(createDb(), event)).status).toBe("created");
  expect((await processMailIngestion(createDb(), event)).status).toBe("already_processed");
  const dataset = await getWalletDataset(createDb());
  expect(dataset.records).toHaveLength(1);
  expect(dataset.records[0]!).toMatchObject({
    type: "transfer",
    accountId,
    accountAmount: 50,
    destinationAccountId,
    destinationAmount: 50,
    paymentType: "transfer",
    paymentStatus: "cleared",
  });
  const balances = new Map(
    calculateAccountBalances(dataset, new Date()).map((row) => [row.account.id, row.totalBalance]),
  );
  expect(balances.get(accountId)).toBe(450);
  expect(balances.get(destinationAccountId)).toBe(150);
  expect(calculateSummary(dataset, "2026-02", new Date()).expenses).toBe(0);
  expect(dataset.creditCardRecords).toHaveLength(0);
});
test("owned transfers freeze source and destination amounts in their currencies", async () => {
  const destinationAccountId = randomUUID();
  await fixture.pool.query(
    "INSERT INTO accounts(id,name,type,currency,initial_balance,color,icon) VALUES($1,'Dollar savings','bank','USD',0,'blue','bank')",
    [destinationAccountId],
  );
  await fixture.pool.query(
    "INSERT INTO exchange_rates(from_currency,to_currency,rate,date) VALUES('UYU','USD',0.025,'2026-01-01')",
  );
  const event = bankInput("transfer", destinationAccountId);
  expect((await processMailIngestion(createDb(), event)).status).toBe("created");
  expect((await getWalletDataset(createDb())).records[0]!).toMatchObject({
    accountAmount: 50,
    destinationAmount: 1.25,
  });
});
test("missing destination FX preserves an owned transfer without inventing dollars or counting it as an expense", async () => {
  const destinationAccountId = randomUUID();
  await fixture.pool.query(
    "INSERT INTO accounts(id,name,type,currency,initial_balance,color,icon) VALUES($1,'Dollar savings','bank','USD',10,'blue','bank')",
    [destinationAccountId],
  );
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Offline"));
  expect(
    (await processMailIngestion(createDb(), bankInput("transfer", destinationAccountId))).status,
  ).toBe("needs_review");
  const dataset = await getWalletDataset(createDb());
  expect(dataset.records[0]!).toMatchObject({
    type: "transfer",
    accountId,
    accountAmount: 50,
    destinationAccountId,
    paymentStatus: "needs_review",
  });
  expect(dataset.records[0]!.destinationAmount).toBeUndefined();
  expect(
    calculateAccountBalances(dataset, new Date()).find(
      (row) => row.account.id === destinationAccountId,
    )?.totalBalance,
  ).toBe(10);
  expect(calculateSummary(dataset, "2026-02", new Date()).expenses).toBe(0);
});
test("same-amount bank and unmatched credit notices remain distinct across sources", async () => {
  const credit = input();
  credit.destination = { accountId };
  credit.transaction.cardNumber = "9999";
  expect((await processMailIngestion(createDb(), credit)).status).toBe("needs_review");
  expect((await processMailIngestion(createDb(), bankInput("debit"))).status).toBe("created");
  expect((await getWalletDataset(createDb())).records).toHaveLength(2);
});
test("external transfer destinations clear when the origin is mapped and retain the destination in the note", async () => {
  const result = await processMailIngestion(createDb(), bankInput("transfer"));
  expect(result.status).toBe("created");
  expect(result.warnings?.join(" ") ?? "").not.toMatch(/ownership/i);
  const dataset = await getWalletDataset(createDb());
  expect(dataset.records[0]!).toMatchObject({
    type: "expense",
    accountId,
    accountAmount: 50,
    paymentType: "transfer",
    paymentStatus: "cleared",
  });
  expect(dataset.records[0]!.note).toContain("Destination: Test bank · 123456789012");
  expect(dataset.records[0]!.destinationAccountId).toBeUndefined();
  expect(calculateAccountBalances(dataset, new Date())[0]!.totalBalance).toBe(450);
  const metadata = (await fixture.pool.query("SELECT sanitized_payload FROM ingestion_events"))
    .rows[0].sanitized_payload;
  expect(JSON.stringify(metadata)).not.toContain("123456789012");
  expect(metadata.transaction.destinationAccountNumber).toBe("****9012");
});
test("external transfers do not require merchant classification to confirm a known origin", async () => {
  const event = bankInput("transfer");
  event.transaction.merchantRaw = "Unmapped transfer recipient";
  const result = await processMailIngestion(createDb(), event);
  expect(classification.inferCategoryWithOpenAi).not.toHaveBeenCalled();
  expect(result.status).toBe("created");
  expect((await getWalletDataset(createDb())).records[0]!.paymentStatus).toBe("cleared");
});
test("an unknown transfer origin stays under review regardless of the destination bank", async () => {
  const event = bankInput("transfer");
  event.destination = {};
  expect((await processMailIngestion(createDb(), event)).status).toBe("needs_review");
  const dataset = await getWalletDataset(createDb());
  expect(dataset.records[0]!).toMatchObject({
    paymentType: "transfer",
    paymentStatus: "needs_review",
  });
  expect(dataset.records[0]!.accountId).toBeUndefined();
  expect(calculateAccountBalances(dataset, new Date())[0]!.totalBalance).toBe(500);
});
test("the Itau mail flow preserves leading destination zeroes and records an outgoing transfer once", async () => {
  vi.mocked(classification.inferCategoryWithOpenAi).mockResolvedValue(null);
  const parsed = runMailAutomation(
    {
      ingestUrl: "http://wallet.local/api/ingest/mail/transactions",
      ingestToken: "test-only",
      targets: { cards: {}, bankAccounts: { "9073": { accountId } } },
      threads: [
        {
          id: "transfer-thread",
          labels: ["Wallet/Pendiente"],
          messages: [
            {
              id: "transfer-630",
              subject: "Aviso transferencia realizada",
              from: "Itaú Comunicaciones <comunicaciones@itau.com.uy>",
              date: "2026-02-01T12:00:00Z",
              body: "Transferencia realizada desde la cuenta *****9073*\nImporte: *630.00 $*\nCuenta destino: *0123929*\nBanco/Institución destino: *Banco Itau*",
            },
          ],
        },
      ],
    },
    () => ({ status: 201, body: '{"data":{"status":"created"},"error":null}' }),
  );
  const event = mailIngestionSchema.parse(parsed.deliveries[0]!.payload);
  expect((await processMailIngestion(createDb(), event)).status).toBe("created");
  expect((await processMailIngestion(createDb(), event)).status).toBe("already_processed");
  const dataset = await getWalletDataset(createDb());
  expect(dataset.records).toHaveLength(1);
  expect(dataset.records[0]!).toMatchObject({
    type: "expense",
    accountId,
    amount: 630,
    accountAmount: 630,
    currency: "UYU",
    paymentType: "transfer",
    paymentStatus: "cleared",
  });
  expect(dataset.records[0]!.note).toContain("Destination: Banco Itau · 0123929");
  expect(calculateAccountBalances(dataset, new Date())[0]!.totalBalance).toBe(-130);
});
test.each([true, false])(
  "Pago realizado records the payment, source and amount in notes without card activity (mapped: %s)",
  async (mapped) => {
    vi.mocked(classification.inferCategoryWithOpenAi).mockResolvedValue(null);
    const parsed = runMailAutomation(
      {
        ingestUrl: "http://wallet.local/api/ingest/mail/transactions",
        ingestToken: "test-only",
        targets: { cards: {}, bankAccounts: mapped ? { "9073": { accountId } } : {} },
        threads: [
          {
            id: "payment-thread",
            labels: ["Wallet/Pendiente"],
            messages: [
              {
                id: "payment-1050",
                subject: "Pago realizado",
                from: "Itaú Comunicaciones <comunicaciones@itau.com.uy>",
                date: "2026-02-01T12:00:00Z",
                body: "Tu pago fue realizado con éxito.\nCuenta origen terminada en ...9073.\nMonto: $ 1050.55.\nPago a SISTARBANC.",
              },
            ],
          },
        ],
      },
      () => ({ status: 201, body: '{"data":{"status":"created"},"error":null}' }),
    );
    expect(parsed.deliveries).toHaveLength(1);
    const event = mailIngestionSchema.parse(parsed.deliveries[0]!.payload);
    expect((await processMailIngestion(createDb(), event)).status).toBe(
      mapped ? "created" : "needs_review",
    );
    expect((await processMailIngestion(createDb(), event)).status).toBe("already_processed");
    const dataset = await getWalletDataset(createDb());
    expect(dataset.records).toHaveLength(1);
    expect(dataset.creditCardRecords).toHaveLength(0);
    expect(dataset.records[0]!).toMatchObject({
      type: "expense",
      amount: 1050.55,
      currency: "UYU",
      paymentType: "transfer",
      paymentStatus: mapped ? "cleared" : "needs_review",
    });
    expect(dataset.records[0]!.accountId).toBe(mapped ? accountId : undefined);
    expect(dataset.records[0]!.note).toContain(
      "Payment to: SISTARBANC · UYU 1050.55 · from ****9073",
    );
    expect(calculateAccountBalances(dataset, new Date())[0]!.totalBalance).toBeCloseTo(
      mapped ? -550.55 : 500,
      2,
    );
  },
);
test("a known transfer origin still requires review when its primary currency conversion is unavailable", async () => {
  await fixture.pool.query("UPDATE settings SET primary_currency='EUR'");
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Offline"));
  expect((await processMailIngestion(createDb(), bankInput("transfer"))).status).toBe(
    "needs_review",
  );
  const dataset = await getWalletDataset(createDb());
  expect(dataset.records[0]!).toMatchObject({
    accountId,
    exchangeRateToPrimary: 0,
    paymentStatus: "needs_review",
  });
  expect(calculateAccountBalances(dataset, new Date())[0]!.totalBalance).toBe(450);
});
test("an invalid configured owned destination cannot become a third-party expense", async () => {
  const event = bankInput("transfer", randomUUID());
  await expect(processMailIngestion(createDb(), event)).rejects.toThrow(/destination/i);
  expect((await getWalletDataset(createDb())).records).toHaveLength(0);
  expect((await fixture.pool.query("SELECT id FROM ingestion_events")).rows).toHaveLength(0);
});
test("bank payloads reject credit-card assignments and same-account transfers", () => {
  const event = bankInput("debit");
  expect(
    mailIngestionSchema.safeParse({ ...event, destination: { accountId, creditCardId: cardId } })
      .success,
  ).toBe(false);
  expect(
    mailIngestionSchema.safeParse({
      ...event,
      transaction: { ...event.transaction, paymentType: "transfer" },
      destination: { accountId, destinationAccountId: accountId },
    }).success,
  ).toBe(false);
});
