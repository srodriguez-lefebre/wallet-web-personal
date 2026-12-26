import { billingDate } from "@shared/card-cycle";
import { formatMoney } from "@shared/money";

import type { CreditCard, CurrencyCode } from "@shared/types";

import { Badge } from "@/components/ui/badge";
import { cn, formatCalendarDate } from "@/lib/utils";

type Part = { amount: number; close: string; due: string; paid?: number; remaining?: number };
export function ScheduleTable({
  parts,
  zone,
  currency,
  highlight = [],
  saved,
}: {
  parts: Part[];
  zone: CreditCard["billingTimeZone"];
  currency: CurrencyCode;
  highlight?: number[];
  saved: boolean;
}) {
  const next = parts.findIndex((p) => p.remaining !== undefined && p.remaining > 0);
  return (
    <section className="min-w-0">
      <div className="mb-1 flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold">Payment schedule</h3>
        <span className="text-xs text-muted-foreground">Interest free</span>
      </div>
      <ol
        className="max-h-64 divide-y overflow-y-auto text-sm tabular-nums"
        aria-label="Installment payments"
      >
        {parts.map((part, index) => {
          const selected = highlight.includes(index + 1);
          const status =
            part.remaining === 0 ? "Paid" : part.paid ? "Partial" : index === next ? "Next" : null;
          return (
            <li
              key={part.close}
              className={cn(
                "grid grid-cols-[1fr_auto] items-center gap-2 py-2.5",
                selected && "rounded-lg bg-primary/10 px-2",
              )}
              aria-current={selected ? "true" : undefined}
            >
              <div>
                <p className="font-medium">
                  Due {formatCalendarDate(billingDate(part.due, zone), "short")}
                </p>
                <p className="text-xs text-muted-foreground">
                  {index + 1}/{parts.length} · Closes{" "}
                  {formatCalendarDate(billingDate(part.close, zone), "short")}
                </p>
                {selected && (
                  <span className="text-xs font-medium text-primary">In selected period</span>
                )}
              </div>
              <div className="flex max-w-full flex-wrap items-center justify-end gap-1.5 text-right">
                {saved && status && (
                  <Badge
                    variant={
                      status === "Paid" ? "success" : status === "Partial" ? "warning" : "info"
                    }
                  >
                    {status}
                  </Badge>
                )}
                <div>
                  <strong>{formatMoney(part.amount, currency)}</strong>
                  {status === "Partial" && (
                    <p className="text-xs text-muted-foreground">
                      {formatMoney(part.remaining!, currency)} left
                    </p>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
