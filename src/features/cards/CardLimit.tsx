import { formatMoney } from "@shared/money";

import type { OperationResponse } from "@shared/api-contract";

import { Progress } from "@/components/ui/progress";
import { LimitUsageAlert } from "@/components/wallet/limit-usage-alert";
import { formatCalendarDate } from "@/lib/utils";

type Summary = OperationResponse<"cards.summary">;
export function CardLimit({ summary }: { summary: Summary }) {
  const { card, availableLimit, usedLimit, utilizationPercent, statementCredit, unassignedCredit } =
    summary;
  const money = (value: number) => formatMoney(value, card.limitCurrency);
  const pct = Number.isFinite(utilizationPercent) ? Number(utilizationPercent.toFixed(2)) : 0;
  return (
    <div className="min-w-0 space-y-3">
      <div>
        <p className="text-sm text-muted-foreground">Available credit</p>
        <p className="break-words text-2xl font-bold tracking-tight tabular-nums">
          {money(availableLimit)}
        </p>
      </div>
      <Progress
        label={card.name + " credit limit used"}
        value={utilizationPercent}
        valueText={pct + "% used" + (summary.overLimit ? ", over the credit limit" : "")}
        indicatorClassName={summary.overLimit ? "bg-destructive" : undefined}
      />
      <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
        <span>
          {money(usedLimit)} of {money(card.creditLimit)}
        </span>
        <span>{pct}% used</span>
      </div>
      <LimitUsageAlert utilizationPercent={utilizationPercent} />
      <div className="flex flex-wrap items-center justify-between gap-1 text-sm">
        <span className="font-medium">Current cycle</span>
        <span className="text-xs text-muted-foreground">
          Closes {formatCalendarDate(summary.currentCycleEnd)}
        </span>
      </div>
      <div className="flex flex-wrap gap-2 text-sm tabular-nums">
        {summary.currentCycle.length ? (
          summary.currentCycle.map((row) => (
            <strong key={row.currency}>{formatMoney(row.amount, row.currency)}</strong>
          ))
        ) : (
          <span className="text-muted-foreground">No purchases this cycle</span>
        )}
      </div>
      {!!statementCredit && (
        <p className="rounded-lg bg-primary/10 p-3 text-sm">
          Statement credit · {money(statementCredit)}. This frees up credit on the card. Other
          statements are still due.
        </p>
      )}
      {!!unassignedCredit && (
        <p className="rounded-lg bg-muted p-3 text-sm">
          Unassigned credit · {money(unassignedCredit)}. Check payments without a statement before
          paying again. These payments haven’t settled any purchase.
        </p>
      )}
    </div>
  );
}
