import { calculateVisibleDebtSummary } from "@shared/debts";
import { formatMoney } from "@shared/money";

import { Card } from "@/components/ui/card";
import { useWallet } from "@/providers/wallet-provider";
export function DebtSummary() {
  const { dataset } = useWallet(),
    summary = calculateVisibleDebtSummary(dataset, new Date());
  const known = summary.openCount === 0 || summary.openCount > summary.amountPendingCount;
  const amount = (value: number) =>
    known ? formatMoney(value, dataset.settings.primaryCurrency) : "Amount pending";
  return (
    <>
      <div className="grid min-w-0 grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ["To collect", amount(summary.toCollect), "text-emerald-800 dark:text-emerald-300"],
          ["To pay", amount(summary.toPay), "text-red-800 dark:text-red-300"],
          ["Net", amount(summary.net), ""],
          ["Open", String(summary.openCount), ""],
        ].map(([label, value, color]) => (
          <Card key={label} className="min-w-0 p-4">
            <p className="text-xs font-medium text-muted-foreground">{label}</p>
            <div
              className={
                "mt-2 text-lg font-semibold tabular-nums [overflow-wrap:anywhere] sm:text-xl " +
                color
              }
            >
              {value}
            </div>
          </Card>
        ))}
      </div>
      {summary.amountPendingCount > 0 && (
        <p className="mt-2 text-xs text-muted-foreground">
          Totals include known amounts only. {summary.amountPendingCount} debts need an amount or
          exchange rate.
        </p>
      )}
    </>
  );
}
