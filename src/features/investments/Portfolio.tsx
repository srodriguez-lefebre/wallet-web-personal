import { investmentTypeLabels } from "@shared/constants";
import { formatMoney } from "@shared/money";
import { useNavigate } from "react-router-dom";

import type { useInvestments } from "./use-investments";

import { Card, CardContent, CardTitle, CardHeader } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
type Portfolio = ReturnType<typeof useInvestments>;
export function PortfolioTotals({
  portfolio,
  showHidden,
}: Pick<Portfolio, "portfolio" | "showHidden">) {
  return (
    <div className="mb-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {portfolio.map((summary) => (
        <Card key={summary.currency} aria-label={`${summary.currency} portfolio summary`}>
          <CardHeader>
            <CardTitle>{summary.currency} portfolio</CardTitle>
            <p className="text-sm text-muted-foreground">
              {summary.count} investments · {showHidden ? "including hidden" : "visible only"}
            </p>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex flex-wrap justify-between gap-2">
              <span>Invested</span>
              <span className="font-semibold">
                {formatMoney(summary.invested, summary.currency)}
              </span>
            </div>
            <div className="flex flex-wrap justify-between gap-2">
              <span>Current value</span>
              <span className="font-semibold">
                {formatMoney(summary.currentValue, summary.currency)}
              </span>
            </div>
            <div className="flex flex-wrap justify-between gap-2">
              <span>Result</span>
              <span
                className={
                  summary.gain >= 0
                    ? "font-semibold text-emerald-800 dark:text-emerald-300"
                    : "font-semibold text-red-800 dark:text-red-300"
                }
              >
                {formatMoney(summary.gain, summary.currency)}
                {summary.returnPercentage === null
                  ? " · Unavailable"
                  : ` · ${summary.returnPercentage.toFixed(2)}%`}
              </span>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
export function Holdings({ visibleInvestments }: Pick<Portfolio, "visibleInvestments">) {
  const navigate = useNavigate();
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {visibleInvestments.map((investment) => {
        const gain = investment.currentValue - investment.amountInvested;
        const percentage =
          investment.amountInvested > 0
            ? (investment.currentValue / investment.amountInvested) * 100
            : 0;
        return (
          <button
            key={investment.id}
            type="button"
            onClick={() => {
              void navigate(`/investments/${investment.id}`);
            }}
            className="min-w-0 w-full [overflow-wrap:anywhere] rounded-xl border p-3 text-left transition hover:border-primary/50 hover:bg-secondary"
          >
            <div>
              <p className="font-medium">{investment.name}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {investmentTypeLabels[investment.type]}
              </p>
            </div>
            <Progress
              label={investment.name + " performance"}
              value={percentage}
              className="mt-3"
              indicatorClassName={gain >= 0 ? "bg-emerald-500" : "bg-red-500"}
            />
            <div className="mt-3 flex flex-wrap justify-between text-sm">
              <span>Current</span>
              <span className="font-semibold">
                {formatMoney(investment.currentValue, investment.currency)}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap justify-between text-sm">
              <span>Result</span>
              <span
                className={
                  gain >= 0
                    ? "text-emerald-800 dark:text-emerald-300"
                    : "text-red-800 dark:text-red-300"
                }
              >
                {formatMoney(gain, investment.currency)}
              </span>
            </div>
          </button>
        );
      })}
    </div>
  );
}
