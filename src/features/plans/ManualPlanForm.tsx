import { useState, type FormEvent } from "react";
import { Plus } from "lucide-react";

import type { useActionToast } from "@/lib/use-action-toast";

import { useWallet } from "@/providers/wallet-provider";
import { useDraftFields } from "@/hooks/use-draft-fields";
import { Field, Input, MoneyInput, NativeSelect, CategoryField } from "@/components/ui/form";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { finishAction } from "@/lib/async-event";

export function ManualPlanForm({
  runAction,
}: {
  runAction: ReturnType<typeof useActionToast>["runAction"];
}) {
  const { dataset, addInstallmentPlan } = useWallet();
  const accounts = dataset.accounts.filter((a) => a.isVisible && a.isActive);
  const [draft, set] = useDraftFields(() => ({
    name: "",
    amount: "",
    count: "",
    accountId: accounts.find((a) => a.id === dataset.settings.primaryAccountId)?.id ?? "",
    categoryId: "",
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const account = accounts.find((a) => a.id === draft.accountId);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const totalAmount = Number(draft.amount),
      installmentsTotal = Number(draft.count);
    if (
      !account ||
      !draft.categoryId ||
      !draft.name.trim() ||
      !(totalAmount > 0) ||
      !Number.isFinite(totalAmount) ||
      !Number.isSafeInteger(installmentsTotal) ||
      installmentsTotal < 1
    )
      return setError(
        "Enter a name, total and whole number of payments. Choose the account and category.",
      );
    setBusy(true);
    setError("");
    const result = await runAction(
      () =>
        addInstallmentPlan({
          name: draft.name.trim(),
          totalAmount,
          currency: account.currency,
          installmentsTotal,
          installmentsPaid: 0,
          accountId: account.id,
          categoryId: draft.categoryId,
        }),
      {
        singleFlight: "create-installment",
        processing: "Saving manual plan…",
        success: "Manual plan created",
        error: "Could not create installment",
      },
    );
    setBusy(false);
    if (result.ok) {
      set.name("");
      set.amount("");
      set.count("");
      set.categoryId("");
    } else setError(result.error.message);
  }
  return (
    <Card className="min-w-0 p-4 sm:p-5">
      <h2 className="font-semibold">New manual plan</h2>
      <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={(e) => finishAction(submit(e))}>
        <fieldset className="contents" disabled={busy}>
          <Field className="sm:col-span-2" label="Name" htmlFor="plan-name">
            <Input
              id="plan-name"
              required
              placeholder="Installment plan"
              value={draft.name}
              onChange={(e) => set.name(e.target.value)}
            />
          </Field>
          <Field className="sm:col-span-2" label="Account" htmlFor="plan-account">
            <NativeSelect
              id="plan-account"
              required
              value={draft.accountId}
              onChange={(e) => set.accountId(e.target.value)}
            >
              <option value="">Choose an account</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {a.currency}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <CategoryField
            className="sm:col-span-2"
            kind="expense"
            label="Category"
            categories={dataset.categories}
            value={draft.categoryId}
            onChange={set.categoryId}
          />
          <Field label={"Total" + (account ? " · " + account.currency : "")} htmlFor="plan-total">
            <MoneyInput
              id="plan-total"
              placeholder="Total"
              required
              value={draft.amount}
              onValueChange={set.amount}
            />
          </Field>
          <Field label="Payments" htmlFor="plan-count">
            <Input
              id="plan-count"
              type="number"
              min={1}
              step={1}
              required
              placeholder="Count"
              value={draft.count}
              onChange={(e) => set.count(e.target.value)}
            />
          </Field>
          {error && (
            <p role="alert" className="text-sm text-destructive sm:col-span-2">
              {error}
            </p>
          )}
          <Button type="submit" className="sm:col-span-2">
            <Plus size={16} />
            Create plan
          </Button>
        </fieldset>
      </form>
    </Card>
  );
}
