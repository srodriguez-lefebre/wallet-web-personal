import { accountTypeLabels } from "@shared/constants";

import type { Account, AccountType, CurrencyCode } from "@shared/types";
export const accountTypeOptions = (Object.keys(accountTypeLabels) as AccountType[]).map(
  (value) => ({ value, label: accountTypeLabels[value] }),
);
export function newAccountFields(currency: CurrencyCode) {
  return {
    name: "",
    type: "bank" as AccountType,
    currency,
    initialBalance: "",
    color: "#2563EB",
    isVisible: true,
    isActive: true,
    note: "",
  };
}
export type AccountFields = ReturnType<typeof newAccountFields>;
export type AccountDraft = AccountFields & { id: string; isPrimary: boolean; isDeleted: boolean };
export function buildAccountDrafts(accounts: Account[], primaryAccountId?: string): AccountDraft[] {
  return accounts.map(
    ({ id, name, type, currency, initialBalance, color, isVisible, isActive, note }) => ({
      id,
      name,
      type,
      currency,
      initialBalance: String(initialBalance),
      color,
      isVisible,
      isActive,
      isPrimary: id === primaryAccountId,
      note: note ?? "",
      isDeleted: false,
    }),
  );
}
export function accountValues(draft: AccountFields) {
  return {
    name: draft.name.trim(),
    type: draft.type,
    currency: draft.currency,
    initialBalance: Number(draft.initialBalance),
    color: draft.color,
    isVisible: draft.isVisible,
    isActive: draft.isActive,
    note: draft.note.trim() || null,
  };
}
