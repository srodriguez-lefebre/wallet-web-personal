import { debtDirectionLabels } from "@shared/constants";
import { isOpenDebt } from "@shared/debts";
import { formatMoney } from "@shared/money";
import { debtDueState } from "@shared/planning";
import { Archive, History, Pencil } from "lucide-react";

import type { Debt, RecurringDebt } from "@shared/types";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { useWallet } from "@/providers/wallet-provider";

export type DebtDialog =
  | { type: "debt"; debt?: Debt }
  | { type: "recurring"; rule?: RecurringDebt }
  | { type: "payment"; debt: Debt; full: boolean }
  | { type: "history"; debt: Debt };
type DebtActions = {
  open: (dialog: DebtDialog) => void;
  archive: (item: Debt | RecurringDebt) => Promise<void>;
};
function Due({ debt }: { debt: Debt }) {
  const due = debtDueState(debt, new Date());
  if (due.kind === "settled") return <Badge variant="success">Settled</Badge>;
  if (debt.status === "paused") return <Badge variant="muted">Reminders paused</Badge>;
  if (due.kind === "undated") return <Badge variant="muted">No due date</Badge>;
  if (due.kind === "overdue")
    return <Badge variant="danger">Overdue {Math.abs(due.days ?? 0)}d</Badge>;
  if (due.kind === "today") return <Badge variant="info">Due today</Badge>;
  return <Badge variant={(due.days ?? 8) <= 7 ? "info" : "muted"}>Due in {due.days}d</Badge>;
}

export function DebtList({
  items,
  open,
  archive,
}: DebtActions & { items: (Debt | RecurringDebt)[] }) {
  const { dataset, debtRecordCounts } = useWallet();
  if (!items.length)
    return (
      <div className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">
        No debts in this view.
      </div>
    );
  return (
    <div className="grid min-w-0 items-start gap-4 xl:grid-cols-2">
      {items.map((item) => {
        const recurring = "dayOfMonth" in item;
        const amount = recurring ? item.amount : item.pendingAmount;
        const category = dataset.categories.find((c) => c.id === item.categoryId);
        const account = dataset.accounts.find((a) => a.id === item.accountId);
        return (
          <Card key={item.id} className="min-w-0 space-y-4 p-4 sm:p-5">
            <div className="flex flex-wrap gap-2">
              <Badge variant={item.direction === "payable" ? "danger" : "success"}>
                {debtDirectionLabels[item.direction]}
              </Badge>
              {recurring ? (
                <Badge variant={item.isActive ? "info" : "muted"}>
                  {item.isActive ? "Monthly" : "Paused"} · Day {item.dayOfMonth}
                </Badge>
              ) : (
                <>
                  <Due debt={item} />
                  {!item.isVisible && <Badge variant="muted">Hidden</Badge>}
                </>
              )}
            </div>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <h3 className="font-semibold">{item.name}</h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  {[item.counterpartyName, category?.name, account?.name]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {item.note && <p className="mt-1 text-xs text-muted-foreground">{item.note}</p>}
              </div>
              <div className="sm:text-right">
                <strong className="text-lg tabular-nums">
                  {amount === undefined ? "Amount pending" : formatMoney(amount, item.currency)}
                </strong>
                {!recurring && item.originalAmount !== undefined && (
                  <p className="text-xs text-muted-foreground">
                    of {formatMoney(item.originalAmount, item.currency)}
                  </p>
                )}
              </div>
            </div>
            {!recurring && item.originalAmount !== undefined && amount !== undefined && (
              <Progress
                label={item.name + " paid"}
                value={100 * (1 - amount / item.originalAmount)}
                indicatorClassName="bg-emerald-600"
              />
            )}
            <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
              {!recurring && (
                <>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="mr-auto"
                    onClick={() => open({ type: "history", debt: item })}
                  >
                    <History size={15} />
                    History · {debtRecordCounts[item.id] ?? 0}
                  </Button>
                  {isOpenDebt(item) && (
                    <>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={amount === undefined}
                        onClick={() => open({ type: "payment", debt: item, full: false })}
                      >
                        Partial
                      </Button>
                      <Button
                        size="sm"
                        disabled={amount === undefined}
                        onClick={() => open({ type: "payment", debt: item, full: true })}
                      >
                        {item.direction === "payable" ? "Pay" : "Receive"}
                      </Button>
                    </>
                  )}
                </>
              )}
              <Button
                variant="outline"
                size="icon"
                aria-label={recurring ? "Edit recurring debt" : "Edit debt"}
                onClick={() =>
                  open(recurring ? { type: "recurring", rule: item } : { type: "debt", debt: item })
                }
              >
                <Pencil size={15} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={recurring ? "Archive recurring debt" : "Archive debt"}
                onClick={() => void archive(item)}
              >
                <Archive size={16} />
              </Button>
            </div>
          </Card>
        );
      })}
    </div>
  );
}
