import { suggestedInstallments } from "@shared/mail-installments";
import { currencySchema } from "@shared/schemas";
import { formatMoney } from "@shared/money";
import { paymentStatusLabels, paymentTypeLabels, recordTypeLabels } from "@shared/constants";
import { findExchangeRate } from "@shared/money";
import { Copy, Edit3, Plus, Save, Trash2, X } from "lucide-react";
import { useId } from "react";

import type { CurrencyCode, PaymentStatus, PaymentType, RecordType } from "@shared/types";
import type { useRecordForm } from "./use-record-form";

import { localDateTimeInput } from "@/lib/date-input";
import { ConfirmDialog } from "@/components/ui/form";
import { Input, DateTimeInput, NativeSelect, Textarea } from "@/components/ui/form/controls";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { CategoryField } from "@/components/ui/form/wallet-fields";
import { InstallmentButton } from "@/features/cards/Installments";
import { ImportHistory } from "@/components/wallet/record-import-history";
import { finishAction } from "@/lib/async-event";
import { dateTimeInputToIso } from "@/lib/date-input";
import { defaultRecordAccountId as defaultAccountId } from "@/lib/record-draft";
import { limitDecimalPlaces } from "@/lib/utils";

function dateTimeLocalToIso(value: string) {
  return value ? dateTimeInputToIso(value) : new Date().toISOString();
}
function typeButtonClassName(item: RecordType, currentType: RecordType) {
  if (item === currentType) {
    if (item === "expense") {
      return "rounded bg-red-700 px-2 py-2 text-sm font-medium text-white shadow-sm";
    }
    if (item === "income") {
      return "rounded bg-emerald-700 px-2 py-2 text-sm font-medium text-white shadow-sm";
    }
    return "rounded bg-sky-700 px-2 py-2 text-sm font-medium text-white shadow-sm";
  }

  if (item === "expense") {
    return "rounded px-2 py-2 text-sm font-medium text-red-600 transition hover:bg-red-500/10";
  }
  if (item === "income") {
    return "rounded px-2 py-2 text-sm font-medium text-emerald-600 transition hover:bg-emerald-500/10";
  }
  return "rounded px-2 py-2 text-sm font-medium text-sky-600 transition hover:bg-sky-500/10";
}
export function RecordFormDialog({ model }: { model: ReturnType<typeof useRecordForm> }) {
  const {
    isRecordDialogOpen,
    closeRecordDialog,
    setIsRecordDialogOpen,
    editingId,
    handleSubmit,
    statusOnlyCancellation,
    templateNotice,
    editingLinkedRefund,
    moneyError,
    setType,
    setCategoryId,
    setPaymentType,
    setCreditCardId,
    setGoalAssociations,
    accountId,
    setAccountId,
    dataset,
    type,
    amount,
    currency,
    changeCurrency,
    primaryRate,
    setPrimaryRate,
    occurredAtLocal,
    accountAmount,
    destinationAccountId,
    destinationAmount,
    creditCardId,
    exchangeRateToLimitCurrency,
    setExchangeRateToLimitCurrency,
    categories,
    categoryId,
    setOccurredAtLocal,
    counterpartyName,
    setCounterpartyName,
    paymentType,
    goalAssociations,
    updateGoalAssociation,
    numericAmount,
    paymentStatus,
    setPaymentStatus,
    note,
    setNote,
    editingRecord,
    handleDeleteEditingRecord,
    duplicateEditingRecord,
    canSubmit,
    changeAmount,
    changeAccountAmount,
    changeDestinationAmount,
    changeSourceAccount,
    changeDestinationAccount,
  } = model;
  const paymentId = useId();
  const financialLock = Boolean(editingLinkedRefund || model.financialLock);
  const installmentCard =
    type === "expense" && paymentStatus !== "cancelled" && !editingLinkedRefund
      ? dataset.creditCards.find(
          (card) =>
            card.id === creditCardId && (card.isActive || editingRecord?.creditCardId === card.id),
        )
      : undefined;
  const hint = suggestedInstallments(editingRecord?.importHistory);
  const accountCurrency = dataset.accounts.find((item) => item.id === accountId)?.currency;
  const usesLimit = Boolean(installmentCard && accountCurrency === installmentCard.limitCurrency);
  const samePrimary = currency === dataset.settings.primaryCurrency;
  const sameLimit = installmentCard?.limitCurrency === currency;
  const originalTime =
    editingRecord && localDateTimeInput(editingRecord.occurredAt) === occurredAtLocal
      ? editingRecord.occurredAt
      : undefined;
  return (
    <Dialog
      open={isRecordDialogOpen}
      onOpenChange={(open) => {
        if (!open) closeRecordDialog();
        else setIsRecordDialogOpen(true);
      }}
    >
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {editingId ? <Edit3 className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            {editingId ? "Edit record" : "New record"}
          </DialogTitle>
          <DialogDescription>
            Adjust type, amount, account, category, goals, and payment status.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            finishAction(handleSubmit(event));
          }}
        >
          <fieldset disabled={model.toast?.status === "processing"} className="contents">
            {statusOnlyCancellation && (
              <p role="status" className="text-sm text-muted-foreground">
                Cancelling preserves the original record and excludes it from balances.
              </p>
            )}
            {templateNotice && (
              <p role="status" className="text-sm text-muted-foreground">
                {templateNotice}
              </p>
            )}
            {editingLinkedRefund && (
              <p className="text-sm text-muted-foreground">
                Bank-linked card refund amounts and payment details are managed in Cards. You can
                edit its category, counterparty, goals, tags and note here.
              </p>
            )}
            {editingRecord?.billedInstallments?.map((item) => (
              <p
                key={item.number}
                className="rounded-lg bg-primary/10 p-3 text-sm font-medium text-primary"
              >
                Installment {item.number}/{editingRecord.installmentCount} ·{" "}
                {formatMoney(item.amount, editingRecord.currency)} in the selected period
              </p>
            ))}
            {model.financialLock && (
              <p className="rounded-lg bg-muted p-3 text-sm">
                {editingRecord?.installmentCount
                  ? "This purchase has a saved schedule. Open the calendar to view it or change unpaid installments."
                  : "This purchase has a payment or refund. Its amount and date are locked."}{" "}
                You can still edit the category and notes.
              </p>
            )}
            {moneyError && (
              <p role="alert" className="text-sm text-red-500">
                {moneyError}
              </p>
            )}
            <div className="grid grid-cols-3 gap-2 rounded-md bg-secondary p-1">
              {(["expense", "income", "transfer"] as RecordType[]).map((item) => (
                <button
                  key={item}
                  disabled={financialLock}
                  type="button"
                  onClick={() => {
                    model.applyPlan();
                    setType(item);
                    setCategoryId("");
                    setPaymentType(item === "transfer" ? "transfer" : "debit");
                    setCreditCardId("");
                    if (item === "transfer") setGoalAssociations([]);
                    if (!accountId) setAccountId(defaultAccountId(dataset));
                  }}
                  className={typeButtonClassName(item, type)}
                >
                  {recordTypeLabels[item]}
                </button>
              ))}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-2">
                <span className="text-sm font-medium">Amount</span>
                <Input
                  disabled={financialLock}
                  value={amount}
                  onChange={changeAmount}
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="0"
                />
              </label>
              <div className="space-y-2">
                <label className="block space-y-2">
                  <span className="text-sm font-medium">Currency</span>
                  <NativeSelect
                    disabled={financialLock}
                    value={currency}
                    onChange={(event) => changeCurrency(event.target.value as CurrencyCode)}
                  >
                    {currencySchema.options.map((value) => (
                      <option key={value}>{value}</option>
                    ))}
                  </NativeSelect>
                </label>
                <details className="rounded-md border bg-background p-2">
                  <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
                    Exchange rate (optional)
                  </summary>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Uses the default rate unless you enter a custom rate.
                  </p>
                  <div className="mt-3 grid gap-3">
                    {
                      <label className="space-y-1 text-sm">
                        Exchange rate to {dataset.settings.primaryCurrency}
                        <Input
                          disabled={financialLock || samePrimary}
                          value={samePrimary ? "1" : primaryRate}
                          onChange={(event) => setPrimaryRate(event.target.value)}
                          placeholder={String(
                            findExchangeRate(
                              dataset.exchangeRates,
                              currency,
                              dataset.settings.primaryCurrency,
                              dateTimeLocalToIso(occurredAtLocal),
                            ) ?? "Enter exchange rate",
                          )}
                          inputMode="decimal"
                        />
                      </label>
                    }
                    {accountId &&
                      dataset.accounts.find((item) => item.id === accountId)?.currency !==
                        currency && (
                        <label className="space-y-1 text-sm">
                          Account amount (
                          {dataset.accounts.find((item) => item.id === accountId)?.currency}
                          )
                          <Input
                            disabled={financialLock || usesLimit}
                            value={
                              usesLimit
                                ? String(
                                    Number(
                                      (
                                        numericAmount * Number(exchangeRateToLimitCurrency || 0)
                                      ).toFixed(2),
                                    ),
                                  )
                                : accountAmount
                            }
                            onChange={changeAccountAmount}
                            inputMode="decimal"
                            placeholder="Calculated using the historical rate"
                          />
                        </label>
                      )}
                    {type === "transfer" && (
                      <label className="space-y-1 text-sm">
                        Received amount (
                        {
                          dataset.accounts.find((item) => item.id === destinationAccountId)
                            ?.currency
                        }
                        )
                        <Input
                          disabled={financialLock}
                          value={destinationAmount}
                          onChange={changeDestinationAmount}
                          inputMode="decimal"
                          placeholder="Calculated using the historical rate"
                        />
                      </label>
                    )}
                    {creditCardId && (
                      <label className="space-y-1 text-sm">
                        Exchange rate to card limit currency
                        <Input
                          disabled={financialLock || sameLimit}
                          value={sameLimit ? "1" : exchangeRateToLimitCurrency}
                          onChange={(event) => setExchangeRateToLimitCurrency(event.target.value)}
                          inputMode="decimal"
                        />
                      </label>
                    )}
                  </div>
                </details>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-2">
                <span className="text-sm font-medium">
                  {type === "expense" && creditCardId
                    ? "Account (optional for card purchases)"
                    : "Account"}
                </span>
                <NativeSelect
                  disabled={financialLock}
                  value={accountId}
                  onChange={changeSourceAccount}
                >
                  {!(type === "expense" && creditCardId && editingRecord?.accountId) && (
                    <option value="">
                      {type === "expense" && creditCardId ? "Card only" : "Choose account"}
                    </option>
                  )}
                  {dataset.accounts
                    .filter((account) => account.isActive && account.isVisible)
                    .map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.name}
                      </option>
                    ))}
                </NativeSelect>
              </label>
              {type === "transfer" ? (
                <label className="block space-y-2">
                  <span className="text-sm font-medium">Destination account</span>
                  <NativeSelect
                    disabled={financialLock}
                    value={destinationAccountId}
                    onChange={changeDestinationAccount}
                  >
                    <option value="">Choose destination account</option>
                    {dataset.accounts
                      .filter(
                        (account) =>
                          account.isActive && account.isVisible && account.id !== accountId,
                      )
                      .map((account) => (
                        <option key={account.id} value={account.id}>
                          {account.name}
                        </option>
                      ))}
                  </NativeSelect>
                </label>
              ) : (
                <CategoryField
                  kind={editingLinkedRefund ? "expense" : type}
                  categories={categories}
                  value={categoryId}
                  onChange={setCategoryId}
                />
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {
                <label className="block space-y-2">
                  <span className="text-sm font-medium">Date and time</span>
                  <DateTimeInput
                    disabled={financialLock}
                    value={occurredAtLocal}
                    onChange={(event) => setOccurredAtLocal(event.target.value)}
                  />
                </label>
              }
              <label className="block space-y-2">
                <span className="text-sm font-medium">Counterparty</span>
                <Input
                  value={counterpartyName}
                  onChange={(event) => setCounterpartyName(event.target.value)}
                  placeholder="Name"
                />
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="min-w-0 space-y-2">
                <label htmlFor={paymentId} className="text-sm font-medium">
                  Payment type
                </label>
                <div className="flex gap-2">
                  <NativeSelect
                    id={paymentId}
                    disabled={financialLock}
                    value={creditCardId ? `card:${creditCardId}` : paymentType}
                    onChange={(event) => {
                      const value = event.target.value;
                      model.applyPlan();
                      if (value.startsWith("card:")) {
                        const nextCardId = value.slice(5);
                        const card = dataset.creditCards.find((item) => item.id === nextCardId);
                        setCreditCardId(nextCardId);
                        setPaymentType("credit");
                        changeCurrency(card?.limitCurrency ?? "UYU");
                        setExchangeRateToLimitCurrency("1");
                        return;
                      }
                      setCreditCardId("");
                      setPaymentType(value as PaymentType);
                      const nextAccountId = accountId || defaultAccountId(dataset);
                      setAccountId(nextAccountId);
                      const account = dataset.accounts.find((item) => item.id === nextAccountId);
                      if (account) changeCurrency(account.currency);
                    }}
                    className={installmentCard ? "min-w-0 flex-1 px-2 text-[13px]" : undefined}
                  >
                    <option value="cash">{paymentTypeLabels.cash}</option>
                    <option value="debit">{paymentTypeLabels.debit}</option>
                    {dataset.creditCards
                      .filter(
                        (card) =>
                          (type === "expense" && card.isActive) ||
                          (financialLock && card.id === creditCardId),
                      )
                      .map((card) => (
                        <option key={card.id} value={`card:${card.id}`}>
                          Credit **** {card.lastFour} - {card.name}
                        </option>
                      ))}
                    <option value="transfer">{paymentTypeLabels.transfer}</option>
                    <option value="other">{paymentTypeLabels.other}</option>
                  </NativeSelect>
                  {installmentCard && (
                    <InstallmentButton
                      iconOnly
                      card={installmentCard}
                      walletId={
                        editingRecord?.linkedCardRecordKind === "purchase" &&
                        editingRecord.creditCardId === creditCardId
                          ? editingRecord.id
                          : undefined
                      }
                      count={editingRecord?.installmentCount}
                      paid={editingRecord?.installmentsPaid}
                      highlight={editingRecord?.billedInstallments?.map((part) => part.number)}
                      runAction={model.runAction}
                      onSaved={model.savedPlanChanged}
                      draft={
                        financialLock
                          ? undefined
                          : {
                              amount: numericAmount,
                              currency,
                              occurredAt:
                                originalTime ??
                                (occurredAtLocal ? dateTimeLocalToIso(occurredAtLocal) : ""),
                              name: counterpartyName,
                              initial: model.installments,
                              hint,
                              apply: model.applyPlan,
                            }
                      }
                    />
                  )}
                </div>
                {installmentCard && model.installments && (
                  <div className="rounded-lg bg-primary/10 p-2.5 text-xs">
                    <p role="status">
                      {model.staleSchedule
                        ? "The purchase changed. Review the schedule again before saving."
                        : model.installments.count +
                          " installments · " +
                          formatMoney(numericAmount, currency) +
                          " total. Save the record to apply."}
                    </p>
                    <button
                      type="button"
                      className="mt-1 py-1 font-medium text-primary underline"
                      onClick={() => model.applyPlan()}
                    >
                      Remove schedule
                    </button>
                  </div>
                )}
                {installmentCard && hint && !model.installments && !financialLock && (
                  <p className="text-xs text-muted-foreground">
                    Bank notice suggests {hint} installments. Open the calendar to review.
                  </p>
                )}
              </div>
              {type !== "transfer" ? (
                <div className="space-y-2">
                  <span className="text-sm font-medium">Goals</span>
                  <div className="flex min-h-10 flex-wrap gap-2 rounded-md border bg-background p-2">
                    {dataset.goals
                      .filter(
                        (goal) =>
                          goal.status === "active" ||
                          goalAssociations.some((association) => association.goalId === goal.id),
                      )
                      .map((goal) => {
                        const association = goalAssociations.find(
                          (item) => item.goalId === goal.id,
                        );

                        return (
                          <button
                            key={goal.id}
                            type="button"
                            onClick={() =>
                              setGoalAssociations((current) =>
                                association
                                  ? current.filter((item) => item.goalId !== goal.id)
                                  : [
                                      ...current,
                                      {
                                        goalId: goal.id,
                                        assignmentSource: "manual",
                                        useReserved: !editingId,
                                        reserveIncome: true,
                                      },
                                    ],
                              )
                            }
                            className={
                              association
                                ? "rounded-md border px-2 py-1 text-xs font-medium text-white"
                                : "rounded-md border px-2 py-1 text-xs text-muted-foreground"
                            }
                            style={
                              association
                                ? {
                                    backgroundColor: goal.color,
                                    borderColor: goal.color,
                                  }
                                : undefined
                            }
                          >
                            {goal.name}
                            {association?.assignmentSource === "date_rule" ? " · automatic" : ""}
                          </button>
                        );
                      })}
                    {dataset.goals.length === 0 ? (
                      <span className="text-xs text-muted-foreground">No active goals</span>
                    ) : null}
                  </div>
                  {goalAssociations.map((association) => {
                    const goal = dataset.goals.find((item) => item.id === association.goalId);
                    if (!goal) return null;
                    const key = type === "income" ? "reserveIncome" : "useReserved";

                    return (
                      <div key={goal.id} className="space-y-2 rounded-md border p-2">
                        <label className="flex items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={association[key]}
                            onChange={(event) =>
                              updateGoalAssociation(goal.id, {
                                [key]: event.target.checked,
                              })
                            }
                          />
                          {type === "income" ? "Reserve this income again" : "Use reserved funds"} ·{" "}
                          {goal.name}
                        </label>
                        <label className="block space-y-1 text-xs text-muted-foreground">
                          <span>Amount for this goal</span>
                          <Input
                            value={association.allocatedAmount ?? ""}
                            onChange={(event) => {
                              const value = limitDecimalPlaces(event.target.value);
                              updateGoalAssociation(goal.id, {
                                allocatedAmount: value ? Number(value) : undefined,
                              });
                            }}
                            type="number"
                            min="0"
                            max={amount || undefined}
                            step="0.01"
                            placeholder={
                              amount
                                ? `Entire record (${formatMoney(numericAmount, currency)})`
                                : "Entire record"
                            }
                          />
                          {association.allocatedAmount !== undefined &&
                          association.allocatedAmount > numericAmount ? (
                            <span className="text-red-600">Cannot exceed the record amount.</span>
                          ) : null}
                        </label>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div />
              )}
            </div>

            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Status</legend>
              <div className="grid grid-cols-2 gap-2 rounded-md bg-secondary p-1 sm:grid-cols-4">
                {(["cleared", "pending", "needs_review", "cancelled"] as PaymentStatus[]).map(
                  (item) => (
                    <button
                      key={item}
                      type="button"
                      aria-label={`Set status to ${paymentStatusLabels[item]}`}
                      aria-pressed={paymentStatus === item}
                      disabled={
                        Boolean(editingLinkedRefund) || (financialLock && item === "cancelled")
                      }
                      onClick={() => {
                        if (item === "cancelled") model.applyPlan();
                        setPaymentStatus(item);
                      }}
                      className={
                        paymentStatus === item
                          ? "rounded-md bg-background px-2 py-2 text-sm font-medium shadow-sm"
                          : "rounded-md px-2 py-2 text-sm text-muted-foreground hover:bg-background/60"
                      }
                    >
                      {paymentStatusLabels[item]}
                    </button>
                  ),
                )}
              </div>
            </fieldset>

            <label className="block space-y-2">
              <span className="text-sm font-medium">Notes</span>
              <Textarea
                rows={4}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Optional description"
              />
            </label>
            {editingRecord && <ImportHistory record={editingRecord} />}

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
              {editingId ? (
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={financialLock}
                    onClick={() => {
                      finishAction(handleDeleteEditingRecord());
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                    Archive
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    aria-label="Duplicate record"
                    onClick={duplicateEditingRecord}
                  >
                    <Copy className="h-4 w-4" />
                    Duplicate
                  </Button>
                </div>
              ) : (
                <Button type="button" variant="outline" onClick={closeRecordDialog}>
                  <X className="h-4 w-4" />
                  Cancel
                </Button>
              )}
              <Button type="submit" disabled={!canSubmit}>
                {editingId ? <Save className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                {editingId ? "Save changes" : "Add"}
              </Button>
            </div>
          </fieldset>
        </form>
        {model.confirmationProps.open && <ConfirmDialog {...model.confirmationProps} />}
      </DialogContent>
    </Dialog>
  );
}
