import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";

import { resetMailFixture } from "../../scripts/sandbox/mail-fixture.js";
import { createPostgresTestDatabase } from "../../scripts/sandbox/postgres-test";
import { categoryImportWarning, countNewReviews } from "../../shared/record-review";
import { walletBackupSchema } from "../../shared/schemas";
import { createDb } from "../db/client";
import { getWalletDataset, listRecords, patchSettings, updateRecord } from "../db/index";
import { restoreWalletBackup } from "../db/wallet-restore";
import * as classification from "./openai-category";
import { processMailIngestion, resolveCategory } from "./process-mail-ingestion";

import type { MailIngestionInput } from "../../shared/schemas";
let fixture: Awaited<ReturnType<typeof createPostgresTestDatabase>>;
const accountId = randomUUID(),
  cardId = randomUUID();
const taxiId = randomUUID(),
  publicId = randomUUID(),
  foodId = randomUUID(),
  unknownId = randomUUID(),
  tvId = randomUUID();
beforeAll(async () => {
  fixture = await createPostgresTestDatabase();
}, 60000);
afterAll(async () => {
  await fixture?.close();
});
beforeEach(async () => {
  vi.restoreAllMocks();
  await resetMailFixture(fixture, "reset");
  for (const [id, name, systemKey] of [
    [taxiId, "Taxi", "taxi"],
    [publicId, "Public transport", "public_transport"],
    [foodId, "Restaurant, fast-food", "restaurants"],
    [tvId, "TV, Streaming", "streaming"],
    [unknownId, "Unknown expense", "unknown_expense"],
  ]) {
    await fixture.pool.query(
      "INSERT INTO categories(id,name,color,icon,system_key) VALUES($1,$2,'blue','bank',$3)",
      [id, name, systemKey],
    );
  }
  await fixture.pool.query(
    "INSERT INTO accounts(id,name,type,currency,initial_balance,color,icon) VALUES($1,'Bank','bank','UYU',500,'blue','bank')",
    [accountId],
  );
  await fixture.pool.query(
    "INSERT INTO credit_cards(id,name,issuer,last_four,credit_limit,limit_currency,closing_day,due_day,color,icon) VALUES($1,'Card','Bank','1234',1000,'UYU',20,5,'blue','bank')",
    [cardId],
  );
  await fixture.pool.query("INSERT INTO settings(primary_currency) VALUES('UYU')");
  vi.spyOn(classification, "inferCategoryWithOpenAi").mockResolvedValue(null);
});
async function rule(
  name: string,
  categoryId: string,
  normalizedAlias = name.toUpperCase(),
  matchMode = "alias",
) {
  const id = randomUUID();
  await fixture.pool.query(
    "INSERT INTO merchants(id,name,category_id,match_mode) VALUES($1,$2,$3,$4)",
    [id, name, categoryId, matchMode],
  );
  await fixture.pool.query(
    "INSERT INTO merchant_aliases(merchant_id,alias,normalized_alias) VALUES($1,$2,$3)",
    [id, name, normalizedAlias],
  );
}
function input(merchantRaw: string): MailIngestionInput {
  return {
    idempotencyKey: randomUUID(),
    integration: { name: "gmail_apps_script", version: "test" },
    email: {
      provider: "gmail",
      messageId: randomUUID(),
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
      merchantRaw,
      cardNumber: "1234",
      cardAlias: "Card",
      cardBrand: "VISA",
      paymentType: "credit_card",
    },
    destination: { accountId, creditCardId: cardId },
  };
}
async function stored() {
  return {
    record: (await fixture.pool.query("SELECT * FROM records")).rows[0],
    card: (await fixture.pool.query("SELECT * FROM credit_card_records")).rows[0],
    metadata: (await fixture.pool.query("SELECT sanitized_payload FROM ingestion_events")).rows[0]
      .sanitized_payload,
  };
}
test("review saves and undo persist, and corrected merchants only auto-apply after opt-in", async () => {
  const first = await processMailIngestion(createDb(), input("ERBOT SA MONTE"));
  expect(first.status).toBe("needs_review");
  const initial = (await getWalletDataset(createDb())).records.find(
    (record) => record.id === first.recordId,
  )!;
  expect(initial.importHistory).toContain(categoryImportWarning);
  expect(initial.note).not.toContain(categoryImportWarning);
  expect(countNewReviews(await getWalletDataset(createDb()))).toBe(1);
  await patchSettings(createDb(), { reviewSeenThrough: initial.createdAt! });
  expect(countNewReviews(await getWalletDataset(createDb()))).toBe(0);
  const saved = (await updateRecord(createDb(), initial.id, {
    categoryId: foodId,
    expectedUpdatedAt: initial.updatedAt,
  }))!;
  expect(saved).toMatchObject({
    categoryId: foodId,
    paymentStatus: "needs_review",
    importMerchant: "ERBOT SA MONTE",
    merchantCorrection: { autoApply: false },
  });
  expect(saved.importHistory).toContain(categoryImportWarning);
  expect((await resolveCategory(createDb(), "  erbot sa   monte  ")).source).toBe(
    "user_suggestion",
  );
  const next = await processMailIngestion(createDb(), input("ERBOT SA MONTE"));
  expect(next.status).toBe("needs_review");
  expect(
    (await getWalletDataset(createDb())).records.find((record) => record.id === next.recordId)
      ?.categoryId,
  ).toBe(unknownId);
  expect(countNewReviews(await getWalletDataset(createDb()))).toBe(1);
  const reviewed = (await updateRecord(createDb(), saved.id, {
    categoryId: foodId,
    paymentStatus: "cleared",
    merchantAutoApply: true,
    expectedUpdatedAt: saved.updatedAt,
  }))!;
  const automatic = await processMailIngestion(createDb(), input("ERBOT SA MONTE"));
  expect(automatic.status).toBe("created");
  expect(
    (await getWalletDataset(createDb())).records.find(
      (record) => record.id === automatic.recordId,
    )!,
  ).toMatchObject({
    categoryId: foodId,
    importMerchant: "ERBOT SA MONTE",
  });
  expect((await resolveCategory(createDb(), "ERBOT SA MONTE BRANCH")).source).not.toBe("user_rule");
  await expect(
    updateRecord(createDb(), initial.id, {
      categoryId: taxiId,
      expectedUpdatedAt: initial.updatedAt,
    }),
  ).rejects.toThrow("record changed");
  const undone = await updateRecord(createDb(), saved.id, {
    categoryId: initial.categoryId,
    paymentStatus: initial.paymentStatus,
    expectedUpdatedAt: reviewed.updatedAt,
    restoreMerchantCorrection: null,
  });
  expect(undone).toMatchObject({ categoryId: unknownId, paymentStatus: "needs_review" });
  expect(undone?.merchantCorrection).toBeUndefined();
  expect((await resolveCategory(createDb(), "ERBOT SA MONTE")).source).toBe("fallback");
  expect(
    (await getWalletDataset(createDb())).records.find((record) => record.id === saved.id)
      ?.importHistory,
  ).toContain(categoryImportWarning);
});
test("an existing erroneous Uber transport rule produces Taxi in both durable records", async () => {
  await rule("Uber", publicId);
  expect((await processMailIngestion(createDb(), input("UBER TRIP MONTE"))).status).toBe("created");
  const saved = await stored();
  expect(saved.record.category_id).toBe(taxiId);
  expect(saved.card.category_id).toBe(taxiId);
  expect(saved.metadata.classification).toMatchObject({
    source: "corrected_rule",
    categoryId: taxiId,
    needsReview: false,
  });
  expect(classification.inferCategoryWithOpenAi).not.toHaveBeenCalled();
});
test("the more specific Uber Eats rule remains food instead of becoming a ride", async () => {
  await rule("Uber", publicId);
  await rule("Uber Eats", foodId);
  await processMailIngestion(createDb(), input("UBER EATS MONTE"));
  expect((await stored()).record.category_id).toBe(foodId);
  expect(classification.inferCategoryWithOpenAi).not.toHaveBeenCalled();
});
test("Uber Eats also overrides a broad legacy mixed-case Uber alias", async () => {
  await rule("Uber", publicId, "Uber");
  await processMailIngestion(createDb(), input("UBER EATS MONTE"));
  expect((await stored()).record.category_id).toBe(foodId);
});
test("local-only classification keeps ambiguous merchants in review without contacting a model", async () => {
  await patchSettings(createDb(), { localClassificationOnly: true });
  expect((await processMailIngestion(createDb(), input("Unlisted stationery"))).status).toBe(
    "needs_review",
  );
  expect((await stored()).metadata.classification).toMatchObject({ source: "fallback" });
  expect(classification.inferCategoryWithOpenAi).not.toHaveBeenCalled();
});
test("a rule pointing at Unknown expense still falls through to GPT", async () => {
  await rule("Shop", unknownId);
  vi.mocked(classification.inferCategoryWithOpenAi).mockResolvedValue({
    decision: "assign",
    categoryId: foodId,
  });
  expect((await processMailIngestion(createDb(), input("Shop"))).status).toBe("needs_review");
  expect(classification.inferCategoryWithOpenAi).toHaveBeenCalled();
  expect((await stored()).metadata.classification).toMatchObject({
    source: "openai",
    categoryId: unknownId,
    suggestedCategoryId: foodId,
  });
});
test("unknown-rule GPT fallback preserves canonical identity for cross-source duplicates", async () => {
  await rule("Shop", unknownId);
  vi.mocked(classification.inferCategoryWithOpenAi).mockResolvedValue({
    decision: "assign",
    categoryId: foodId,
  });
  expect((await processMailIngestion(createDb(), input("SHOP MONTE"))).status).toBe("needs_review");
  const second = input("HANDY*SHOP");
  second.transaction.source = "google_wallet";
  expect((await processMailIngestion(createDb(), second)).status).toBe("duplicate");
  expect((await fixture.pool.query("SELECT counterparty_name FROM records")).rows).toEqual([
    { counterparty_name: "Shop" },
  ]);
});
test("an unresolved cross-source duplicate is recognized before another model call", async () => {
  await rule("Shop", unknownId);
  const first = await processMailIngestion(createDb(), input("SHOP MONTE"));
  const second = input("HANDY*SHOP");
  second.transaction.source = "google_wallet";
  vi.mocked(classification.inferCategoryWithOpenAi).mockClear();
  expect(first.status).toBe("needs_review");
  expect((await processMailIngestion(createDb(), second)).status).toBe("duplicate");
  expect(classification.inferCategoryWithOpenAi).not.toHaveBeenCalled();
});

