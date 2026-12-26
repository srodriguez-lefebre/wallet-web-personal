import { isAfter, parseISO, isBefore } from "date-fns";

import { proportionalMoneyCents, moneyTolerance, roundMoney } from "./money.js";
import { isFinancialRecord } from "./record-status.js";
import { billingDate, creditCardCycleDates } from "./card-cycle.js";
export { cardCycleDate, creditCardCycleDates } from "./card-cycle.js";
import { isCategoryOrDescendant } from "./categories.js";

import type {
  CurrencyCode,
  CreditCardCurrencyAmount,
  CreditCard,
  WalletDataset,
  CreditCardSummary,
  CreditCardStatement,
  CreditCardCategoryUsage,
} from "./types.js";

export function aggregateCurrencyAmounts(
  values: Array<{ currency: CurrencyCode; amount: number }>,
): CreditCardCurrencyAmount[] {
  const totals = new Map<CurrencyCode, number>();
  values.forEach(({ currency, amount }) => {
    totals.set(currency, (totals.get(currency) ?? 0) + amount);
  });
  return [...totals.entries()]
    .map(([currency, amount]) => ({ currency, amount: Math.max(0, amount) }))
    .filter((item) => item.amount > 0.000001)
    .sort((a, b) => a.currency.localeCompare(b.currency));
}

function appliedAmount(
  payment: WalletDataset["creditCardPayments"][number],
  allocations: WalletDataset["creditCardPaymentAllocations"],
) {
  if (!payment.statementId) return 0;
  const matching = allocations.filter((a) => a.paymentId === payment.id);
  return matching.length
    ? Math.min(
        payment.amountInLimitCurrency,
        matching.reduce((n, a) => n + a.amountInLimitCurrency, 0),
      )
    : payment.amountInLimitCurrency;
}

// Refunds release payment credit for the other purchases on the same statement.
// Reapply the statement's payment pool to net purchases in stable FIFO order.
export function creditCardRemainingPurchases(
  movements: Array<{
    id: string;
    kind: "purchase" | "refund";
    originalRecordId?: string;
    statementId?: string;
    amount: number;
    amountInLimitCurrency: number;
    exchangeRateToLimitCurrency: number;
    currency: CurrencyCode;
    occurredAt: string;
    installment?: { close: string; due?: string; billingTimeZone?: CreditCard["billingTimeZone"] };
  }>,
  payments: WalletDataset["creditCardPayments"],
  allocations: WalletDataset["creditCardPaymentAllocations"],
) {
  const refunds = new Map<string, number>();
  for (const movement of movements)
    if (movement.kind === "refund" && movement.originalRecordId) {
      refunds.set(
        movement.originalRecordId,
        (refunds.get(movement.originalRecordId) ?? 0) + movement.amountInLimitCurrency,
      );
    }
  const pools = new Map<string | undefined, number>();
  for (const payment of payments) {
    if (!payment.statementId) continue;
    const paid = appliedAmount(payment, allocations);
    pools.set(payment.statementId, (pools.get(payment.statementId) ?? 0) + paid);
  }
  return movements
    .filter((movement) => movement.kind === "purchase")
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id))
    .map((purchase) => {
      const net = Math.max(0, purchase.amountInLimitCurrency - (refunds.get(purchase.id) ?? 0));
      const pool = pools.get(purchase.statementId) ?? 0;
      const used = Math.min(net, pool);
      pools.set(purchase.statementId, pool - used);
      return {
        ...purchase,
        paidInLimitCurrency: used,
        remaining: purchase.installment
          ? roundMoney(((net - used) * purchase.amount) / purchase.amountInLimitCurrency)
          : Math.max(0, net - used) / purchase.exchangeRateToLimitCurrency,
      };
    });
}

