import { currencySchema, investmentSchema } from "@shared/schemas";
import { investmentTypeLabels } from "@shared/constants";
import { useId } from "react";

import type { InvestmentDraft } from "./use-investments";

import { DateInput, Field, Input, MoneyInput, NativeSelect, Textarea } from "@/components/ui/form";

export function InvestmentFields({
  draft,
  change,
  editing = false,
}: {
  draft: InvestmentDraft;
  change: (value: Partial<InvestmentDraft>) => void;
  editing?: boolean;
}) {
  const id = useId();
  return (
    <div className="grid min-w-0 grid-cols-2 gap-3">
      <Field className="col-span-2" htmlFor={id + "name"} label="Name">
        <Input
          id={id + "name"}
          placeholder="Name"
          required
          value={draft.name}
          onChange={(e) => change({ name: e.target.value })}
        />
      </Field>
      <Field htmlFor={id + "type"} label="Type">
        <NativeSelect
          id={id + "type"}
          value={draft.type}
          onChange={(e) => change({ type: investmentSchema.shape.type.parse(e.target.value) })}
        >
          {investmentSchema.shape.type.options.map((t) => (
            <option key={t} value={t}>
              {investmentTypeLabels[t]}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field htmlFor={id + "currency"} label="Currency">
        <NativeSelect
          id={id + "currency"}
          value={draft.currency}
          onChange={(e) => change({ currency: currencySchema.parse(e.target.value) })}
        >
          {currencySchema.options.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field htmlFor={id + "invested"} label="Invested">
        <MoneyInput
          id={id + "invested"}
          required
          value={draft.amountInvested}
          onValueChange={(amountInvested) => change({ amountInvested })}
        />
      </Field>
      <Field htmlFor={id + "current"} label="Current value">
        <MoneyInput
          id={id + "current"}
          required={editing}
          value={draft.currentValue}
          placeholder={draft.amountInvested || "0"}
          onValueChange={(currentValue) => change({ currentValue })}
        />
      </Field>
      <Field className="col-span-2" htmlFor={id + "date"} label="Start date">
        <DateInput
          id={id + "date"}
          required
          value={draft.startedAt.slice(0, 10)}
          onChange={(e) => change({ startedAt: e.target.value })}
        />
      </Field>
      <Field className="col-span-2" htmlFor={id + "note"} label="Notes">
        <Textarea
          id={id + "note"}
          rows={2}
          className="min-h-16"
          value={draft.note}
          onChange={(e) => change({ note: e.target.value })}
        />
      </Field>
      <label className="col-span-2 flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={draft.isVisible}
          onChange={(e) => change({ isVisible: e.target.checked })}
        />
        Visible in portfolio
      </label>
    </div>
  );
}
