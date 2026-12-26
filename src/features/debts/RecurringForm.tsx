import { useState } from "react";

import { cleanFields, debtFields, type DebtDialogProps } from "./debt-draft";
import { DebtInputs } from "./DebtFields";

import type { RecurringDebt } from "@shared/types";

import { Field, FormDialog, Input, MoneyInput } from "@/components/ui/form";
import { useDraftFields } from "@/hooks/use-draft-fields";
import { useWallet } from "@/providers/wallet-provider";
export function RecurringForm({
  rule,
  close,
  runAction,
}: DebtDialogProps & { rule?: RecurringDebt }) {
  const { dataset, addRecurringDebt, updateRecurringDebt } = useWallet();
  const [form, change] = useState(() => debtFields(dataset, rule));
  const [draft, set] = useDraftFields(() => ({
    amount: rule?.amount?.toString() ?? "",
    day: rule?.dayOfMonth.toString() ?? "3",
    active: rule?.isActive ?? true,
  }));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    const fields = cleanFields(form, rule);
    if (!fields) return setError("Enter a name, counterparty, category and start date.");
    const dayOfMonth = Number(draft.day);
    const amount = draft.amount === "" ? undefined : Number(draft.amount);
    if (
      !Number.isInteger(dayOfMonth) ||
      dayOfMonth < 1 ||
      dayOfMonth > 31 ||
      (amount !== undefined && !(amount > 0 && Number.isFinite(amount)))
    )
      return setError("Use a day between 1 and 31. Enter a positive amount or leave it blank.");
    const payload = { ...fields, dayOfMonth, amount, isActive: draft.active };
    setBusy(true);
    const result = await runAction(
      async () => {
        if (rule)
          await updateRecurringDebt(rule.id, {
            ...payload,
            accountId: fields.accountId ?? null,
            amount: amount ?? null,
            note: fields.note ?? null,
          });
        else await addRecurringDebt(payload);
      },
      {
        singleFlight: "save-recurring-debt",
        processing: "Saving recurring debt…",
        success: "Recurring debt saved",
        error: "Could not save recurring debt",
      },
    );
    setBusy(false);
    if (result.ok) close();
    else setError(result.error.message);
  }
  return (
    <FormDialog
      open
      onOpenChange={close}
      className="max-w-2xl"
      title={rule ? "Edit recurring debt" : "Create recurring debt"}
      description="Active rules create one debt each month. Existing debts stay unchanged."
      saveLabel="Save recurring debt"
      busy={busy}
      error={error}
      onSubmit={save}
    >
      <DebtInputs form={form} onChange={change}>
        <Field htmlFor="recurring-amount" label="Monthly amount (optional)">
          <MoneyInput
            id="recurring-amount"
            placeholder="Amount pending"
            value={draft.amount}
            onValueChange={set.amount}
          />
        </Field>
        <Field htmlFor="recurring-day" label="Day of month">
          <Input
            id="recurring-day"
            type="number"
            required
            min={1}
            max={31}
            value={draft.day}
            onChange={(e) => set.day(e.target.value)}
          />
        </Field>
      </DebtInputs>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={draft.active}
          onChange={(e) => set.active(e.target.checked)}
        />
        Active
      </label>
    </FormDialog>
  );
}
