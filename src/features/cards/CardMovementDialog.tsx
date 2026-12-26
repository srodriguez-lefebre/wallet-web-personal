import { currencySchema } from "@shared/schemas";
import { scaleMoney } from "@shared/money";
import { useId, useState } from "react";

import type { CreditCard, CreditCardRecord, CurrencyCode } from "@shared/types";
import type { useActionToast } from "@/lib/use-action-toast";

import { useDraftFields } from "@/hooks/use-draft-fields";
import { useWallet } from "@/providers/wallet-provider";
import {
  FormDialog,
  Field,
  MoneyInput,
  NativeSelect,
  Input,
  DateInput,
  CategoryField,
  Textarea,
} from "@/components/ui/form";
import { dateInputToIso, localDateInput } from "@/lib/date-input";

type Props = {
  card: CreditCard;
  original?: CreditCardRecord;
  locked: boolean;
  close: () => void;
  runAction: ReturnType<typeof useActionToast>["runAction"];
};
export function CardMovementDialog({ card, original, locked, close, runAction }: Props) {
  const { dataset, addCreditCardRecord, updateCreditCardRecord } = useWallet();
  const id = useId();
  const [fields, set] = useDraftFields(() => ({
    amount: original ? String(original.amount) : "",
    currency: original?.currency ?? card.limitCurrency,
    rate: String(original?.exchangeRateToLimitCurrency ?? 1),
    date: localDateInput(original?.occurredAt),
    category: original?.categoryId ?? "",
    name: original?.counterpartyName ?? "",
    note: original?.note ?? "",
    bank: original?.accountId ?? "",
    bankAmount: String(original?.accountAmount ?? ""),
  }));
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const bank = dataset.accounts.find((a) => a.id === fields.bank);
  const same = fields.currency === card.limitCurrency;
  const rate = same ? 1 : Number(fields.rate);
  const amount = Number(fields.amount);
  const inLimit =
    original &&
    amount === original.amount &&
    fields.currency === original.currency &&
    rate === original.exchangeRateToLimitCurrency
      ? original.amountInLimitCurrency
      : scaleMoney(amount, rate);
  const fixed =
    bank?.currency === fields.currency
      ? amount
      : bank?.currency === card.limitCurrency
        ? inLimit
        : undefined;
  const bankAmount = fixed ?? Number(fields.bankAmount);
  const valid =
    !!fields.category &&
    amount > 0 &&
    rate > 0 &&
    !!fields.date &&
    (!fields.bank || bankAmount > 0);
  async function save() {
    if (!valid || busy) return;
    const payload = {
      kind: original?.kind ?? ("purchase" as const),
      originalRecordId: original?.originalRecordId,
      amount,
      currency: fields.currency,
      amountInLimitCurrency: inLimit,
      exchangeRateToLimitCurrency: rate,
      categoryId: fields.category,
      counterpartyName: fields.name.trim() || undefined,
      note: fields.note.trim() || undefined,
      accountId: fields.bank || undefined,
      accountAmount: fields.bank ? bankAmount : undefined,
      accountImpactAtCreation: !!fields.bank,
      occurredAt:
        original && fields.date === localDateInput(original.occurredAt)
          ? original.occurredAt
          : dateInputToIso(fields.date),
    };
    const metadata = {
      categoryId: fields.category,
      counterpartyName: payload.counterpartyName ?? null,
      note: payload.note ?? null,
    };
    setBusy(true);
    setError("");
    const result = await runAction(
      () =>
        original
          ? updateCreditCardRecord(
              card.id,
              original.id,
              locked
                ? metadata
                : {
                    ...payload,
                    ...metadata,
                    accountId: payload.accountId ?? null,
                    accountAmount: payload.accountAmount ?? null,
                  },
            )
          : addCreditCardRecord(card.id, payload),
      {
        singleFlight: "save-card-movement",
        processing: "Saving movement…",
        success: "Movement saved",
        error: "Could not save movement",
      },
    );
    setBusy(false);
    if (result.ok) close();
    else setError(result.error.message);
  }
  return (
    <FormDialog
      open
      title={original ? "Edit card movement" : "New card-only movement"}
      description={
        locked
          ? "Payment or refund history locks amounts and dates. Use a refund to correct the charge."
          : "Card-only movements stay outside Records. Choose a bank account to reserve the purchase amount."
      }
      saveLabel="Save movement"
      onOpenChange={close}
      onSubmit={save}
      canSubmit={valid}
      error={error}
      busy={busy}
    >
      <Field label="Amount" htmlFor={id + "-amount"}>
        <MoneyInput
          id={id + "-amount"}
          value={fields.amount}
          onValueChange={set.amount}
          disabled={locked}
        />
      </Field>
      <Field label="Currency" htmlFor={id + "-currency"}>
        <NativeSelect
          id={id + "-currency"}
          value={fields.currency}
          disabled={locked}
          onChange={(e) => {
            set.currency(e.target.value as CurrencyCode);
            set.rate("");
            set.bankAmount("");
          }}
        >
          {currencySchema.options.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </NativeSelect>
      </Field>
      {!same && (
        <Field label={"Exchange rate to " + card.limitCurrency} htmlFor={id + "-rate"}>
          <Input
            id={id + "-rate"}
            value={fields.rate}
            disabled={locked}
            inputMode="decimal"
            onChange={(e) => set.rate(e.target.value)}
          />
        </Field>
      )}
      <Field label="Date" htmlFor={id + "-date"}>
        <DateInput
          id={id + "-date"}
          value={fields.date}
          disabled={locked}
          onChange={(e) => set.date(e.target.value)}
        />
      </Field>
      <CategoryField
        kind="expense"
        categories={dataset.categories}
        value={fields.category}
        onChange={set.category}
      />
      <Field label="Counterparty" htmlFor={id + "-name"}>
        <Input id={id + "-name"} value={fields.name} onChange={(e) => set.name(e.target.value)} />
      </Field>
      <Field label="Reserve from account" htmlFor={id + "-account"}>
        <NativeSelect
          id={id + "-account"}
          value={fields.bank}
          disabled={locked || original?.kind === "refund"}
          onChange={(e) => {
            set.bank(e.target.value);
            set.bankAmount("");
          }}
        >
          <option value="">Card only</option>
          {dataset.accounts
            .filter((a) => (a.isActive && a.isVisible) || a.id === fields.bank)
            .map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} · {a.currency}
              </option>
            ))}
        </NativeSelect>
      </Field>
      {bank && (
        <Field label={"Account amount · " + bank.currency} htmlFor={id + "-bankAmount"}>
          <MoneyInput
            id={id + "-bankAmount"}
            disabled={locked || fixed !== undefined || original?.kind === "refund"}
            value={fixed === undefined ? fields.bankAmount : String(fixed)}
            onValueChange={set.bankAmount}
          />
        </Field>
      )}
      <Field label="Notes" className="md:col-span-2" htmlFor={id + "-notes"}>
        <Textarea
          id={id + "-notes"}
          value={fields.note}
          onChange={(e) => set.note(e.target.value)}
        />
      </Field>
    </FormDialog>
  );
}
