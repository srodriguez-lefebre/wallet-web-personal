import { formatMoney } from "@shared/money";
import { Archive, CalendarRange, Undo2 } from "lucide-react";
import { useNavigate } from "react-router-dom";

import type { InstallmentPlan } from "@shared/types";

import { useActionToast } from "@/lib/use-action-toast";
import { useConfirmDialog } from "@/hooks/use-confirm-dialog";
import { useWallet } from "@/providers/wallet-provider";
import { ActionToast } from "@/components/ui/action-toast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { ConfirmDialog } from "@/components/ui/form";
import { PageHeader } from "@/components/page/page-header";
import { ManualPlanForm } from "@/features/plans/ManualPlanForm";

export function PlansView() {
  const {
    dataset,
    updateInstallmentPlan,
    deleteInstallmentPlan,
    clearRecordFilters,
    setRecordFilters,
    setAllPeriod,
  } = useWallet();
  const { toast, runAction } = useActionToast();
  const { confirm, confirmationProps } = useConfirmDialog();
  const navigate = useNavigate();
  async function archive(plan: InstallmentPlan) {
    if (
      !(await confirm({
        title: "Archive manual plan?",
        description:
          plan.name +
          " · " +
          plan.installmentsPaid +
          "/" +
          plan.installmentsTotal +
          " paid. Your records and card balances stay unchanged. Restore this plan in Settings → Archive.",
        confirmLabel: "Archive",
      }))
    )
      return;
    await runAction(() => deleteInstallmentPlan(plan.id), {
      singleFlight: "plan:" + plan.id,
      processing: "Archiving…",
      success: "Plan archived",
      error: "Could not archive plan",
    });
  }
  function step(plan: InstallmentPlan, change: number) {
    void runAction(
      () => updateInstallmentPlan(plan.id, { installmentsPaid: plan.installmentsPaid + change }),
      {
        singleFlight: "plan:" + plan.id,
        processing: "Saving progress…",
        success: "Progress saved",
        error: "Could not save progress",
      },
    );
  }
  function records(plan: InstallmentPlan) {
    clearRecordFilters();
    setAllPeriod();
    setRecordFilters({ accountId: plan.accountId, categoryId: plan.categoryId });
    void navigate("/records");
  }
  return (
    <div className="min-w-0">
      <ActionToast toast={toast} />
      {confirmationProps.open && <ConfirmDialog {...confirmationProps} />}
      <PageHeader
        title="Manual plans"
        description="Track payments by hand. Marking a payment here leaves your records, accounts and card balances unchanged."
      >
        <Button variant="outline" onClick={() => void navigate("/cards")}>
          <CalendarRange size={16} />
          Card installments
        </Button>
      </PageHeader>
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          {!dataset.installmentPlans.length && (
            <Card className="p-5">
              <h2 className="font-semibold">No manual plans yet</h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                For a credit purchase, open Records and use the calendar beside Payment type. The
                card will track those installments automatically.
              </p>
            </Card>
          )}
          {dataset.installmentPlans.map((plan) => {
            const account = dataset.accounts.find((a) => a.id === plan.accountId);
            const category = dataset.categories.find((c) => c.id === plan.categoryId);
            const complete = plan.installmentsPaid === plan.installmentsTotal;
            return (
              <Card className="min-w-0 space-y-4 p-4 sm:p-5" key={plan.id}>
                <div className="flex flex-wrap justify-between gap-3">
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <h2 className="font-semibold">{plan.name}</h2>
                    <p className="text-xs text-muted-foreground">
                      {account?.name ?? "Archived account"} ·{" "}
                      {category?.name ?? "Archived category"}
                    </p>
                  </div>
                  <strong>
                    {plan.installmentsPaid}/{plan.installmentsTotal} paid
                  </strong>
                </div>
                <Progress
                  label={plan.name + " paid"}
                  value={(100 * plan.installmentsPaid) / plan.installmentsTotal}
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span>Total {formatMoney(plan.totalAmount, plan.currency)}</span>
                  {account && category && (
                    <Button variant="ghost" size="sm" onClick={() => records(plan)}>
                      Account &amp; category records
                    </Button>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
                  <Button
                    size="icon"
                    variant="ghost"
                    className="mr-auto"
                    aria-label={"Archive " + plan.name}
                    onClick={() => void archive(plan)}
                  >
                    <Archive size={16} />
                  </Button>
                  {plan.installmentsPaid > 0 && (
                    <Button size="sm" variant="outline" onClick={() => step(plan, -1)}>
                      <Undo2 size={15} />
                      Undo
                    </Button>
                  )}
                  <Button size="sm" disabled={complete} onClick={() => step(plan, 1)}>
                    {complete ? "Completed" : "Mark paid"}
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
        <ManualPlanForm runAction={runAction} />
      </div>
    </div>
  );
}