// Paid refund credit can settle another purchase whose bank debit was reserved
// at creation. Release that purchase's duplicate reserve in its own account.
export function creditCardBankReservationRelease(
  dataset: WalletDataset,
  accountId: string,
  cutoff?: Date,
) {
  const movements = dataset.creditCardRecords.filter(
    (movement) => !cutoff || !isAfter(parseISO(movement.occurredAt), cutoff),
  );
  const payments = dataset.creditCardPayments.filter(
    (payment) => !cutoff || !isAfter(parseISO(payment.occurredAt), cutoff),
  );
  const paymentIds = new Set(payments.filter((p) => p.statementId).map((payment) => payment.id));
  const allocations = dataset.creditCardPaymentAllocations.filter((allocation) =>
    paymentIds.has(allocation.paymentId),
  );
  const historicalPaid = new Map<string, number>();
  for (const allocation of allocations)
    historicalPaid.set(
      allocation.creditCardRecordId,
      (historicalPaid.get(allocation.creditCardRecordId) ?? 0) + allocation.amountInLimitCurrency,
    );
  let released = 0;
  for (const cardId of new Set(movements.map((movement) => movement.creditCardId))) {
    const purchases = creditCardRemainingPurchases(
      movements.filter((movement) => movement.creditCardId === cardId),
      payments.filter((payment) => payment.creditCardId === cardId),
      allocations,
    );
    for (const purchase of purchases) {
      const original = movements.find((movement) => movement.id === purchase.id)!;
      if (
        !original.accountImpactAtCreation ||
        original.accountId !== accountId ||
        original.accountAmount === undefined ||
        original.amountInLimitCurrency <= 0
      )
        continue;
      const bankCents = (limitAmount: number) =>
        proportionalMoneyCents(
          original.accountAmount!,
          limitAmount,
          original.amountInLimitCurrency,
        );
      // Difference of rounded totals preserves the last cent of a partial reserve.
      released +=
        Math.max(
          0,
          bankCents(purchase.paidInLimitCurrency) - bankCents(historicalPaid.get(purchase.id) ?? 0),
        ) / 100;
    }
  }
  return released;
}

export function legacyCardFinancialRecords(dataset: WalletDataset, card: CreditCard) {
  return dataset.records.filter(
    (record) =>
      record.creditCardId === card.id &&
      isFinancialRecord(record) &&
      (record.currency === card.limitCurrency ||
        (record.amountInLimitCurrency !== undefined &&
          Number.isFinite(record.amountInLimitCurrency) &&
          record.amountInLimitCurrency > 0) ||
        (record.exchangeRateToLimitCurrency !== undefined &&
          Number.isFinite(record.exchangeRateToLimitCurrency) &&
          record.exchangeRateToLimitCurrency > 0)),
  );
}

export function cardFinancialMovements(dataset: WalletDataset, card: CreditCard) {
  const linkedWalletIds = new Set(
    dataset.creditCardRecords
      .filter((record) => record.creditCardId === card.id)
      .map((record) => record.walletRecordId),
  );
  const unlinked = legacyCardFinancialRecords(dataset, card)
    .filter((record) => !linkedWalletIds.has(record.id))
    .map((record) => ({
      ...record,
      installment: undefined,
      kind: record.type === "income" ? ("refund" as const) : ("purchase" as const),
      amountInLimitCurrency:
        record.amountInLimitCurrency ?? record.amount * (record.exchangeRateToLimitCurrency ?? 1),
      exchangeRateToLimitCurrency: record.exchangeRateToLimitCurrency ?? 1,
      categoryId: record.categoryId ?? "",
      accountImpactAtCreation: Boolean(record.accountId),
    }));
  return [
    ...dataset.creditCardRecords.filter((record) => record.creditCardId === card.id),
    ...unlinked,
  ];
}

export function presentCardSummary(
  card: CreditCard,
  asOf: Date,
  values: {
    usedLimit: number;
    unassignedCredit: number;
    statementCredit: number;
    partial: boolean;
    oldestDue?: Date;
    dueZone?: CreditCard["billingTimeZone"];
    currentCycle: CreditCardCurrencyAmount[];
    outstanding: CreditCardCurrencyAmount[];
    statementDue: CreditCardCurrencyAmount[];
  },
): CreditCardSummary {
  const dates = creditCardCycleDates(card, asOf);
  const { usedLimit, currentCycle, outstanding, statementDue, unassignedCredit, statementCredit } =
    values;
  const due = values.oldestDue ?? dates.dueDate;
  const hasDue = statementDue.length > 0;
  return {
    card,
    usedLimit,
    availableLimit: card.creditLimit - usedLimit,
    unassignedCredit,
    statementCredit,
    overLimit: usedLimit > card.creditLimit,
    utilizationPercent: card.creditLimit > 0 ? (usedLimit / card.creditLimit) * 100 : 0,
    currentCycleStart: billingDate(dates.currentCycleStart, card.billingTimeZone),
    currentCycleEnd: billingDate(dates.currentCycleEnd, card.billingTimeZone),
    lastClosingDate: billingDate(dates.lastClosingDate, card.billingTimeZone),
    dueDate: billingDate(due, values.dueZone ?? card.billingTimeZone),
    currentCycle,
    outstanding,
    statementDue,
    status: hasDue && asOf > due ? "overdue" : hasDue && values.partial ? "partial" : "ok",
  };
}

