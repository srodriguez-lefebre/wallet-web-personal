import { expect, test } from "vitest";

import { billingDate, cycleOnDate } from "./card-cycle.js";
import { schedule } from "./card-installments.js";
const local = { closingDay: 15, dueDay: 5, billingTimeZone: "America/Montevideo" as const };
test.each([
  ["2026-04-16T01:30:00Z", "2026-04-15", "2026-05-05"],
  ["2026-04-16T02:59:59.999Z", "2026-04-15", "2026-05-05"],
  ["2026-04-16T03:00:00Z", "2026-05-15", "2026-06-05"],
  ["2026-12-15T22:00:00Z", "2026-12-15", "2027-01-05"],
])("issuer date for %s matches the preview", (date, close, due) => {
  const cycle = cycleOnDate(local, new Date(date));
  expect(billingDate(cycle.cycleEnd, local.billingTimeZone)).toBe(close);
  expect(billingDate(cycle.dueAt, local.billingTimeZone)).toBe(due);
  expect(schedule(local, date, 60, 3, false)[0]).toEqual({
    amount: 20,
    close: cycle.cycleEnd.toISOString(),
    due: cycle.dueAt.toISOString(),
  });
});
test("a month-end close rolls into the following UTC month only once", () => {
  const days = schedule({ ...local, closingDay: 31 }, "2028-02-01T01:00:00Z", 100, 3, false);
  expect(days.map((p) => billingDate(p.close, local.billingTimeZone))).toEqual([
    "2028-01-31",
    "2028-02-29",
    "2028-03-31",
  ]);
  expect(days.map((p) => p.amount)).toEqual([33.33, 33.33, 33.34]);
  expect(
    billingDate(
      cycleOnDate({ ...local, closingDay: 31 }, new Date("2027-02-28T22:00:00Z")).cycleEnd,
      local.billingTimeZone,
    ),
  ).toBe("2027-02-28");
});
