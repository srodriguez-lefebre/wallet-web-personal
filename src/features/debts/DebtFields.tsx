import { categoryMatchesKind } from "@shared/categories";
import { debtDirectionLabels } from "@shared/constants";

import type { DebtFields } from "./debt-draft";
import type { DebtDirection } from "@shared/types";
import type { ReactNode } from "react";

import {
  Field,
  Input,
  CurrencySelect,
  AccountSelect,
  CategoryField,
  SegmentedControl,
  DateInput,
  Textarea,
} from "@/components/ui/form";
import { useWallet } from "@/providers/wallet-provider";

export function DebtInputs({
  form,
  onChange,
  locked = false,
  children,
}: {
  form: DebtFields;
  onChange: (value: DebtFields) => void;
  locked?: boolean;
  children: ReactNode;
}) {
  const { dataset } = useWallet();
  const patch = (changes: Partial<DebtFields>) => onChange({ ...form, ...changes });
  function selectDirection(direction: DebtDirection) {
    const category = dataset.categories.find((c) => c.id === form.categoryId);
    const keep =
      category && categoryMatchesKind(category, direction === "receivable" ? "income" : "expense");
    patch({ direction, categoryId: keep ? form.categoryId : "" });
  }
  return (
    <>
      <div className="md:col-span-2">
        <SegmentedControl
          label="Direction"
          value={form.direction}
          onValueChange={selectDirection}
          options={(["receivable", "payable"] as const).map((value) => ({
            value,
            label: debtDirectionLabels[value],
            disabled: locked,
          }))}
        />
        {locked && (
          <p className="mt-2 text-xs text-muted-foreground">
            Payment history locks the direction and currency.
          </p>
        )}
      </div>
      <Field htmlFor="debt-name" label="Name">
        <Input
          required
          id="debt-name"
          value={form.name}
          onChange={(e) => patch({ name: e.target.value })}
        />
      </Field>
      <Field htmlFor="debt-counterparty" label="Counterparty">
        <Input
          required
          id="debt-counterparty"
          value={form.counterpartyName}
          onChange={(e) => patch({ counterpartyName: e.target.value })}
        />
      </Field>
      <Field htmlFor="debt-currency" label="Currency">
        <CurrencySelect
          id="debt-currency"
          disabled={locked}
          value={form.currency}
          onValueChange={(currency) => patch({ currency })}
        />
      </Field>
      <CategoryField
        categories={dataset.categories}
        kind={form.direction === "receivable" ? "income" : "expense"}
        value={form.categoryId}
        onChange={(categoryId) => patch({ categoryId })}
      />
      {children}
      <Field htmlFor="debt-account" label="Default account">
        <AccountSelect
          id="debt-account"
          allowNone
          accounts={dataset.accounts}
          value={form.accountId}
          onValueChange={(accountId) => patch({ accountId })}
        />
      </Field>
      <Field htmlFor="debt-start" label="Start date">
        <DateInput
          id="debt-start"
          required
          value={form.startedAt}
          onChange={(e) => patch({ startedAt: e.target.value })}
        />
      </Field>
      <Field className="md:col-span-2" htmlFor="debt-note" label="Notes">
        <Textarea
          id="debt-note"
          rows={2}
          value={form.note}
          onChange={(e) => patch({ note: e.target.value })}
        />
      </Field>
    </>
  );
}
