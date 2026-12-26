import { z } from "zod";

import { referenceQuerySchema } from "./reference-contract.js";
import {
  cardStatementResponseSchema,
  creditCardSchema,
  currencySchema,
  uuidSchema,
  walletDatasetSchema,
} from "./schemas.js";

export const nextCardInstallment = z.object({
  id: uuidSchema,
  walletId: uuidSchema.nullable(),
  name: z.string(),
  count: z.number().int(),
  paid: z.number().int(),
  number: z.number().int(),
  currency: currencySchema,
  total: z.number(),
  remaining: z.number(),
  nextAmount: z.number(),
  due: z.string(),
  statementId: uuidSchema.nullable(),
});
export type NextCardInstallment = z.infer<typeof nextCardInstallment>;
export const cardAgendaQuerySchema = referenceQuerySchema;
const currencyAmounts = z.array(z.object({ currency: currencySchema, amount: z.number() }));
export const cardAgendaSchema = z.array(
  z.object({
    card: creditCardSchema.extend({ id: uuidSchema }),
    statement: cardStatementResponseSchema,
    totalAmountInLimitCurrency: z.number(),
    paidAmountInLimitCurrency: z.number(),
    dueAmountInLimitCurrency: z.number(),
    currencyBreakdown: currencyAmounts,
    daysUntilDue: z.number().int(),
    urgency: z.enum(["overdue", "today", "soon", "later"]),
    href: z.string(),
  }),
);
export const cardCategoryUsageSchema = z.array(
  z.object({
    id: z.union([uuidSchema, z.literal("uncategorized")]),
    name: z.string(),
    color: z.string(),
    amount: z.number(),
  }),
);
export const cardLedgerSchema = walletDatasetSchema.pick({
  creditCardRecords: true,
  creditCardStatements: true,
  creditCardPayments: true,
  creditCardPaymentAllocations: true,
});
export const scheduleQuery = z
  .object({ walletId: uuidSchema.optional(), movementId: uuidSchema.optional() })
  .refine((value) => Boolean(value.walletId) !== Boolean(value.movementId), {
    message: "Select a purchase by one identifier.",
  });
export const cardScheduleSchema = z.object({
  parts: z
    .array(
      z.object({
        movement: walletDatasetSchema.shape.creditCardRecords.element,
        paid: z.number(),
        remaining: z.number(),
      }),
    )
    .min(1)
    .max(60),
  lockedReason: z.enum(["payment", "refund", "archived"]).nullable(),
});
export type CardSchedule = z.infer<typeof cardScheduleSchema>;
export type ScheduleQuery = z.infer<typeof scheduleQuery>;
export const cardActivityQuery = z.object({
  offset: z.coerce.number().int().min(0).max(10_000_000).default(0),
  view: z.enum(["full", "history"]).optional(),
});
export const cardActivitySchema = z.object({
  movements: z.array(
    walletDatasetSchema.shape.creditCardRecords.element.safeExtend({
      settledParts: z.number().int().optional(),
      refundable: z.number().nonnegative().optional(),
      locked: z.boolean().optional(),
    }),
  ),
  payments: walletDatasetSchema.shape.creditCardPayments,
  next: z.number().int().nonnegative().nullable(),
  statements: z.array(
    z.object({
      statement: cardStatementResponseSchema,
      totalAmountInLimitCurrency: z.number(),
      paidAmountInLimitCurrency: z.number(),
      dueAmountInLimitCurrency: z.number(),
      currencyBreakdown: currencyAmounts,
      upcomingPayments: z.number(),
      installments: z.array(
        z.object({
          id: uuidSchema,
          name: z.string(),
          number: z.number(),
          count: z.number(),
          currency: currencySchema,
          amount: z.number(),
        }),
      ),
    }),
  ),
  forecast: z.array(z.object({ month: z.string(), currency: currencySchema, amount: z.number() })),
});
export type CardActivityQuery = z.infer<typeof cardActivityQuery>;
export type CardActivity = z.infer<typeof cardActivitySchema>;
export type CardAgendaQuery = z.infer<typeof cardAgendaQuerySchema>;
export type CardAgenda = z.infer<typeof cardAgendaSchema>;
export type CardLedger = z.infer<typeof cardLedgerSchema>;
