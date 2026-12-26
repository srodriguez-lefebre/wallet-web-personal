import { currencySchema } from "@shared/schemas";
import { useId } from "react";

import { accountTypeOptions, type AccountFields as Values } from "./account-draft";

import { Field, ColorInput, Input, NativeSelect, Textarea } from "@/components/ui/form";
import { limitDecimalPlaces } from "@/lib/utils";

export function AccountFields({
  draft,
  change,
  primary,
  onPrimary,
}: {
  draft: Values;
  change: (changes: Partial<Values>) => void;
  primary?: boolean;
  onPrimary?: (next: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="grid min-w-0 gap-4">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
        <Field htmlFor={id + "name"} label="Name">
          <Input
            required
            id={id + "name"}
            value={draft.name}
            onChange={(e) => change({ name: e.target.value })}
            placeholder={onPrimary ? "Account name" : "Bank, cash or savings"}
          />
        </Field>
        <ColorInput
          value={draft.color}
          onChange={(e) => change({ color: e.target.value })}
          aria-label={(draft.name || "Account") + " color"}
        />
      </div>
      <div className="grid min-w-0 grid-cols-2 gap-3">
        <Field htmlFor={id + "type"} label="Type">
          <NativeSelect
            id={id + "type"}
            value={draft.type}
            onChange={(e) => change({ type: e.target.value as Values["type"] })}
          >
            {accountTypeOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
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
            {currencySchema.options.map((currency) => (
              <option key={currency}>{currency}</option>
            ))}
          </NativeSelect>
        </Field>
      </div>
      <Field htmlFor={id + "balance"} label="Initial balance">
        <Input
          id={id + "balance"}
          inputMode="decimal"
          placeholder="0"
          value={draft.initialBalance}
          onChange={(e) =>
            change({
              initialBalance:
                (e.target.value.startsWith("-") ? "-" : "") + limitDecimalPlaces(e.target.value),
            })
          }
        />
      </Field>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={draft.isVisible}
            onChange={(e) => change({ isVisible: e.target.checked })}
          />
          Visible
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={draft.isActive}
            onChange={(e) => change({ isActive: e.target.checked })}
          />
          Active
        </label>
        {onPrimary && (
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              disabled={!draft.isActive}
              checked={!!primary && draft.isActive}
              onChange={(e) => onPrimary(e.target.checked)}
            />
            Primary
          </label>
        )}
      </div>
      <Field htmlFor={id + "note"} label="Notes">
        <Textarea
          rows={2}
          id={id + "note"}
          className="min-h-16"
          placeholder="Optional context"
          value={draft.note}
          onChange={(e) => change({ note: e.target.value })}
        />
      </Field>
    </div>
  );
}
