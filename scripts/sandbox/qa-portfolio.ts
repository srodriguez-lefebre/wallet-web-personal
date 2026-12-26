import { randomUUID } from "node:crypto";

import { createDb } from "../../server/db/client.js";
import { createRecord } from "../../server/db/records/write.js";
import { recordCreateSchema } from "../../shared/schemas/records.js";
import { payCreditCardStatement } from "../../server/db/cards/payments.js";
import { getCardSchedule } from "../../server/db/cards/activity.js";
import { LOCAL_DATABASE_URL } from "./database.js";

import type { PGlite } from "@electric-sql/pglite";

/** Real schedules and payments, only through the disposable local transport. */
export async function addQaPortfolio(pg: PGlite, bank: string, category: string) {
  if (process.env.DATABASE_URL !== LOCAL_DATABASE_URL)
    throw new Error("Synthetic portfolio requires the local database.");
  const db = createDb(),
    card = randomUUID(),
    groceries = randomUUID(),
    home = randomUUID(),
    work = randomUUID();
  const now = new Date();
  const at = (offset: number, day: number) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, day, 12)).toISOString();
  const today = (back: number) => at(0, Math.max(1, Math.min(25, now.getUTCDate() - back)));
  await pg.query(
    "INSERT INTO categories(id,name,color,icon) VALUES($1,'Groceries','#047857','shopping-cart'),($2,'Home','#1d4ed8','house'),($3,'Work','#5534a5','briefcase')",
    [groceries, home, work],
  );
  await pg.query(
    "INSERT INTO credit_cards(id,name,issuer,last_four,credit_limit,limit_currency,closing_day,due_day,billing_time_zone,color,icon) VALUES ($1,'Visa Demo','Sample Bank','1842',45000,'UYU',27,5,'America/Montevideo','#2459c9','credit-card')",
    [card],
  );
  const base = {
    type: "expense",
    currency: "UYU",
    paymentType: "credit",
    paymentStatus: "cleared",
    creditCardId: card,
    categoryId: home,
    exchangeRateToPrimary: 1,
    exchangeRateToLimitCurrency: 1,
  };
  const purchase = await createRecord(
    db,
    recordCreateSchema.parse({
      ...base,
      amount: 12000,
      amountInLimitCurrency: 12000,
      counterpartyName: "Bici Urbana",
      occurredAt: at(-1, 3),
      installments: { count: 3, deferred: false },
    }),
  );
  const plan = await getCardSchedule(db, card, { walletId: purchase.id });
  const statementId = plan?.parts[0]?.movement.statementId;
  if (!statementId) throw new Error("Synthetic plan did not close");
  await payCreditCardStatement(db, card, statementId, {
    amount: 4000,
    currency: "UYU",
    amountInLimitCurrency: 4000,
    occurredAt: at(-1, 28),
    idempotencyKey: randomUUID(),
  });
  await createRecord(
    db,
    recordCreateSchema.parse({
      ...base,
      amount: 100,
      amountInLimitCurrency: 100,
      counterpartyName: "Librería del Sur",
      occurredAt: today(3),
    }),
  );
  // Leave today's balance unchanged while making all three Overview lines distinct.
  for (const [title, value, cat, occurredAt] of [
    ["Monthly salary", 48000, work, at(-2, 1)],
    ["Rent", 12000, home, at(-2, 5)],
    ["Furniture", 15500, home, at(-2, 12)],
    ["Market", 3500, groceries, at(-2, 23)],
    ["Monthly salary", 38500, work, at(-1, 1)],
    ["Market", 4000, groceries, at(-1, 4)],
    ["Rent", 16000, home, at(-1, 7)],
    ["Renovation", 33000, home, at(-1, 20)],
    ["Market", 2500, groceries, at(-1, 26)],
    ["Monthly salary", 72000, work, at(0, 1)],
    ["Home essentials", 2675, home, today(8)],
    ["Café del Prado", 320, category, today(2)],
    ["Mercado del Parque", 1860, groceries, today(1)],
    ["Lunch Club", 490, category, today(4)],
  ] as const) {
    const income = cat === work;
    await pg.query(
      "INSERT INTO records(type,amount,currency,account_id,account_amount,category_id,counterparty_name,payment_type,payment_status,exchange_rate_to_primary,occurred_at) VALUES($1,$2,'UYU',$3,$2,$4,$5,'debit','cleared',1,$6)",
      [income ? "income" : "expense", value, bank, cat, title, occurredAt],
    );
  }
  // The app was closed when this cycle ended. The first Overview must see it
  // before visiting Cards, with time left to pay, void and restore.
  const earlyCard = randomUUID();
  const daysFromToday = (days: number) => new Date(now.getTime() + days * 86400000).toISOString();
  const closingDay = new Date(daysFromToday(-3)).getUTCDate();
  const dueDay = new Date(daysFromToday(6)).getUTCDate();
  await pg.query(
    "INSERT INTO credit_cards(id,name,issuer,last_four,credit_limit,limit_currency,closing_day,due_day,color,icon) VALUES($1,'QA Early','Synthetic bank','9403',15000,'UYU',$2,$3,'#0c7661','credit-card')",
    [earlyCard, closingDay, dueDay],
  );
  await pg.query(
    "INSERT INTO credit_card_records(credit_card_id,kind,amount,currency,amount_in_limit_currency,exchange_rate_to_limit_currency,category_id,counterparty_name,occurred_at) VALUES($1,'purchase',250,'UYU',250,1,$2,'QA Early purchase',$3)",
    [earlyCard, category, daysFromToday(-11)],
  );
  await pg.query(
    "INSERT INTO investments(name,type,amount_invested,current_value,currency,started_at) VALUES('Sample bond','fund',500,520,'USD',$1)",
    [at(-5, 20)],
  );
  const debt = randomUUID();
  await pg.query(
    "INSERT INTO debts(id,name,direction,original_amount,pending_amount,currency,counterparty_name,started_at,category_id,account_id) VALUES($1,'Studio furniture','payable',6400,4800,'UYU','Sample studio',$2,$3,$4)",
    [debt, at(-1, 1), home, bank],
  );
  await pg.query(
    "INSERT INTO records(type,amount,currency,account_id,account_amount,category_id,counterparty_name,payment_type,payment_status,exchange_rate_to_primary,occurred_at,debt_id) VALUES('expense',1600,'UYU',$1,1600,$2,'Sample studio','debit','cleared',1,$3,$4)",
    [bank, home, today(6), debt],
  );
}
