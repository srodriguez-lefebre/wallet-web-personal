import { isOpenDebt } from "@shared/debts";
import { selectDebtsByDueDate, type DebtDueWindow } from "@shared/planning";
import { Plus, Repeat2 } from "lucide-react";
import { useState } from "react";

import { DebtSummary } from "@/features/debts/DebtSummary";
import { DebtList, type DebtDialog } from "@/features/debts/DebtList";
import { DebtForm } from "@/features/debts/DebtForm";
import { DebtHistory } from "@/features/debts/DebtHistory";
import { RecurringForm } from "@/features/debts/RecurringForm";
import { DebtPayment } from "@/features/debts/DebtPayment";
import { useDebtArchive } from "@/features/debts/use-debt-archive";
import { useWallet } from "@/providers/wallet-provider";
import { useActionToast } from "@/lib/use-action-toast";
import { PageHeader } from "@/components/page/page-header";
import { ActionToast } from "@/components/ui/action-toast";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/form";

export function DebtsView() {
  const { dataset } = useWallet();
  const { toast, runAction } = useActionToast();
  const { archive, confirmationProps } = useDebtArchive(runAction);
  const [tab, setTab] = useState<"open" | "recurring" | "closed">("open");
  const [dueWindow, setDueWindow] = useState<DebtDueWindow>("all");
  const [dialog, open] = useState<DebtDialog | null>(null);
  const close = () => open(null);
  const active = dataset.debts.filter(isOpenDebt);
  const closed = dataset.debts.filter((d) => !isOpenDebt(d));
  const visible =
    tab === "recurring"
      ? dataset.recurringDebts
      : tab === "closed"
        ? closed
        : selectDebtsByDueDate(active, { window: dueWindow, asOf: new Date() });
  return (
    <div className="min-w-0">
      <ActionToast toast={toast} />
      <PageHeader
        title="Debts"
        description={"Visible balances · " + dataset.settings.primaryCurrency}
      >
        <Button variant="outline" onClick={() => open({ type: "recurring" })}>
          <Repeat2 size={16} />
          Recurring
        </Button>
        <Button onClick={() => open({ type: "debt" })}>
          <Plus size={16} />
          Debt
        </Button>
      </PageHeader>
      <DebtSummary />
      <div className="mt-5 flex flex-wrap gap-2 border-b">
        {(
          [
            ["open", "Open", active.length],
            ["recurring", "Recurring", dataset.recurringDebts.length],
            ["closed", "Closed", closed.length],
          ] as const
        ).map(([value, label, count]) => (
          <button
            type="button"
            key={value}
            aria-pressed={tab === value}
            onClick={() => setTab(value)}
            className={
              "border-b-2 px-2 py-3 text-sm font-medium sm:px-4 " +
              (tab === value
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground")
            }
          >
            {label} <span className="ml-0.5 text-xs">{count}</span>
          </button>
        ))}
      </div>
      {tab === "open" && (
        <div
          className="mt-4 flex flex-wrap gap-2"
          role="group"
          aria-label="Filter debts by due date"
        >
          {(
            [
              ["all", "All dates"],
              ["overdue", "Overdue"],
              ["next7", "Next 7 days"],
              ["next30", "Next 30 days"],
            ] as const
          ).map(([value, label]) => (
            <Button
              size="sm"
              key={value}
              variant={dueWindow === value ? "default" : "outline"}
              aria-pressed={dueWindow === value}
              onClick={() => setDueWindow(value)}
            >
              {label}
            </Button>
          ))}
        </div>
      )}
      <div className="mt-4">
        <DebtList items={visible} open={open} archive={archive} />
      </div>
      {dialog?.type === "debt" && (
        <DebtForm debt={dialog.debt} runAction={runAction} close={close} />
      )}
      {dialog?.type === "recurring" && (
        <RecurringForm rule={dialog.rule} runAction={runAction} close={close} />
      )}
      {dialog?.type === "payment" && (
        <DebtPayment debt={dialog.debt} full={dialog.full} runAction={runAction} close={close} />
      )}
      {dialog?.type === "history" && <DebtHistory debt={dialog.debt} close={close} />}
      {confirmationProps.open && <ConfirmDialog {...confirmationProps} />}
    </div>
  );
}
