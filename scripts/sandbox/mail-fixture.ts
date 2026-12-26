import type { createPostgresTestDatabase } from "./postgres-test.js";

type MailFixture = Awaited<ReturnType<typeof createPostgresTestDatabase>>;

// These suites write a few rows per case. TRUNCATE CASCADE forces PostgreSQL to
// replace every related table and index file, including empty ones. One simple
// query resets only this worker's synthetic rows in one implicit transaction.
export async function resetMailFixture({ pool }: MailFixture, categories: "keep" | "reset") {
  if (
    pool.options.host !== "127.0.0.1" ||
    !/^wallet_test_[a-f0-9]{32}$/.test(pool.options.database ?? "")
  )
    throw new Error("Mail fixture requires an isolated test clone");
  await pool.query(`
    DELETE FROM record_tags;
    DELETE FROM record_goals;
    DELETE FROM goal_tags;
    DELETE FROM provider_state;
    DELETE FROM settings;
    DELETE FROM ingestion_events;
    DELETE FROM goal_reservation_movements;
    DELETE FROM credit_card_payment_allocations;
    DELETE FROM credit_card_payments;
    DELETE FROM credit_card_records;
    DELETE FROM records;
    DELETE FROM credit_card_statements;
    DELETE FROM goals;
    DELETE FROM card_mail_settings;
    DELETE FROM merchant_aliases;
    DELETE FROM merchants;
    DELETE FROM credit_cards;
    DELETE FROM accounts;
    DELETE FROM exchange_rates;
    ${categories === "reset" ? "DELETE FROM categories;" : ""}
  `);
}