test("each request uses the current expense or mixed leaf categories, excluding review categories", async () => {
  await fixture.pool.query("UPDATE categories SET kind='income' WHERE id=$1", [tvId]);
  await fixture.pool.query("UPDATE categories SET kind='expense',parent_id=$1 WHERE id=$2", [
    publicId,
    foodId,
  ]);
  await resolveCategory(createDb(), "OPAQUE SYNTHETIC STORE");
  const first = vi.mocked(classification.inferCategoryWithOpenAi).mock.calls[0]?.[1];
  expect(first).toContainEqual({ id: foodId, path: "Public transport > Restaurant, fast-food" });
  expect(first?.map((option) => option.id)).not.toContain(unknownId);
  expect(first?.some(({ id }) => id === tvId || id === publicId)).toBe(false);

  await fixture.pool.query("UPDATE categories SET name='Coffee shops' WHERE id=$1", [foodId]);
  await resolveCategory(createDb(), "OPAQUE SYNTHETIC STORE");
  const second = vi.mocked(classification.inferCategoryWithOpenAi).mock.calls[1]?.[1];
  expect(second).toContainEqual({ id: foodId, path: "Public transport > Coffee shops" });
});

test("model suggestions survive a records reload as unassigned until a user confirms", async () => {
  vi.mocked(classification.inferCategoryWithOpenAi).mockResolvedValue({
    decision: "assign",
    categoryId: foodId,
  });
  const result = await processMailIngestion(createDb(), input("FIXTURE COFFEE BAR"));
  const db = createDb();
  expect(result.status).toBe("needs_review");
  const [review] = (await listRecords(db, { paymentStatus: "needs_review" })).items;
  expect(review).toMatchObject({
    categoryId: unknownId,
    suggestedCategoryId: foodId,
    amount: 50,
    accountAmount: 50,
  });
  const saved = await stored();
  expect(saved.card.category_id).toBe(unknownId);
  expect((await getWalletDataset(db, { includeArchived: true })).merchants).toEqual([]);

  await updateRecord(db, review!.id, {
    categoryId: foodId,
    paymentStatus: "cleared",
    merchantAutoApply: true,
    expectedUpdatedAt: review!.updatedAt,
  });
  vi.mocked(classification.inferCategoryWithOpenAi).mockClear();
  const next = await processMailIngestion(db, input("FIXTURE COFFEE BAR"));
  expect(next.status).toBe("created");
  expect(classification.inferCategoryWithOpenAi).not.toHaveBeenCalled();
  expect((await listRecords(db, { paymentStatus: "cleared" })).items).toHaveLength(2);
  expect(
    (await fixture.pool.query("SELECT DISTINCT category_id FROM credit_card_records")).rows,
  ).toEqual([{ category_id: foodId }]);
});

