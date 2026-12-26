import { currencySchema } from "@shared/schemas";
import { formatMoney } from "@shared/money";
import { differenceInCalendarDays, format, parseISO } from "date-fns";
import { ArrowLeft, Pencil, Plus, ReceiptText, RotateCcw, Trash2 } from "lucide-react";
import { type FormEvent, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";

import type { CreditCardRecord, CurrencyCode } from "@shared/types";

import { controlClassName as field, Input, DateInput } from "@/components/ui/form/controls";
import { useDraftFields } from "@/hooks/use-draft-fields";
import { PageHeader } from "@/components/page/page-header";
import { ReadState } from "@/components/page/read-state";
import { ActionToast } from "@/components/ui/action-toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { CategoryField } from "@/components/ui/form/wallet-fields";
import { LimitUsageAlert } from "@/components/wallet/limit-usage-alert";
import { Forecast, InstallmentButton } from "@/features/cards/Installments";
import { useCard } from "@/hooks/wallet-entities";
import { finishAction } from "@/lib/async-event";
import { cardStatementBalanceAsOf, selectCardStatement } from "@/lib/cards-presentation";
import { localDateInput } from "@/lib/date-input";
import { useActionToast } from "@/lib/use-action-toast";
import { useWallet } from "@/providers/wallet-provider";

const currencies = currencySchema.options;

export function CardDetailView() {
  const { cardId = "" } = useParams();
  return <CardDetail key={cardId} cardId={cardId} />;
}

function CardDetail({ cardId }: { cardId: string }) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    dataset: reference,
    addCreditCardRecord,
    updateCreditCardRecord,
    addCreditCardRefund,
    deleteCreditCardRecord,
    payCreditCardStatement,
    deleteCreditCardPayment,
  } = useWallet();
  const reads = useCard(cardId);
  const dataset = useMemo(
    () => ({ ...reference, ...reads.ledger.data }),
    [reference, reads.ledger.data],
  );
  const card = reads.card;
  const summary = reads.summary.data;
  const isCardReady =
    Boolean(reads.ledger.data && reads.summary.data) &&
    !reads.ledger.isFetching &&
    !reads.summary.isFetching &&
    !reads.isError;
  const movements = dataset.creditCardRecords.filter((item) => item.creditCardId === cardId);
  const statements = dataset.creditCardStatements.filter((item) => item.creditCardId === cardId);
  const payments = dataset.creditCardPayments.filter((item) => item.creditCardId === cardId);
  const payableStatement = isCardReady
    ? selectCardStatement(dataset, cardId, searchParams.get("statementId"))
    : undefined;
  const payableStatementBalance = useMemo(
    () => (payableStatement ? cardStatementBalanceAsOf(dataset, payableStatement) : null),
    [dataset, payableStatement],
  );
  const [showMovement, setShowMovement] = useState(false);
  const [editingMovementId, setEditingMovementId] = useState<string | null>(null);
  const [
    {
      amount,
      currency,
      rate,
      categoryId,
      counterparty,
      note,
      date,
      impactAccount,
      accountId,
      accountAmount,
    },
    {
      amount: setAmount,
      currency: setCurrency,
      rate: setRate,
      categoryId: setCategoryId,
      counterparty: setCounterparty,
      note: setNote,
      date: setDate,
      impactAccount: setImpactAccount,
      accountId: setAccountId,
      accountAmount: setAccountAmount,
    },
  ] = useDraftFields(() => ({
    amount: "",
    currency: card?.limitCurrency ?? "UYU",
    rate: "1",
    categoryId: "",
    counterparty: "",
    note: "",
    date: format(new Date(), "yyyy-MM-dd"),
    impactAccount: false,
    accountId: "",
    accountAmount: "",
  }));

  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentAccountId, setPaymentAccountId] = useState("");
  const [paymentAccountAmount, setPaymentAccountAmount] = useState("");
  const { toast, runAction } = useActionToast();
  const paymentRequest = useRef<{
    fingerprint: string;
    idempotencyKey: string;
    occurredAt: string;
  } | null>(null);

  if (card && (!summary || !reads.ledger.data))
    return <ReadState label="card" error={reads.isError} />;
  if (!card || !summary) {
    return (
      <Card>
        <CardContent className="py-12 text-center">Card not found.</CardContent>
      </Card>
    );
  }

  function resetMovement() {
    setEditingMovementId(null);
    setAmount("");
    setCurrency(card!.limitCurrency);
    setRate("1");
    setCategoryId("");
    setCounterparty("");
    setNote("");
    setDate(format(new Date(), "yyyy-MM-dd"));
    setImpactAccount(false);
    setAccountId("");
    setAccountAmount("");
  }

  function openNewMovement() {
    resetMovement();
    setShowMovement(true);
  }

  function openEditMovement(movement: CreditCardRecord) {
    setEditingMovementId(movement.id);
    setAmount(String(movement.amount));
    setCurrency(movement.currency);
    setRate(String(movement.exchangeRateToLimitCurrency));
    setCategoryId(movement.categoryId);
    setCounterparty(movement.counterpartyName ?? "");
    setNote(movement.note ?? "");
    setDate(localDateInput(movement.occurredAt));
    setImpactAccount(movement.accountImpactAtCreation);
    setAccountId(movement.accountId ?? "");
    setAccountAmount(movement.accountAmount === undefined ? "" : String(movement.accountAmount));
    setShowMovement(true);
  }

  async function submitMovement(event: FormEvent) {
    event.preventDefault();
    const value = Number(amount);
    const rateValue = Number(rate);
    if (
      value <= 0 ||
      rateValue <= 0 ||
      !categoryId ||
      (impactAccount && (!accountId || Number(accountAmount) <= 0))
    )
      return;
    const original = editingMovementId
      ? movements.find((item) => item.id === editingMovementId)
      : undefined;
    const payload = {
      kind: original?.kind ?? ("purchase" as const),
      originalRecordId: original?.originalRecordId,
      amount: value,
      currency,
      amountInLimitCurrency: value * rateValue,
      exchangeRateToLimitCurrency: rateValue,
      categoryId,
      counterpartyName: counterparty || undefined,
      note: note || undefined,
      accountId: impactAccount ? accountId : undefined,
      accountAmount: impactAccount ? Number(accountAmount) : undefined,
      accountImpactAtCreation: impactAccount,
      occurredAt:
        original && date === localDateInput(original.occurredAt)
          ? original.occurredAt
          : new Date(`${date}T12:00:00`).toISOString(),
    };
    {
      const actionResult = await runAction(
        () =>
          editingMovementId
            ? updateCreditCardRecord(cardId, editingMovementId, payload)
            : addCreditCardRecord(cardId, payload),
        {
          singleFlight: "save-card-movement",
          processing: "Saving movement...",
          success: "Movement saved",
          error: "Could not save movement",
        },
      );
      if (!actionResult.ok) {
        return;
      }
    }
    resetMovement();
    setShowMovement(false);
  }

  async function refund(movementId: string) {
    const original = movements.find((item) => item.id === movementId);
    if (!original) return;
    {
      const actionResult = await runAction(
        () =>
          addCreditCardRefund(cardId, {
            kind: "refund",
            originalRecordId: original.id,
            amount: original.amount,
            currency: original.currency,
            amountInLimitCurrency: original.amountInLimitCurrency,
            exchangeRateToLimitCurrency: original.exchangeRateToLimitCurrency,
            categoryId: original.categoryId,
            counterpartyName: original.counterpartyName,
            note: `Refund: ${original.note ?? original.counterpartyName ?? "movement"}`,
            accountId: original.accountId,
            accountAmount: original.accountAmount,
            accountImpactAtCreation: original.accountImpactAtCreation,
            occurredAt: new Date().toISOString(),
          }),
        {
          singleFlight: `refund:${movementId}`,
          processing: "Saving refund...",
          success: "Refund saved",
          error: "Could not save refund",
        },
      );
      if (!actionResult.ok) {
        return;
      }
    }
  }

  async function submitPayment(event: FormEvent) {
    event.preventDefault();
    if (
      !payableStatement ||
      !payableStatementBalance ||
      payableStatementBalance.dueAmountInLimitCurrency <= 0 ||
      Number(paymentAmount) <= 0 ||
      (paymentAccountId && !(Number(paymentAccountAmount) > 0))
    )
      return;
    const fingerprint = JSON.stringify([
      payableStatement.id,
      Number(paymentAmount),
      paymentAccountId,
      Number(paymentAccountAmount),
    ]);
    if (paymentRequest.current?.fingerprint !== fingerprint)
      paymentRequest.current = {
        fingerprint,
        idempotencyKey: crypto.randomUUID(),
        occurredAt: new Date().toISOString(),
      };
    const request = paymentRequest.current;
    {
      const actionResult = await runAction(
        () =>
          payCreditCardStatement(cardId, payableStatement.id, {
            amount: Number(paymentAmount),
            currency: card!.limitCurrency,
            amountInLimitCurrency: Number(paymentAmount),
            accountId: paymentAccountId || undefined,
            accountAmount: paymentAccountId ? Number(paymentAccountAmount) : undefined,
            idempotencyKey: request.idempotencyKey,
            occurredAt: request.occurredAt,
          }),
        {
          singleFlight: `pay:${payableStatement.id}`,
          processing: "Paying statement...",
          success: "Payment saved",
          error: "Could not save payment",
        },
      );
      if (!actionResult.ok) {
        return;
      }
    }
    paymentRequest.current = null;
    setPaymentAmount("");
    setPaymentAccountAmount("");
  }

  function fillFullPaymentAmount() {
    if (!payableStatementBalance) return;
    const amount = Number(payableStatementBalance.dueAmountInLimitCurrency.toFixed(2));
    const value = String(amount);
    setPaymentAmount(value);
    const account = dataset.accounts.find((item) => item.id === paymentAccountId);
    if (account?.currency === card!.limitCurrency) {
      setPaymentAccountAmount(value);
    }
  }

  return (
    <div className="space-y-6">
      <ActionToast toast={toast} />
      <Button
        variant="ghost"
        onClick={() => {
          void navigate("/cards");
        }}
      >
        <ArrowLeft className="mr-2 h-4 w-4" /> Cards
      </Button>
      <PageHeader
        title={`${card.name} •••• ${card.lastFour}`}
        description={`${card.issuer} · closes day ${card.closingDay} · due day ${card.dueDay}`}
      >
        <Button onClick={openNewMovement}>
          <Plus className="mr-2 h-4 w-4" /> Add movement
        </Button>
      </PageHeader>

      <Dialog open={showMovement} onOpenChange={setShowMovement}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>
              {editingMovementId ? "Edit card movement" : "New card-only movement"}
            </DialogTitle>
            <DialogDescription>
              Card-only movements stay outside Records unless you choose an account impact.
            </DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-4 md:grid-cols-3"
            onSubmit={(event) => {
              finishAction(submitMovement(event));
            }}
          >
            <fieldset disabled={toast?.status === "processing"} className="contents">
              <label className="space-y-2">
                <span className="text-sm font-medium">Amount</span>
                <Input
                  className={field}
                  type="number"
                  step="0.01"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                />
              </label>
              <label className="space-y-2">
                <span className="text-sm font-medium">Currency</span>
                <select
                  className={field}
                  value={currency}
                  onChange={(event) => {
                    const next = event.target.value as CurrencyCode;
                    setCurrency(next);
                    if (next === card.limitCurrency) setRate("1");
                  }}
                >
                  {currencies.map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-2">
                <span className="text-sm font-medium">Rate to {card.limitCurrency}</span>
                <Input
                  className={field}
                  type="number"
                  step="0.000001"
                  value={rate}
                  onChange={(event) => setRate(event.target.value)}
                />
              </label>
              <CategoryField
                kind="expense"
                categories={dataset.categories}
                value={categoryId}
                onChange={setCategoryId}
              />
              <label className="space-y-2">
                <span className="text-sm font-medium">Counterparty</span>
                <Input
                  className={field}
                  value={counterparty}
                  onChange={(event) => setCounterparty(event.target.value)}
                />
              </label>
              <label className="space-y-2">
                <span className="text-sm font-medium">Date</span>
                <DateInput
                  className={field}
                  value={date}
                  onChange={(event) => setDate(event.target.value)}
                />
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={impactAccount}
                  onChange={(event) => setImpactAccount(event.target.checked)}
                />{" "}
                Affect an account now
              </label>
              {impactAccount ? (
                <>
                  <select
                    className={field}
                    value={accountId}
                    onChange={(event) => setAccountId(event.target.value)}
                  >
                    <option value="">Account</option>
                    {dataset.accounts
                      .filter((item) => item.isActive)
                      .map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                  </select>
                  <Input
                    className={field}
                    type="number"
                    step="0.01"
                    placeholder="Account amount"
                    value={accountAmount}
                    onChange={(event) => setAccountAmount(event.target.value)}
                  />
                </>
              ) : null}
              <label className="space-y-2 md:col-span-2">
                <span className="text-sm font-medium">Note</span>
                <Input
                  className={field}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
              </label>
              <div className="flex items-end gap-2">
                <Button type="submit" disabled={toast?.status === "processing"}>
                  Save movement
                </Button>
                <Button type="button" variant="outline" onClick={() => setShowMovement(false)}>
                  Cancel
                </Button>
              </div>
            </fieldset>
          </form>
        </DialogContent>
      </Dialog>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Limit usage</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-2xl font-semibold">
              {formatMoney(summary.usedLimit, card.limitCurrency)}
            </p>
            <Progress value={Math.min(100, summary.utilizationPercent)} />
            {isCardReady && <LimitUsageAlert utilizationPercent={summary.utilizationPercent} />}
            <p className="text-sm text-muted-foreground">
              {formatMoney(summary.availableLimit, card.limitCurrency)} available
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Current cycle</CardTitle>
          </CardHeader>
          <CardContent>
            {summary.currentCycle.map((item) => (
              <p key={item.currency} className="text-xl font-semibold">
                {formatMoney(item.amount, item.currency)}
              </p>
            ))}
            <p className="mt-2 text-xs text-muted-foreground">
              {summary.currentCycleStart} to {summary.currentCycleEnd}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Statement</CardTitle>
            {isCardReady && statements.length > 0 && (
              <label className="block space-y-1 text-sm">
                Select statement
                <select
                  aria-label="Select statement"
                  className={field}
                  value={payableStatement?.id ?? ""}
                  onChange={(event) => {
                    const next = new URLSearchParams(searchParams);
                    next.set("statementId", event.target.value);
                    setSearchParams(next);
                    setPaymentAmount("");
                    setPaymentAccountAmount("");
                    paymentRequest.current = null;
                  }}
                >
                  {!payableStatement && <option value="">Select a closed statement</option>}
                  {[...statements]
                    .sort((a, b) => a.dueAt.localeCompare(b.dueAt))
                    .map((statement) => (
                      <option key={statement.id} value={statement.id}>
                        Cycle {statement.cycleEnd.slice(0, 10)} · Due{" "}
                        {new Date(statement.dueAt).toLocaleDateString()}
                      </option>
                    ))}
                </select>
              </label>
            )}
          </CardHeader>
          <CardContent className="space-y-2">
            {payableStatement &&
              movements
                .filter((m) => m.installment && m.statementId === payableStatement.id)
                .map((m) => (
                  <div className="flex justify-between gap-2 text-xs" key={m.id}>
                    <span>
                      {m.counterpartyName ?? "Installment"} &middot; {m.installment?.number}/
                      {m.installment?.count}
                    </span>
                    <strong>{formatMoney(m.amount, m.currency)}</strong>
                  </div>
                ))}
            <Badge
              variant={
                !payableStatementBalance || payableStatementBalance.dueAmountInLimitCurrency <= 0
                  ? "success"
                  : payableStatement &&
                      differenceInCalendarDays(parseISO(payableStatement.dueAt), new Date()) < 0
                    ? "danger"
                    : "warning"
              }
            >
              {!isCardReady
                ? "Loading history..."
                : !payableStatementBalance || payableStatementBalance.dueAmountInLimitCurrency <= 0
                  ? "Settled"
                  : payableStatement &&
                      differenceInCalendarDays(parseISO(payableStatement.dueAt), new Date()) < 0
                    ? "Overdue"
                    : payableStatementBalance.paidAmountInLimitCurrency > 0
                      ? "Partially paid"
                      : "Pending"}
            </Badge>
            {payableStatement && payableStatementBalance ? (
              <>
                <div>
                  <p className="text-2xl font-semibold">
                    {formatMoney(
                      payableStatementBalance.dueAmountInLimitCurrency,
                      card.limitCurrency,
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground">Amount due</p>
                </div>
                <p className="text-xs text-muted-foreground">
                  Total{" "}
                  {formatMoney(
                    payableStatementBalance.totalAmountInLimitCurrency,
                    card.limitCurrency,
                  )}
                  {payableStatementBalance.paidAmountInLimitCurrency > 0
                    ? ` · paid ${formatMoney(
                        payableStatementBalance.paidAmountInLimitCurrency,
                        card.limitCurrency,
                      )}`
                    : ""}
                </p>
                {payableStatementBalance.currencyBreakdown.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {payableStatementBalance.currencyBreakdown.map((item) => (
                      <Badge key={item.currency} variant="muted">
                        {formatMoney(item.amount, item.currency)}
                      </Badge>
                    ))}
                  </div>
                ) : null}
              </>
            ) : null}
            <p className="text-sm text-muted-foreground">
              {payableStatement
                ? `Due ${payableStatement.dueAt.slice(0, 10)}`
                : isCardReady
                  ? "No closed statement pending"
                  : "Loading complete history..."}
            </p>
          </CardContent>
        </Card>
      </div>

      {payableStatement &&
      payableStatementBalance &&
      payableStatementBalance.dueAmountInLimitCurrency > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Pay statement</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              className="grid gap-4 md:grid-cols-4"
              onSubmit={(event) => {
                finishAction(submitPayment(event));
              }}
            >
              <fieldset disabled={toast?.status === "processing"} className="contents">
                <div className="flex gap-2">
                  <Input
                    className={field}
                    type="number"
                    step="0.01"
                    placeholder={`Amount in ${card.limitCurrency}`}
                    value={paymentAmount}
                    onChange={(event) => setPaymentAmount(event.target.value)}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={fillFullPaymentAmount}
                    disabled={
                      !payableStatementBalance ||
                      payableStatementBalance.dueAmountInLimitCurrency <= 0
                    }
                  >
                    Full
                  </Button>
                </div>
                <select
                  className={field}
                  value={paymentAccountId}
                  onChange={(event) => setPaymentAccountId(event.target.value)}
                >
                  <option value="">External payment</option>
                  {dataset.accounts
                    .filter((item) => item.isActive)
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                </select>
                {paymentAccountId ? (
                  <Input
                    className={field}
                    type="number"
                    step="0.01"
                    placeholder="Amount debited"
                    value={paymentAccountAmount}
                    onChange={(event) => setPaymentAccountAmount(event.target.value)}
                  />
                ) : (
                  <div />
                )}
                <Button
                  type="submit"
                  disabled={
                    toast?.status === "processing" ||
                    !(Number(paymentAmount) > 0) ||
                    Boolean(paymentAccountId && !(Number(paymentAccountAmount) > 0))
                  }
                >
                  Pay
                </Button>
              </fieldset>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Forecast data={dataset} />
        <Card>
          <CardHeader>
            <CardTitle>Movements</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {movements
              .filter((m) => !m.installment || m.installment.number === 1)
              .map((movement) => (
                <div
                  key={movement.id}
                  className="flex flex-wrap items-center justify-between gap-2 border-b pb-3 [overflow-wrap:anywhere]"
                >
                  <div className="flex gap-2">
                    <ReceiptText className="mt-1 h-4 w-4" />
                    <div>
                      <p className="text-sm font-medium">
                        {movement.counterpartyName ?? movement.note ?? "Card movement"}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {format(parseISO(movement.occurredAt), "dd/MM/yyyy")} ·{" "}
                        {movement.walletRecordId ? "Linked to Records" : "Card only"}
                      </p>
                      {movement.kind === "purchase" && card.isActive && (
                        <InstallmentButton
                          card={card}
                          movementId={movement.id}
                          count={movement.installment?.count}
                          runAction={runAction}
                        />
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <p
                      className={
                        movement.kind === "refund" ? "font-medium text-emerald-600" : "font-medium"
                      }
                    >
                      {movement.kind === "refund" ? "+" : "-"}
                      {formatMoney(
                        movement.installment?.total ?? movement.amount,
                        movement.currency,
                      )}
                    </p>
                    {movement.kind === "purchase" && !movement.installment ? (
                      <Button
                        size="icon"
                        variant="ghost"
                        title="Refund"
                        onClick={() => void refund(movement.id)}
                      >
                        <RotateCcw className="h-4 w-4" />
                      </Button>
                    ) : null}
                    {!movement.walletRecordId && !movement.installment ? (
                      <>
                        <Button
                          size="icon"
                          variant="ghost"
                          title="Edit"
                          onClick={() => openEditMovement(movement)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          title="Delete"
                          onClick={() =>
                            void runAction(() => deleteCreditCardRecord(cardId, movement.id), {
                              singleFlight: `delete-movement:${movement.id}`,
                              processing: "Deleting movement...",
                              success: "Movement deleted",
                              error: "Could not delete movement",
                            })
                          }
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>
              ))}
            {movements.length === 0 ? (
              <p className="text-sm text-muted-foreground">No movements yet.</p>
            ) : null}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Payments</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {payments.map((payment) => (
              <div key={payment.id} className="flex items-center justify-between border-b pb-3">
                <div>
                  <p className="text-sm font-medium">
                    {formatMoney(payment.amount, payment.currency)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {format(parseISO(payment.occurredAt), "dd/MM/yyyy")} ·{" "}
                    {payment.accountId ? "Account" : "External"}
                  </p>
                </div>
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={() =>
                    void runAction(() => deleteCreditCardPayment(cardId, payment.id), {
                      singleFlight: `delete-payment:${payment.id}`,
                      processing: "Deleting payment...",
                      success: "Payment deleted",
                      error: "Could not delete payment",
                    })
                  }
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
            {payments.length === 0 ? (
              <p className="text-sm text-muted-foreground">No payments yet.</p>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
