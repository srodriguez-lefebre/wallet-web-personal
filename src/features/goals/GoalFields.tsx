import { goalStatusLabels } from "@shared/constants";
import { currencySchema } from "@shared/schemas";
import { useId } from "react";

import type { GoalDraft } from "./use-goal-editor";

import {
  Field,
  MoneyInput,
  DateInput,
  Input,
  NativeSelect,
  ColorInput,
  Textarea,
} from "@/components/ui/form";
import { useWallet } from "@/providers/wallet-provider";

interface Props {
  draft: GoalDraft;
  change: (value: Partial<GoalDraft>) => void;
  editing?: boolean;
}

export function GoalFields({ draft, change, editing = false }: Props) {
  const id = useId();
  const { dataset } = useWallet();
  const accounts = dataset.accounts.filter(
    (a) =>
      (a.isVisible && a.isActive) ||
      a.id === draft.accountId ||
      a.id === draft.autoReservationAccountId,
  );
  return (
    <div className="grid min-w-0 grid-cols-2 gap-3">
      <div className="col-span-2 grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
        <Field htmlFor={id + "name"} label="Name">
          <Input
            id={id + "name"}
            required
            placeholder="Goal name"
            value={draft.name}
            onChange={(e) => change({ name: e.target.value })}
          />
        </Field>
        <ColorInput
          value={draft.color}
          onChange={(e) => change({ color: e.target.value })}
          aria-label={(draft.name || "Goal") + " color"}
        />
      </div>
      <Field htmlFor={id + "target"} label="Target amount">
        <MoneyInput
          id={id + "target"}
          required
          value={draft.targetAmount}
          onValueChange={(targetAmount) => change({ targetAmount })}
        />
      </Field>
      <Field htmlFor={id + "currency"} label="Currency">
        <NativeSelect
          id={id + "currency"}
          value={draft.currency}
          onChange={(e) => change({ currency: currencySchema.parse(e.target.value) })}
        >
          {currencySchema.options.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </NativeSelect>
      </Field>
      <Field className="col-span-2" htmlFor={id + "account"} label="Account (optional)">
        <NativeSelect
          id={id + "account"}
          value={draft.accountId}
          onChange={(e) => change({ accountId: e.target.value })}
        >
          <option value="">No preferred account</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} · {a.currency}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field
        className={editing ? "min-w-0" : "col-span-2"}
        htmlFor={id + "deadline"}
        label="Deadline"
      >
        <DateInput
          id={id + "deadline"}
          value={draft.deadline}
          onChange={(e) => change({ deadline: e.target.value })}
        />
      </Field>
      {editing && (
        <>
          <Field htmlFor={id + "status"} label="Status">
            <NativeSelect
              id={id + "status"}
              value={draft.status}
              onChange={(e) => change({ status: e.target.value as GoalDraft["status"] })}
            >
              {Object.entries(goalStatusLabels).map(([k, label]) => (
                <option value={k} key={k}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <label className="col-span-2 flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={draft.isVisible}
              onChange={(e) => change({ isVisible: e.target.checked })}
            />
            Visible on Overview
          </label>
          {draft.status === "completed" ? (
            <p className="col-span-2 text-sm text-muted-foreground">
              Completing a goal releases the remaining reservations and stops automatic capture.
            </p>
          ) : (
            <>
              <label className="col-span-2 flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={draft.autoCaptureEnabled}
                  onChange={(e) => change({ autoCaptureEnabled: e.target.checked })}
                />
                Automatically link expenses by date
              </label>
              {draft.autoCaptureEnabled && (
                <>
                  <Field className="min-w-0" htmlFor={id + "start"} label="From">
                    <DateInput
                      id={id + "start"}
                      value={draft.autoCaptureStart}
                      onChange={(e) => change({ autoCaptureStart: e.target.value })}
                    />
                  </Field>
                  <Field className="min-w-0" htmlFor={id + "end"} label="Through">
                    <DateInput
                      id={id + "end"}
                      value={draft.autoCaptureEnd}
                      onChange={(e) => change({ autoCaptureEnd: e.target.value })}
                    />
                  </Field>
                  {draft.status === "active" && editing && (
                    <label className="col-span-2 flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={draft.includeHistory ?? false}
                        onChange={(e) => change({ includeHistory: e.target.checked })}
                      />
                      Also link existing expenses in this range
                    </label>
                  )}
                  <Field
                    htmlFor={id + "reservation"}
                    className="col-span-2"
                    label="Reservation account"
                  >
                    <NativeSelect
                      id={id + "reservation"}
                      value={draft.autoReservationAccountId}
                      onChange={(e) => change({ autoReservationAccountId: e.target.value })}
                    >
                      <option value="">No default account</option>
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} · {a.currency}
                        </option>
                      ))}
                    </NativeSelect>
                  </Field>
                </>
              )}
            </>
          )}
          <Field className="col-span-2" htmlFor={id + "note"} label="Notes">
            <Textarea
              id={id + "note"}
              rows={2}
              className="min-h-16"
              placeholder="Optional context"
              value={draft.note}
              onChange={(e) => change({ note: e.target.value })}
            />
          </Field>
        </>
      )}
    </div>
  );
}
