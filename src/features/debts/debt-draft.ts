import type { Debt, RecurringDebt, WalletDataset } from "@shared/types";
import type { useActionToast } from "@/lib/use-action-toast";

import { localDateInput, dateInputToIso } from "@/lib/date-input";

export type DebtAction = ReturnType<typeof useActionToast>["runAction"];
export interface DebtDialogProps {
  runAction: DebtAction;
  close: () => void;
}

export function defaultAccountId({
  accounts,
  settings,
}: Pick<WalletDataset, "accounts" | "settings">) {
  const active = accounts.filter((a) => a.isVisible && a.isActive);
  return active.find((a) => a.id === settings.primaryAccountId)?.id ?? active[0]?.id ?? "";
}

export function debtFields(dataset: WalletDataset, value?: Debt | RecurringDebt) {
  return {
    name: value?.name ?? "",
    counterpartyName: value?.counterpartyName ?? "",
    direction: value?.direction ?? "receivable",
    currency: value?.currency ?? dataset.settings.primaryCurrency,
    categoryId: value?.categoryId ?? "",
    accountId: value ? (value.accountId ?? "") : defaultAccountId(dataset),
    startedAt: localDateInput(value?.startedAt),
    note: value?.note ?? "",
  };
}

export type DebtFields = ReturnType<typeof debtFields>;
export function cleanFields(form: DebtFields, source?: Debt | RecurringDebt) {
  const { name, counterpartyName, categoryId, accountId, startedAt, note } = form;
  if (!name.trim() || !counterpartyName.trim() || !categoryId || !startedAt) return null;
  return {
    ...form,
    name: name.trim(),
    counterpartyName: counterpartyName.trim(),
    accountId: accountId || undefined,
    note: note.trim() || undefined,
    startedAt:
      source && localDateInput(source.startedAt) === startedAt
        ? source.startedAt
        : dateInputToIso(startedAt),
  };
}