export function calculateCreditCardSummary(
  dataset: WalletDataset,
  card: CreditCard,
  asOf: Date,
): CreditCardSummary {
  const dates = creditCardCycleDates(card, asOf);
  const movements = cardFinancialMovements(dataset, card).filter(
    (record) => record.creditCardId === card.id && !isAfter(parseISO(record.occurredAt), asOf),
  );
  const payments = dataset.creditCardPayments.filter(
    (payment) => payment.creditCardId === card.id && !isAfter(parseISO(payment.occurredAt), asOf),
  );
  const remainingPurchases = creditCardRemainingPurchases(
    movements,
    payments,
    dataset.creditCardPaymentAllocations,
  );
  const unlinkedRefunds = movements.filter(
    (record) =>
      record.kind === "refund" && !("originalRecordId" in record && record.originalRecordId),
  );
  const outstanding = aggregateCurrencyAmounts([
    ...remainingPurchases.map((record) => ({
      currency: record.currency,
      amount: record.remaining,
    })),
    ...unlinkedRefunds.map((record) => ({ currency: record.currency, amount: -record.amount })),
  ]);
  const currentCycle = aggregateCurrencyAmounts(
    movements
      .filter((record) => {
        const occurredAt = parseISO(record.installment?.close ?? record.occurredAt);
        return (
          !isBefore(occurredAt, dates.currentCycleStart) &&
          !isAfter(occurredAt, dates.currentCycleEnd)
        );
      })
      .map((record) => ({
        currency: record.currency,
        amount: record.kind === "refund" ? -record.amount : record.amount,
      })),
  );
  const statements = new Map(
    dataset.creditCardStatements.filter((s) => s.creditCardId === card.id).map((s) => [s.id, s]),
  );
  const dueParts = remainingPurchases.filter((record) => {
    const statement = record.statementId ? statements.get(record.statementId) : undefined;
    return (
      record.remaining > 0 &&
      (statement
        ? parseISO(statement.closedAt) <= asOf
        : record.installment
          ? parseISO(record.installment.close) <= asOf
          : parseISO(record.occurredAt) <= dates.lastClosingDate)
    );
  });
  const statementDue = aggregateCurrencyAmounts(
    dueParts.map((record) => ({ currency: record.currency, amount: record.remaining })),
  );
  const purchaseLimitAmount = movements.reduce(
    (total, record) => total + (record.kind === "refund" ? -1 : 1) * record.amountInLimitCurrency,
    0,
  );
  const paidLimitAmount = payments.reduce(
    (total, payment) => total + payment.amountInLimitCurrency,
    0,
  );
  const dueDates = dueParts
    .flatMap((part) => {
      const s = part.statementId ? statements.get(part.statementId) : undefined;
      const due = s?.dueAt ?? part.installment?.due;
      return due
        ? [
            {
              date: parseISO(due),
              id: s?.id,
              zone: s?.billingTimeZone ?? part.installment?.billingTimeZone ?? "UTC",
            },
          ]
        : [];
    })
    .sort((a, b) => a.date.getTime() - b.date.getTime() || (a.id ?? "").localeCompare(b.id ?? ""));
  const oldest = dueDates[0];
  const applied = payments.reduce(
    (n, p) => n + appliedAmount(p, dataset.creditCardPaymentAllocations),
    0,
  );
  const used = remainingPurchases.reduce((n, r) => n + r.paidInLimitCurrency, 0);
  return presentCardSummary(card, asOf, {
    usedLimit: Math.max(0, purchaseLimitAmount - paidLimitAmount),
    outstanding,
    currentCycle,
    statementDue,
    oldestDue: oldest?.date,
    dueZone: oldest?.zone,
    partial:
      !!oldest?.id &&
      payments.some(
        (p) =>
          p.statementId === oldest.id && appliedAmount(p, dataset.creditCardPaymentAllocations) > 0,
      ),
    unassignedCredit: roundMoney(paidLimitAmount - applied),
    statementCredit: roundMoney(Math.max(0, applied - used)),
  });
}

