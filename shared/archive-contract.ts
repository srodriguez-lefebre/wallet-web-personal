import { z } from "zod";

import { uuidSchema, currencySchema } from "./schemas/common.js";

export const archiveLabels = {
  accounts: "Accounts",
  categories: "Categories",
  tags: "Tags",
  cards: "Cards",
  debts: "Debts",
  recurringDebts: "Recurring debts",
  goals: "Goals",
  budgets: "Budgets",
  investments: "Investments",
  installmentPlans: "Manual plans",
  cardRecords: "Card movements",
  cardPayments: "Voided card payments",
  records: "Records",
} as const;
export const archiveKind = z.enum(
  Object.keys(archiveLabels) as [keyof typeof archiveLabels, ...Array<keyof typeof archiveLabels>],
);
export const archiveQuery = z.object({
  kind: archiveKind.optional(),
  offset: z.coerce.number().int().nonnegative().max(10_000_000).default(0),
});
export const archiveParams = z.object({ kind: archiveKind, id: uuidSchema });
export const archiveEntry = archiveParams.extend({
  name: z.string(),
  deletedAt: z.iso.datetime(),
  amount: z.number().nullable(),
  currency: currencySchema.nullable(),
  blocked: z.string().nullable(),
});
export const archivePage = z.object({
  items: z.array(archiveEntry),
  total: z.number().int().nonnegative(),
  next: z.number().int().positive().nullable(),
  historicReferences: z.number().int().nonnegative(),
});
export const restoreResult = z.object({ restored: z.literal(true) });
export type ArchiveEntry = z.infer<typeof archiveEntry>;
export type ArchiveQuery = z.infer<typeof archiveQuery>;
export type ArchiveParams = z.infer<typeof archiveParams>;
