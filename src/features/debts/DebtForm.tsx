import { formatMoney } from "@shared/money";
import { useState } from "react";

import { cleanFields, debtFields, type DebtDialogProps } from "./debt-draft";
import { DebtInputs } from "./DebtFields";

import type { Debt } from "@shared/types";

import { DateInput, Field, FormDialog, Input, MoneyInput } from "@/components/ui/form";
import { useDraftFields } from "@/hooks/use-draft-fields";
import { useWallet } from "@/providers/wallet-provider";
import { localDateInput, dateInputToIso } from "@/lib/date-input";

export function DebtForm({ debt, close, runAction }: DebtDialogProps & { debt?: Debt }) {
  const { dataset, debtRecordCounts, archivedDebtRecordCounts, addDebt, updateDebt } = useWallet();
  const locked = !!debt && !!(debtRecordCounts[debt.id] || archivedDebtRecordCounts?.[debt.id]);
  const [form, change] = useState(() => debtFields(dataset, debt));
  const [draft, set] = useDraftFields(() => ({
    original: debt?.originalAmount?.toString() ?? "",
    pending: debt?.pendingAmount?.toString() ?? "",
    dueAt: debt?.dueAt ? localDateInput(debt.dueAt) : "",
    visible: debt?.isVisible ?? true,
    paused: debt?.status === "paused",
    reason: "",
  }));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const original = Number(draft.original);
  const pending = draft.pending === "" ? original : Number(draft.pending);
  const adjusting = !!debt && (debt.originalAmount !== original || debt.pendingAmount !== pending);
  const valid = Number.isFinite(original) && original > 0 && pending >= 0 && pending <= original;
  const reasonNeeded = adjusting && locked;
  async function save() {
    const fields = cleanFields(form, debt);
    if (!fields) return setError("Enter a name, counterparty, category and start date.");
    if (!valid)
      return setError(
        "Enter a positive original amount and a balance between zero and that amount.",
      );
    if (reasonNeeded && !draft.reason.trim())
      return setError("Enter the reason for this balance adjustment.");
    const dueAt = draft.dueAt
      ? debt?.dueAt && draft.dueAt === localDateInput(debt.dueAt)
        ? debt.dueAt
        : dateInputToIso(draft.dueAt)
      : undefined;
    const status: Debt["status"] = pending === 0 ? "paid" : draft.paused ? "paused" : "active";
    const data = { ...fields, dueAt, isVisible: draft.visible };
    setBusy(true);
    const result = await runAction(
      async () => {
        if (debt)
          await updateDebt(debt.id, {
            ...data,
            accountId: fields.accountId ?? null,
            dueAt: dueAt ?? null,
            note: fields.note ?? null,
            ...(adjusting || status !== debt.status ? { status } : {}),
            ...(adjusting
              ? {
                  originalAmount: original,
                  pendingAmount: pending,
                  expectedPendingAmount: debt.pendingAmount ?? null,
                  adjustmentReason: draft.reason.trim() || undefined,
                }
              : {}),
          });
        else await addDebt({ ...data, status, originalAmount: original, pendingAmount: pending });
      },
      {
        singleFlight: "save-debt",
        processing: "Saving debt…",
        success: debt ? "Debt saved" : "Debt created",
        error: "Could not save debt",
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
      title={debt ? "Edit debt" : "Create debt"}
      description={
        debt
          ? "Use a payment to move money. A balance correction changes only this debt."
          : "Set the opening balance. Payments will create linked records."
      }
      saveLabel={adjusting ? "Save adjustment" : debt ? "Save debt" : "Create debt"}
      busy={busy}
      error={error}
      onSubmit={save}
    >
      <DebtInputs form={form} onChange={change} locked={locked}>
        <Field htmlFor="debt-amount" label="Original amount">
          <MoneyInput
            id="debt-amount"
            required
            value={draft.original}
            onValueChange={set.original}
          />
        </Field>
        <Field
          htmlFor="debt-pending"
          label={debt ? "Outstanding balance" : "Opening balance"}
          description="Leave blank for the full amount."
        >
          <MoneyInput
            id="debt-pending"
            placeholder={draft.original || "0"}
            value={draft.pending}
            onValueChange={set.pending}
          />
        </Field>
        {debt && adjusting && valid && (
          <div className="md:col-span-2 grid gap-3 rounded-xl bg-muted/80 p-3">
            <p className="text-sm font-semibold" aria-live="polite">
              Balance ·{" "}
              {debt.pendingAmount === undefined
                ? "Unknown"
                : formatMoney(debt.pendingAmount, debt.currency)}{" "}
              → {formatMoney(pending, form.currency)}
            </p>
            <Field
              label={reasonNeeded ? "Reason for adjustment" : "Reason for adjustment (optional)"}
              htmlFor="debt-reason"
              description="The date, reason and both amounts will be kept in the history."
            >
              <Input
                id="debt-reason"
                required={reasonNeeded}
                maxLength={300}
                value={draft.reason}
                onChange={(e) => set.reason(e.target.value)}
              />
            </Field>
          </div>
        )}
      </DebtInputs>
      <Field htmlFor="debt-due" label="Due date (optional)">
        <DateInput id="debt-due" value={draft.dueAt} onChange={(e) => set.dueAt(e.target.value)} />
      </Field>
      <div className="grid gap-2 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={draft.visible}
            onChange={(e) => set.visible(e.target.checked)}
          />
          Show on Overview
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            disabled={valid && pending === 0}
            checked={draft.paused}
            onChange={(e) => set.paused(e.target.checked)}
          />
          Pause reminders
        </label>
        <p className="text-xs text-muted-foreground">
          Paused debts still accept payments and count toward totals.
        </p>
      </div>
    </FormDialog>
  );
}
