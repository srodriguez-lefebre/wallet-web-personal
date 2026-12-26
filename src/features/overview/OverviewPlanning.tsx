import { calculateVisibleDebtSummary, isOpenDebt } from "@shared/debts";
import { debtDirectionLabels, goalStatusLabels } from "@shared/constants";
import { formatMoney } from "@shared/money";
import { Banknote, ChevronRight, Flag } from "lucide-react";
import { Link } from "react-router-dom";

import type { AccountBalance, GoalProgress, RecordFilters } from "@shared/types";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/form";
import { ActionToast } from "@/components/ui/action-toast";
import { Progress } from "@/components/ui/progress";
import { DebtNetBadge } from "@/components/wallet/debt-net-badge";
import { useConfirmDialog } from "@/hooks/use-confirm-dialog";
import { useActionToast } from "@/lib/use-action-toast";
import { walletMessages } from "@/lib/i18n";
import { readableForeground } from "@/lib/palette";
import { useWallet } from "@/providers/wallet-provider";

export function OverviewPlanning({
  balances,
  goals,
  onRecords,
}: {
  balances: AccountBalance[];
  goals: GoalProgress[];
  onRecords: (value: RecordFilters) => void;
}) {
  const { dataset, settleDebt } = useWallet();
  const debts = dataset.debts.filter((d) => d.isVisible && isOpenDebt(d) && d.status !== "paused");
  const visible = goals.filter((g) => g.goal.isVisible && g.goal.status !== "completed");
  const { confirm, confirmationProps } = useConfirmDialog();
  const { toast, runAction } = useActionToast();
  const debtSummary = calculateVisibleDebtSummary(dataset, new Date());
  async function settle(debt: (typeof debts)[number]) {
    if (!debt.accountId || debt.pendingAmount === undefined) return;
    const verb = debt.direction === "receivable" ? "Receive" : "Pay";
    const account = dataset.accounts.find((a) => a.id === debt.accountId);
    if (
      !(await confirm({
        title: verb + " full balance?",
        description: [debt.name, formatMoney(debt.pendingAmount, debt.currency), account?.name]
          .filter(Boolean)
          .join(" · "),
        confirmLabel: verb,
      }))
    )
      return;
    await runAction(() => settleDebt(debt), {
      singleFlight: "settle:" + debt.id,
      processing: "Settling debt…",
      success: "Debt settled",
      error: "Could not close debt",
    });
  }
  return (
    <div className="mt-4 grid min-w-0 items-start gap-4 xl:grid-cols-3">
      <ActionToast toast={toast} />
      {confirmationProps.open && <ConfirmDialog {...confirmationProps} />}
      <Card className="p-4 sm:p-5">
        <Link
          className="mb-2 flex items-center justify-between font-semibold hover:text-primary"
          to="/accounts"
        >
          Accounts
          <ChevronRight size={17} />
        </Link>
        <div className="divide-y">
          {balances.map(({ account, freeBalance, totalBalance, reserved, projectedBalance }) => (
            <button
              key={account.id}
              className="flex w-full flex-wrap items-center justify-between gap-2 py-3 text-left text-sm hover:text-primary"
              type="button"
              onClick={() => onRecords({ accountId: account.id, type: "all" })}
            >
              <span className="min-w-0 [overflow-wrap:anywhere]">
                <strong>{account.name}</strong>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  Total {formatMoney(totalBalance, account.currency)}
                  {reserved > 0 ? " · Reserved " + formatMoney(reserved, account.currency) : ""}
                  {projectedBalance != null && projectedBalance !== freeBalance
                    ? " · Projected " + formatMoney(projectedBalance, account.currency)
                    : ""}
                </span>
              </span>
              <span className="font-semibold tabular-nums">
                {formatMoney(freeBalance, account.currency)}
              </span>
            </button>
          ))}
        </div>
      </Card>
      <Card className="p-4 sm:p-5">
        <Link
          to="/goals"
          className="mb-2 flex items-center justify-between font-semibold hover:text-primary"
        >
          Goals
          <ChevronRight size={17} />
        </Link>
        {!visible.length && <p className="text-sm text-muted-foreground">No visible goals</p>}
        <div className="divide-y">
          {visible.map((item) => (
            <Link
              className="block py-3 text-sm hover:text-primary"
              key={item.goal.id}
              to={"/goals/" + item.goal.id}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className="grid size-8 shrink-0 place-items-center rounded-lg"
                    style={{
                      backgroundColor: item.goal.color,
                      color: readableForeground(item.goal.color),
                    }}
                  >
                    <Flag size={16} />
                  </span>
                  <strong className="truncate">{item.goal.name}</strong>
                </span>
                <span className="text-xs">
                  {item.hasMissingExchangeRate
                    ? walletMessages.missingExchangeRate
                    : formatMoney(item.remaining, item.goal.currency) + " left"}
                </span>
              </div>
              {!item.hasMissingExchangeRate && (
                <>
                  <Progress
                    className="my-2 h-1.5"
                    label={item.goal.name + " committed"}
                    value={item.percentage}
                    indicatorStyle={{ backgroundColor: item.goal.color }}
                  />
                  <p className="text-xs text-muted-foreground">
                    {goalStatusLabels[item.goal.status]} · Reserved{" "}
                    {formatMoney(item.reserved, item.goal.currency)} · Spent{" "}
                    {formatMoney(item.spent, item.goal.currency)}
                  </p>
                </>
              )}
            </Link>
          ))}
        </div>
      </Card>
      <Card className="p-4 sm:p-5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
          <Link to="/debts" className="flex items-center gap-2 font-semibold hover:text-primary">
            Debts
            <ChevronRight size={17} />
          </Link>
          {debts.length > 0 && (
            <DebtNetBadge summary={debtSummary} currency={dataset.settings.primaryCurrency} />
          )}
        </div>
        {!debts.length && <p className="text-sm text-muted-foreground">No active reminders</p>}
        <div className="divide-y">
          {debts.slice(0, 5).map((debt) => (
            <article key={debt.id} className="py-3 text-sm">
              <Link
                to="/debts"
                className="flex flex-wrap items-start justify-between gap-2 hover:text-primary"
              >
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <strong>{debt.name}</strong>
                  <p className="text-xs text-muted-foreground">
                    {debtDirectionLabels[debt.direction]} · {debt.counterpartyName}
                  </p>
                </div>
                <strong>
                  {debt.pendingAmount === undefined
                    ? "Amount pending"
                    : (debt.direction === "receivable" ? "+" : "−") +
                      formatMoney(debt.pendingAmount, debt.currency)}
                </strong>
              </Link>
              <div className="mt-2 flex flex-wrap justify-end gap-2">
                <Button variant="outline" size="sm" asChild>
                  <Link to="/debts">Partial</Link>
                </Button>
                <Button
                  size="sm"
                  disabled={debt.pendingAmount === undefined || !debt.accountId}
                  onClick={() => void settle(debt)}
                >
                  <Banknote size={15} />
                  {debt.direction === "receivable" ? "Receive" : "Pay"}
                </Button>
              </div>
            </article>
          ))}
        </div>
      </Card>
    </div>
  );
}
