import { cardCycleDate, creditCardCycleDates } from "./cards.js";

import type { CreditCard } from "./types.js";

export function installmentAmount(total: number, count: number, index: number) {
  const cents = Math.round(total * 100);
  const base = Math.floor(cents / count);
  return (base + (index >= count - (cents % count) ? 1 : 0)) / 100;
}

export function schedule(
  card: CreditCard,
  date: string,
  total: number,
  count: number,
  deferred: boolean,
) {
  const first = creditCardCycleDates(card, new Date(date)).currentCycleEnd;
  return Array.from({ length: count }, (_, i) => {
    const month = first.getUTCMonth() + Number(deferred) + i;
    const year = first.getUTCFullYear();
    return {
      amount: installmentAmount(total, count, i),
      close: cardCycleDate(year, month, card.closingDay).toISOString(),
      due: cardCycleDate(
        year,
        month + Number(card.dueDay <= card.closingDay),
        card.dueDay,
      ).toISOString(),
    };
  });
}
