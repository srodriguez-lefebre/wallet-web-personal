import { type FormEvent } from "react";
import { WalletCards, Plus, Archive } from "lucide-react";
import { formatMoney } from "@shared/money";

import type { RunSettingAction } from "./actions";

import { useWallet } from "@/providers/wallet-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { finishAction } from "@/lib/async-event";
import { useDraftFields } from "@/hooks/use-draft-fields";
import { useConfirmDialog } from "@/hooks/use-confirm-dialog";
import { CategoryCombobox } from "@/components/ui/form/category-combobox";
import { MoneyInput, Input, ConfirmDialog } from "@/components/ui/form";
export function BudgetPanel({
  runSettingAction,
  busy,
}: {
  runSettingAction: RunSettingAction;
  busy: boolean;
}) {
  const { dataset, updateBudget, addBudget, deleteBudget } = useWallet();
  const { primaryCurrency } = dataset.settings;
  const { confirm, confirmationProps } = useConfirmDialog();
  async function archiveBudget(id: string, name: string) {
    if (
      !(await confirm({
        title: "Archive budget?",
        description:
          name +
          " will leave your budget reports. Past records will be kept. Restore it in Settings → Archive.",
        confirmLabel: "Archive budget",
      }))
    )
      return;
    await runSettingAction(() => deleteBudget(id), {
      processing: "Archiving…",
      success: "Budget archived",
      error: "Could not archive budget",
    });
  }
  const [
    { newBudgetName, newBudgetLimit, newBudgetCategoryId },
    {
      newBudgetName: setNewBudgetName,
      newBudgetLimit: setNewBudgetLimit,
      newBudgetCategoryId: setNewBudgetCategoryId,
    },
  ] = useDraftFields(() => ({ newBudgetName: "", newBudgetLimit: "", newBudgetCategoryId: "" }));
  async function handleAddBudget(event: FormEvent) {
    event.preventDefault();
    const limitAmount = Number(newBudgetLimit);
    if (!newBudgetName.trim() || !Number.isFinite(limitAmount) || limitAmount <= 0) return;
    if (
      !(await runSettingAction(
        () =>
          addBudget({
            name: newBudgetName.trim(),
            limitAmount,
            currency: primaryCurrency,
            period: "monthly",
            categoryId: newBudgetCategoryId || undefined,
            color: "#F59E0B",
            isActive: true,
          }),
        {
          singleFlight: "budget-create",
          processing: "Creating budget...",
          success: "Budget created",
          error: "Could not create budget",
        },
      ))
    )
      return;
    setNewBudgetName("");
    setNewBudgetLimit("");
    setNewBudgetCategoryId("");
  }

  return (
    <>
      {" "}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <WalletCards className="h-4 w-4" />
            Budgets
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            className="grid gap-2 sm:grid-cols-2"
            onSubmit={(event) => {
              finishAction(handleAddBudget(event));
            }}
          >
            <fieldset disabled={busy} className="contents">
              <Input
                value={newBudgetName}
                onChange={(event) => setNewBudgetName(event.target.value)}
                aria-label="Monthly budget"
                placeholder="Monthly budget"
                required
              />
              <MoneyInput
                required
                aria-label="Limit"
                placeholder={"Limit · " + primaryCurrency}
                value={newBudgetLimit}
                onValueChange={setNewBudgetLimit}
              />
              <CategoryCombobox
                label="Budget category"
                kind="expense"
                enableCreation
                categories={dataset.categories}
                value={newBudgetCategoryId}
                onChange={setNewBudgetCategoryId}
                allowEmpty
                emptyLabel="All categories"
              />
              <Button
                type="submit"
                disabled={!newBudgetName.trim() || !(Number(newBudgetLimit) > 0)}
              >
                <Plus className="h-4 w-4" />
                Add
              </Button>
            </fieldset>
          </form>
          <div className="space-y-2">
            {dataset.budgets.map((budget) => (
              <div
                key={budget.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3"
              >
                <div>
                  <p className="font-medium">{budget.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {formatMoney(budget.limitAmount, budget.currency)} ·{" "}
                    {budget.isActive ? "Active" : "Paused"}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    onClick={() =>
                      void runSettingAction(
                        () =>
                          updateBudget(budget.id, {
                            isActive: !budget.isActive,
                          }),
                        {
                          processing: "Updating budget...",
                          success: "Budget updated",
                          error: "Could not update budget",
                        },
                      ).catch(() => undefined)
                    }
                  >
                    {budget.isActive ? "Pause" : "Activate"}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Archive ${budget.name}`}
                    onClick={() => void archiveBudget(budget.id, budget.name)}
                  >
                    <Archive className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
      {confirmationProps.open && <ConfirmDialog {...confirmationProps} />}
    </>
  );
}
