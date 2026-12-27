import { format } from "date-fns";
import { formatMoney } from "@shared/money";

import { balanceDatesForDay, balancePeriods } from "./balance-periods";

import type { BalancePeriod } from "./balance-periods";
import type { CurrencyCode } from "@shared/types";
import type { useAccountBalanceTrend } from "@/hooks/wallet-entities";

import { cn } from "@/lib/utils";

type Props = {
  period: BalancePeriod;
  point: NonNullable<ReturnType<typeof useAccountBalanceTrend>["data"]>[number];
  dayIndex: number;
  currency: CurrencyCode;
  compact: boolean;
};

export function BalanceTooltip({ period, point, dayIndex, currency, compact }: Props) {
  const dates = balanceDatesForDay(period, dayIndex);
  return (
    <div
      role="status"
      aria-atomic="true"
      className={cn(
        "overflow-hidden rounded-xl border bg-card text-xs text-card-foreground shadow-lg shadow-slate-900/10 dark:shadow-black/30",
        compact ? "grid h-[60px] auto-cols-fr grid-flow-col divide-x" : "min-w-48 py-1.5",
      )}
    >
      {balancePeriods.map(({ key, name, color }, index) => {
        const amount = point[key];
        const date = dates[index];
        if (amount === null || !date) return null;
        const current = key === "current";
        const showYear =
          (!compact && current) ||
          point.current === null ||
          date.getFullYear() !== dates[0]?.getFullYear();
        return (
          <div
            key={key}
            className={cn(
              compact ? "flex min-w-0 flex-col items-center justify-center gap-1 px-0.5" : "px-3.5",
              current && "bg-gradient-to-br from-primary/[0.08] to-primary/[0.02]",
              !compact &&
                (current
                  ? "-mt-1.5 mb-1.5 border-b py-2.5"
                  : "flex items-center justify-between gap-4 py-1"),
            )}
          >
            <div
              className={cn(
                "flex items-center gap-2 font-medium",
                compact && "gap-1.5 text-[11px]",
                !current && "text-muted-foreground",
              )}
            >
              <span
                className={cn(
                  "size-2 shrink-0 rounded-full",
                  current && "ring-[3px] ring-primary/10",
                )}
                style={{ backgroundColor: color }}
              />
              <span className="sr-only">{name} </span>
              {format(date, showYear ? (compact ? "MMM d ’yy" : "MMM d, yyyy") : "MMM d")}
              {current && (
                <span
                  className={
                    compact
                      ? "sr-only"
                      : "ml-auto rounded-md bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-primary"
                  }
                >
                  {currency}
                </span>
              )}
            </div>
            <strong
              className={cn(
                "font-semibold tabular-nums",
                current && !compact && "mt-1 block text-xl tracking-tight",
                compact && "text-center text-xs leading-tight [overflow-wrap:anywhere]",
                amount < 0
                  ? "text-red-600 dark:text-red-300"
                  : current && "text-emerald-700 dark:text-emerald-300",
              )}
            >
              {formatMoney(amount, currency)}
            </strong>
          </div>
        );
      })}
    </div>
  );
}
