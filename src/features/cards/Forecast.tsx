import { formatMoney } from "@shared/money";

import { calendarMonth } from "./calendar-month";

import type { CardActivity } from "@shared/card-read-contract";

export function Forecast({ items }: { items: CardActivity["forecast"] }) {
  if (!items.length) return null;
  const maxima = new Map<string, number>();
  for (const { currency, amount } of items)
    maxima.set(currency, Math.max(maxima.get(currency) ?? 0, amount));
  return (
    <details className="min-w-0 rounded-xl border bg-card p-4">
      <summary className="cursor-pointer text-sm font-semibold">Upcoming installments</summary>
      <p className="mt-1 text-xs text-muted-foreground">
        Remaining by due month, after payments and refunds.
      </p>
      <ul className="mt-3 max-h-72 space-y-3 overflow-y-auto text-sm">
        {items.map(({ month, currency, amount }) => (
          <li key={month + currency} className="flex items-center gap-3">
            <span className="min-w-20">{calendarMonth(month + "-01")}</span>
            <div className="h-1.5 min-w-0 flex-1 rounded-full bg-muted" aria-hidden="true">
              <div
                className="h-full rounded-full bg-primary"
                style={{ width: (100 * amount) / (maxima.get(currency) || 1) + "%" }}
              />
            </div>
            <strong className="min-w-20 text-right tabular-nums">
              {formatMoney(amount, currency)}
            </strong>
          </li>
        ))}
      </ul>
    </details>
  );
}