test("a model choice retyped while the request is in flight never becomes a suggestion", async () => {
  vi.mocked(classification.inferCategoryWithOpenAi).mockImplementationOnce(async () => {
    await fixture.pool.query("UPDATE categories SET kind='income' WHERE id=$1", [foodId]);
    return { decision: "assign", categoryId: foodId };
  });
  expect((await processMailIngestion(createDb(), input("FIXTURE STORE"))).status).toBe(
    "needs_review",
  );
  expect((await stored()).metadata.classification.suggestedCategoryId).toBeUndefined();
});
test("a failed model call keeps the expense reviewable and persists safe diagnostics", async () => {
  vi.mocked(classification.inferCategoryWithOpenAi).mockImplementation(
    async (_merchant, _categories, report) => {
      report?.({
        outcome: "failed",
        model: "gpt-5-nano",
        reason: "incomplete_max_output_tokens",
        httpStatus: 200,
        elapsedMs: 10,
      });
      return null;
    },
  );
  const result = await processMailIngestion(createDb(), input("HDP HURBAN FOOD MONTE"));
  expect(result.status).toBe("needs_review");
  const saved = await stored();
  expect(saved.record).toMatchObject({
    category_id: unknownId,
    payment_status: "needs_review",
    account_amount: "50.00",
  });
  expect(saved.metadata.classification).toMatchObject({
    source: "fallback",
    needsReview: true,
    modelAttempt: { reason: "incomplete_max_output_tokens" },
  });
  expect(result.warnings?.join(" ")).toMatch(/category/i);
});
test("a model asking for review leaves the purchase without a suggestion", async () => {
  vi.mocked(classification.inferCategoryWithOpenAi).mockResolvedValue({
    decision: "review",
    reason: "ambiguous",
  });
  expect((await processMailIngestion(createDb(), input("Opaque company"))).status).toBe(
    "needs_review",
  );
  expect((await stored()).metadata.classification).toMatchObject({
    source: "openai",
    needsReview: true,
    reason: "ambiguous",
    categoryId: unknownId,
  });
  expect((await stored()).metadata.classification.suggestedCategoryId).toBeUndefined();
});
test("HBO bank-domain descriptors get the specific TV category without GPT", async () => {
  await rule("HBO", foodId);
  expect((await processMailIngestion(createDb(), input("DLO*help.hbomax.com MONTE"))).status).toBe(
    "created",
  );
  expect((await stored()).record.category_id).toBe(tvId);
  expect(classification.inferCategoryWithOpenAi).not.toHaveBeenCalled();
});
test("a pañalera is shopping rather than a guessed bakery", async () => {
  const shoppingId = randomUUID();
  await fixture.pool.query(
    "INSERT INTO categories(id,name,color,icon,system_key) VALUES($1,'Shopping','blue','bank','shopping')",
    [shoppingId],
  );
  vi.mocked(classification.inferCategoryWithOpenAi).mockResolvedValue({
    decision: "assign",
    categoryId: foodId,
  });
  await processMailIngestion(createDb(), input("PAÑALERA NATAL 27 MONTE"));
  expect((await stored()).record.category_id).toBe(shoppingId);
  expect(classification.inferCategoryWithOpenAi).not.toHaveBeenCalled();
});
test("insurance without an appropriate category stays reviewable instead of becoming bank fees", async () => {
  vi.mocked(classification.inferCategoryWithOpenAi).mockResolvedValue({
    decision: "assign",
    categoryId: foodId,
  });
  expect((await processMailIngestion(createDb(), input("BANCO DE SEGUROS 98290"))).status).toBe(
    "needs_review",
  );
  expect((await stored()).record.category_id).toBe(unknownId);
  expect(classification.inferCategoryWithOpenAi).not.toHaveBeenCalled();
});
test("insurance category matching ignores letter case", async () => {
  const insuranceId = randomUUID();
  await fixture.pool.query(
    "INSERT INTO categories(id,name,color,icon,system_key) VALUES($1,'insurance','blue','bank','insurance')",
    [insuranceId],
  );
  await processMailIngestion(createDb(), input("BANCO DE SEGUROS 98290"));
  expect((await stored()).record.category_id).toBe(insuranceId);
});
test("an explicit insurance merchant rule retains its custom category", async () => {
  const insuranceId = randomUUID();
  await fixture.pool.query(
    "INSERT INTO categories(id,name,color,icon) VALUES($1,'Auto insurance','blue','bank')",
    [insuranceId],
  );
  await rule("Banco de Seguros", insuranceId);
  await processMailIngestion(createDb(), input("BANCO DE SEGUROS 98290"));
  expect((await stored()).record.category_id).toBe(insuranceId);
});
test.each(["generic", "failed model"])(
  "unknown-rule %s fallback preserves canonical merchant identity",
  async (mode) => {
    await rule(mode === "generic" ? "Restaurante" : "Shop", unknownId);
    await processMailIngestion(
      createDb(),
      input(mode === "generic" ? "RESTAURANTE MONTE" : "SHOP MONTE"),
    );
    expect((await stored()).record.counterparty_name).toBe(
      mode === "generic" ? "Restaurante" : "Shop",
    );
  },
);
test.each(["UBER TRIP", "UBER EATS"])(
  "a longer %s alias does not retain an erroneous public-transport category",
  async (alias) => {
    await rule("Uber", publicId);
    await fixture.pool.query(
      "INSERT INTO merchant_aliases(merchant_id,alias,normalized_alias) SELECT id,$1,$1 FROM merchants WHERE name='Uber'",
      [alias],
    );
    await processMailIngestion(createDb(), input(alias + " MONTE"));
    const saved = await stored();
    expect(saved.record.category_id).toBe(alias === "UBER EATS" ? foodId : taxiId);
    expect(saved.record.counterparty_name).toBe(alias === "UBER EATS" ? "UBER EATS MONTE" : "Uber");
  },
);
test("a credit notice cannot debit an account deactivated during classification", async () => {
  vi.mocked(classification.inferCategoryWithOpenAi).mockImplementationOnce(async () => {
    await fixture.pool.query("UPDATE accounts SET is_active=false WHERE id=$1", [accountId]);
    return { decision: "assign", categoryId: foodId };
  });
  await expect(processMailIngestion(createDb(), input("New store"))).rejects.toThrow();
  expect((await fixture.pool.query("SELECT * FROM records")).rows).toHaveLength(0);
  expect((await fixture.pool.query("SELECT * FROM credit_card_records")).rows).toHaveLength(0);
});
test("repeated model suggestions do not add aliases or merchants to the catalog", async () => {
  vi.mocked(classification.inferCategoryWithOpenAi).mockResolvedValue({
    decision: "assign",
    categoryId: foodId,
  });
  await processMailIngestion(createDb(), input("HDP HURBAN FOOD MONTE"));
  vi.mocked(classification.inferCategoryWithOpenAi).mockClear();
  const next = input("hdp hurban food monte");
  next.transaction.amount = 60;
  await processMailIngestion(createDb(), next);
  expect(classification.inferCategoryWithOpenAi).toHaveBeenCalledOnce();
  const backup = await getWalletDataset(createDb(), { includeArchived: true });
  expect(backup.merchants).toEqual([]);
  expect(backup.merchantAliases).toEqual([]);
  expect((await fixture.pool.query("SELECT category_id FROM records")).rows).toEqual([
    { category_id: unknownId },
    { category_id: unknownId },
  ]);
});
test("an AI suggestion never changes the category or identity of an existing catalog rule", async () => {
  await rule("Shop", unknownId);
  vi.mocked(classification.inferCategoryWithOpenAi).mockResolvedValue({
    decision: "assign",
    categoryId: foodId,
  });
  await processMailIngestion(createDb(), input("SHOP MONTE"));
  vi.mocked(classification.inferCategoryWithOpenAi).mockClear();
  expect(await resolveCategory(createDb(), "HANDY*SHOP")).toMatchObject({
    merchantName: "Shop",
    categoryId: unknownId,
    suggestedCategoryId: foodId,
    source: "openai",
  });
  expect(classification.inferCategoryWithOpenAi).toHaveBeenCalledOnce();
  expect((await fixture.pool.query("SELECT name,category_id FROM merchants")).rows).toEqual([
    { name: "Shop", category_id: unknownId },
  ]);
});
test("a catalog edit made during classification is preserved", async () => {
  await rule("Shop", unknownId);
  vi.mocked(classification.inferCategoryWithOpenAi).mockImplementationOnce(async () => {
    await fixture.pool.query("UPDATE merchants SET category_id=$1 WHERE name='Shop'", [tvId]);
    return { decision: "assign", categoryId: foodId };
  });
  await processMailIngestion(createDb(), input("SHOP MONTE"));
  expect((await fixture.pool.query("SELECT category_id FROM merchants")).rows).toEqual([
    { category_id: tvId },
  ]);
});
test("a failed purchase commit rolls back the suggestion and record together", async () => {
  vi.mocked(classification.inferCategoryWithOpenAi).mockResolvedValue({
    decision: "assign",
    categoryId: foodId,
  });
  await fixture.pool.query(
    "CREATE FUNCTION reject_completion() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.status='completed' THEN RAISE EXCEPTION 'test completion failure'; END IF; RETURN NEW; END $$",
  );
  await fixture.pool.query(
    "CREATE TRIGGER reject_completion BEFORE UPDATE ON ingestion_events FOR EACH ROW EXECUTE FUNCTION reject_completion()",
  );
  try {
    await expect(processMailIngestion(createDb(), input("NEW SHOP"))).rejects.toThrow();
    expect((await fixture.pool.query("SELECT * FROM ingestion_events")).rows).toHaveLength(0);
    expect((await fixture.pool.query("SELECT * FROM records")).rows).toHaveLength(0);
  } finally {
    await fixture.pool.query("DROP TRIGGER reject_completion ON ingestion_events");
    await fixture.pool.query("DROP FUNCTION reject_completion()");
  }
});
test("a suggestion for a shorter descriptor cannot change an older merchant fingerprint", async () => {
  await processMailIngestion(createDb(), input("SHOP MONTE"));
  vi.mocked(classification.inferCategoryWithOpenAi).mockResolvedValue({
    decision: "assign",
    categoryId: foodId,
  });
  const learning = input("SHOP");
  learning.transaction.amount = 60;
  await processMailIngestion(createDb(), learning);
  const repeat = input("SHOP MONTE");
  repeat.transaction.source = "google_wallet";
  expect((await processMailIngestion(createDb(), repeat)).status).toBe("duplicate");
  expect((await fixture.pool.query("SELECT * FROM records")).rows).toHaveLength(2);
});
test("a broader manual rule created during classification is used on the next lookup", async () => {
  vi.mocked(classification.inferCategoryWithOpenAi).mockImplementationOnce(async () => {
    await rule("Shop", tvId);
    return { decision: "assign", categoryId: foodId };
  });
  await processMailIngestion(createDb(), input("SHOP MONTE"));
  expect((await fixture.pool.query("SELECT name,category_id FROM merchants")).rows).toEqual([
    { name: "Shop", category_id: tvId },
  ]);
  expect(await resolveCategory(createDb(), "SHOP MONTE")).toMatchObject({
    categoryId: tvId,
    merchantName: "Shop",
  });
});
test("a manual rule takes precedence over an older exact learned descriptor", async () => {
  await rule("SHOP MONTE", foodId, "SHOP MONTE", "exact");
  await rule("Shop", tvId);
  expect(await resolveCategory(createDb(), "SHOP MONTE")).toMatchObject({
    categoryId: tvId,
    merchantName: "Shop",
  });
});
test("an existing explicit rule with negative priority keeps broad alias matching", async () => {
  await rule("Shop", foodId);
  await fixture.pool.query("UPDATE merchants SET priority=-1 WHERE name='Shop'");
  expect(await resolveCategory(createDb(), "SHOP MONTE")).toMatchObject({
    merchantName: "Shop",
    categoryId: foodId,
    source: "merchant_rule",
  });
  expect(classification.inferCategoryWithOpenAi).not.toHaveBeenCalled();
});
test("JSON restore retains exact learned rules and defaults legacy negative-priority rules to alias matching", async () => {
  await rule("Shop", tvId);
  await fixture.pool.query("UPDATE merchants SET priority=-1 WHERE name='Shop'");
  await rule("HDP HURBAN FOOD MONTE", foodId, "HDP HURBAN FOOD MONTE", "exact");
  const backup = await getWalletDataset(createDb(), { includeArchived: true });
  for (const merchant of backup.merchants ?? [])
    if (merchant.name === "Shop") delete merchant.matchMode;
  const parsed = walletBackupSchema.parse(JSON.parse(JSON.stringify(backup)));
  await restoreWalletBackup(createDb(), parsed);
  vi.mocked(classification.inferCategoryWithOpenAi).mockClear();
  expect(await resolveCategory(createDb(), "SHOP MONTE")).toMatchObject({
    categoryId: tvId,
    merchantName: "Shop",
  });
  expect(await resolveCategory(createDb(), "HDP HURBAN FOOD MONTE")).toMatchObject({
    categoryId: foodId,
    source: "merchant_rule",
  });
  expect(classification.inferCategoryWithOpenAi).not.toHaveBeenCalled();
  expect(
    (
      await fixture.pool.query(
        "SELECT match_mode FROM merchants WHERE name='HDP HURBAN FOOD MONTE'",
      )
    ).rows,
  ).toEqual([{ match_mode: "exact" }]);
});
