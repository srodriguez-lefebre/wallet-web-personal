import { formatMoney } from "@shared/money";
import { CalendarRange, ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";

import { InstallmentButton } from "./Installments";

import type { OperationResponse } from "@shared/api-contract";
import type { useActionToast } from "@/lib/use-action-toast";

import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { useWallet } from "@/providers/wallet-provider";
import { formatCalendarDate } from "@/lib/utils";
export function UpcomingPlans({
  summaries,
  runAction,
}: {
  summaries: OperationResponse<"cards.summaries">;
  runAction: ReturnType<typeof useActionToast>["runAction"];
}) {
  const { setRecordFilters, clearRecordFilters, setAllPeriod } = useWallet();
  const entries = summaries
    .flatMap(({ card, upcomingPlans }) => (upcomingPlans ?? []).map((plan) => ({ card, plan })))
    .sort((a, b) => a.plan.due.localeCompare(b.plan.due))
    .slice(0, 3);
  return (
    <Card className="min-w-0 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold tracking-tight">Installments</h2>
        <Link
          to="/records"
          onClick={() => {
            clearRecordFilters();
            setAllPeriod();
            setRecordFilters({ installmentsOnly: "true" });
          }}
          className="inline-flex min-h-8 items-center gap-1 text-sm font-medium text-primary"
        >
          View records
          <ChevronRight size={16} />
        </Link>
      </div>
      {!entries.length && (
        <div className="mt-3 flex items-start gap-3 text-sm leading-6 text-muted-foreground">
          <CalendarRange className="mt-1 shrink-0 text-primary" size={19} />
          <p>
            To split a credit purchase, open the record and select the calendar beside Payment type.
            Check the first closing date before saving.
          </p>
        </div>
      )}
      <div className="divide-y">
        {entries.map(({ card, plan }) => (
          <article key={plan.id} className="space-y-3 py-4 text-sm last:pb-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold [overflow-wrap:anywhere]">{plan.name}</p>
                <p className="text-xs text-muted-foreground">
                  {card.name} · {card.lastFour}
                </p>
              </div>
              <InstallmentButton
                card={card}
                movementId={plan.id}
                paid={plan.paid}
                count={plan.count}
                runAction={runAction}
              />
            </div>
            <Progress
              label={plan.name + " paid"}
              value={(100 * (plan.total - plan.remaining)) / plan.total}
              indicatorClassName="bg-emerald-600"
            />
            <div className="flex flex-wrap justify-between gap-1 text-xs text-muted-foreground">
              <span>{formatMoney(plan.total, plan.currency)} purchase</span>
              <span>{formatMoney(plan.remaining, plan.currency)} left</span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/70 p-3">
              <div>
                <p className="text-xs text-muted-foreground">Due {formatCalendarDate(plan.due)}</p>
                <strong>{formatMoney(plan.nextAmount, plan.currency)}</strong>
              </div>
              <Button variant="outline" size="sm" asChild>
                <Link
                  state={{ fromWallet: true }}
                  to={
                    plan.statementId
                      ? "/cards/" + card.id + "?statementId=" + plan.statementId
                      : plan.walletId
                        ? "/records?recordId=" + plan.walletId
                        : "/cards/" + card.id
                  }
                >
                  {plan.statementId ? "Review payment" : "View purchase"}
                </Link>
              </Button>
            </div>
          </article>
        ))}
      </div>
    </Card>
  );
}
