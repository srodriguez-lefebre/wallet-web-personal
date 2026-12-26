import type { CreditCard } from "./types.js";

type Rule = Pick<CreditCard, "closingDay" | "dueDay" | "billingTimeZone">;
type Zone = Rule["billingTimeZone"];
const localClock = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Montevideo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
// Calendar arithmetic is done on the issuer's wall clock. Using the zone
// database also handles historic offsets on both sides of a month boundary.
function wallTime(date: Date, zone: Zone) {
  if (!zone || zone === "UTC") return date;
  const parts = Object.fromEntries(
    localClock.formatToParts(date).map(({ type, value }) => [type, Number(value)]),
  );
  return new Date(
    Date.UTC(
      parts.year!,
      parts.month! - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
      date.getUTCMilliseconds(),
    ),
  );
}
export function billingDate(date: Date | string, zone: Zone = "UTC") {
  return wallTime(new Date(date), zone).toISOString().slice(0, 10);
}
export function cardCycleDate(year: number, month: number, day: number, zone: Zone = "UTC") {
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const end = Date.UTC(year, month, Math.min(day, last), 23, 59, 59, 999);
  let instant = end;
  if (zone !== "UTC")
    for (let i = 0; i < 2; i++) instant += end - wallTime(new Date(instant), zone).getTime();
  return new Date(instant);
}

export function creditCardCycleDates(card: Rule, asOf: Date) {
  const zone = card.billingTimeZone;
  const local = wallTime(asOf, zone);
  const year = local.getUTCFullYear();
  const month =
    local.getUTCMonth() +
    Number(asOf > cardCycleDate(year, local.getUTCMonth(), card.closingDay, zone));
  const lastClosingDate = cardCycleDate(year, month - 1, card.closingDay, zone);
  const dueOffset = Number(card.dueDay <= card.closingDay);
  return {
    currentCycleStart: new Date(lastClosingDate.getTime() + 1),
    currentCycleEnd: cardCycleDate(year, month, card.closingDay, zone),
    lastClosingDate,
    dueDate: cardCycleDate(year, month - 1 + dueOffset, card.dueDay, zone),
    currentDueDate: cardCycleDate(year, month + dueOffset, card.dueDay, zone),
  };
}

export function cycleOnDate(card: Rule, occurred: Date) {
  const dates = creditCardCycleDates(card, occurred);
  return {
    cycleStart: dates.currentCycleStart,
    cycleEnd: dates.currentCycleEnd,
    dueAt: dates.currentDueDate,
  };
}