export function calculateCreditCardSummaries(dataset: WalletDataset, asOf: Date) {
  return dataset.creditCards.map((card) => calculateCreditCardSummary(dataset, card, asOf));
}

export function calculateCreditCardStatementBalance(
  dataset: WalletDataset,
  statement: CreditCardStatement,
) {
  const purchases = dataset.creditCardRecords.filter(
    (record) =>
      record.creditCardId === statement.creditCardId &&
      record.statementId === statement.id &&
      record.kind === "purchase",
  );
  const purchaseIds = new Set(purchases.map((record) => record.id));
  const refunds = dataset.creditCardRecords.filter(
    (record) =>
      record.creditCardId === statement.creditCardId &&
      record.kind === "refund" &&
      record.originalRecordId &&
      purchaseIds.has(record.originalRecordId),
  );
  const statementPayments = dataset.creditCardPayments.filter(
    (payment) =>
      payment.creditCardId === statement.creditCardId && payment.statementId === statement.id,
  );
  const purchaseTotal = purchases.reduce(
    (total, record) => total + record.amountInLimitCurrency,
    0,
  );
  const refundTotal = refunds.reduce((total, record) => total + record.amountInLimitCurrency, 0);
  const paidAmountInLimitCurrency = statementPayments.reduce(
    (total, payment) => total + appliedAmount(payment, dataset.creditCardPaymentAllocations),
    0,
  );
  const totalAmountInLimitCurrency = Math.max(0, purchaseTotal - refundTotal);

  const currencyBreakdown = aggregateCurrencyAmounts(
    creditCardRemainingPurchases(
      [...purchases, ...refunds],
      statementPayments,
      dataset.creditCardPaymentAllocations,
    ).map((purchase) => ({ currency: purchase.currency, amount: purchase.remaining })),
  );

  return {
    totalAmountInLimitCurrency,
    paidAmountInLimitCurrency,
    dueAmountInLimitCurrency: Math.max(0, totalAmountInLimitCurrency - paidAmountInLimitCurrency),
    currencyBreakdown,
  };
}

export function calculateCreditCardCategoryUsage(
  dataset: WalletDataset,
  card: CreditCard,
  asOf: Date,
): CreditCardCategoryUsage[] {
  const purchases = cardFinancialMovements(dataset, card).filter(
    (record) =>
      record.creditCardId === card.id &&
      record.kind === "purchase" &&
      !isAfter(parseISO(record.occurredAt), asOf),
  );
  const summary = calculateCreditCardSummary(dataset, card, asOf);
  const rootCategories = dataset.categories.filter((category) => !category.parentId);
  const usage = rootCategories.map((category) => ({
    id: category.id,
    name: category.name,
    color: category.color,
    amount: purchases
      .filter(
        (record) =>
          record.categoryId &&
          isCategoryOrDescendant(dataset.categories, record.categoryId, category.id),
      )
      .reduce((total, record) => total + record.amountInLimitCurrency, 0),
  }));
  const categorizedRecordIds = new Set(
    purchases
      .filter((record) =>
        rootCategories.some(
          (category) =>
            record.categoryId &&
            isCategoryOrDescendant(dataset.categories, record.categoryId, category.id),
        ),
      )
      .map((record) => record.id),
  );
  const uncategorizedAmount = purchases
    .filter((record) => !categorizedRecordIds.has(record.id))
    .reduce((total, record) => total + record.amountInLimitCurrency, 0);
  const grossAmount = usage.reduce((total, item) => total + item.amount, 0) + uncategorizedAmount;
  const outstandingShare = grossAmount > 0 ? summary.usedLimit / grossAmount : 0;
  const adjustedUsage = usage.map((item) => ({
    ...item,
    amount: item.amount * outstandingShare,
  }));

  if (uncategorizedAmount > 0) {
    adjustedUsage.push({
      id: "uncategorized",
      name: "Uncategorized",
      color: "#94A3B8",
      amount: uncategorizedAmount * outstandingShare,
    });
  }

  return adjustedUsage.filter((item) => item.amount > 0.000001).sort((a, b) => b.amount - a.amount);
}

export function creditCardStatementStatusAfterPaymentChange(
  total: number,
  paid: number,
  dueAt: string | Date,
  now: Date,
) {
  const remaining = Math.max(0, total - paid);
  if (remaining <= moneyTolerance) return "paid" as const;
  if (new Date(dueAt) < now) return "overdue" as const;
  return paid > moneyTolerance ? ("partial" as const) : ("pending" as const);
}
