import { formatMoney } from "@shared/money";
import { useState } from "react";

import { defaultAccountId, type DebtDialogProps } from "./debt-draft";

import type { Debt } from "@shared/types";

import {
  FormDialog,
  Field,
  AccountSelect,
  DateInput,
  MoneyInput,
  Textarea,
} from "@/components/ui/form";
import { useDraftFields } from "@/hooks/use-draft-fields";
import { useWallet } from "@/providers/wallet-provider";
import { localDateInput, dateInputToIso } from "@/lib/date-input";

export function DebtPayment({
  debt,
  full,
  runAction,
  close,
}: DebtDialogProps & { debt: Debt; full: boolean }) {
  const { dataset, recordDebtPayment, settleDebt } = useWallet();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, set] = useDraftFields(() => ({
    accountId: debt.accountId ?? defaultAccountId(dataset),
    amount: debt.pendingAmount?.toString() ?? "",
    equivalent: "",
    date: localDateInput(),
    note: "",
    remember: !debt.accountId,
  }));
  const account = dataset.accounts.find((a) => a.id === draft.accountId);
  const sameCurrency = account?.currency === debt.currency;
  const amount = Number(draft.amount);
  const valid =
    Number.isFinite(amount) &&
    amount > 0 &&
    debt.pendingAmount !== undefined &&
    amount <= debt.pendingAmount;
  const receive = debt.direction === "receivable";
  const quick =
    full && sameCurrency && account && account.id === debt.accountId && account.isActive;
  async function save() {
    if (!valid || !account?.isActive || !draft.date)
      return setError(
        "Select an active account, a date and an amount within the outstanding balance.",
      );
    const accountAmount = sameCurrency ? undefined : Number(draft.equivalent);
    if (accountAmount !== undefined && !(accountAmount > 0 && Number.isFinite(accountAmount)))
      return setError("Enter the equivalent amount on this account.");
    setBusy(true);
    const occurredAt = dateInputToIso(draft.date);
    const result = await runAction(
      () =>
        quick
          ? settleDebt(debt, occurredAt)
          : recordDebtPayment(debt.id, {
              amount,
              accountId: draft.accountId,
              occurredAt,
              accountAmount,
              note: draft.note.trim() || undefined,
              saveAccountToDebt: draft.remember,
            }),
      {
        singleFlight: "debt-payment:" + debt.id,
        processing: receive ? "Receiving payment…" : "Paying debt…",
        success: receive ? "Payment received" : "Debt paid",
        error: "Could not save payment",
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
      title={receive ? "Receive payment" : "Pay debt"}
      description={debt.name + " · " + debt.counterpartyName}
      onSubmit={save}
      busy={busy}
      saveLabel={receive ? "Receive" : "Pay"}
      error={error}
    >
      <div className="md:col-span-2 flex flex-wrap justify-between gap-2 rounded-xl bg-muted/70 p-4 text-sm">
        <div>
          <p>Outstanding</p>
          <strong>{formatMoney(debt.pendingAmount ?? 0, debt.currency)}</strong>
        </div>
        {valid && (
          <div className="text-right">
            <p>After payment</p>
            <strong aria-live="polite">
              {formatMoney((debt.pendingAmount ?? 0) - amount, debt.currency)}
            </strong>
          </div>
        )}
      </div>
      {debt.status === "paused" && (
        <p className="md:col-span-2 text-sm text-muted-foreground">
          Reminders are paused. This payment still creates a wallet record.
        </p>
      )}
      {quick ? (
        <p className="md:col-span-2 text-sm">
          Record {formatMoney(amount, debt.currency)} {receive ? "in" : "from"}{" "}
          <strong>{account.name}</strong> today and settle this debt?
        </p>
      ) : (
        <>
          <Field htmlFor="payment-amount" label={"Amount · " + debt.currency}>
            <MoneyInput
              id="payment-amount"
              readOnly={full}
              required
              value={draft.amount}
              onValueChange={set.amount}
            />
          </Field>
          <Field htmlFor="payment-date" label="Date">
            <DateInput
              id="payment-date"
              required
              value={draft.date}
              onChange={(e) => set.date(e.target.value)}
            />
          </Field>
          <Field htmlFor="payment-account" label="Account">
            <AccountSelect
              accounts={dataset.accounts}
              id="payment-account"
              value={draft.accountId}
              onValueChange={(id) => {
                set.accountId(id);
                set.equivalent("");
              }}
            />
          </Field>
          {account && (
            <Field
              htmlFor="payment-equivalent"
              label={"Account amount · " + account.currency}
              description={
                sameCurrency ? "Same currency as the debt." : "Amount posted to this account."
              }
            >
              <MoneyInput
                id="payment-equivalent"
                readOnly={sameCurrency}
                required={!sameCurrency}
                value={sameCurrency ? draft.amount : draft.equivalent}
                onValueChange={set.equivalent}
              />
            </Field>
          )}
          {account?.id !== debt.accountId && (
            <label className="md:col-span-2 flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={draft.remember}
                onChange={(e) => set.remember(e.target.checked)}
              />
              Use this account for future payments
            </label>
          )}
          <Field className="md:col-span-2" htmlFor="payment-note" label="Notes">
            <Textarea
              id="payment-note"
              rows={2}
              value={draft.note}
              onChange={(e) => set.note(e.target.value)}
            />
          </Field>
        </>
      )}
    </FormDialog>
  );
}
