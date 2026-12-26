import { billingDate } from "@shared/card-cycle";
import { formatMoney, roundMoney } from "@shared/money";
import { useId, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";

import { InstallmentButton } from "./Installments";

import type { CardActivity } from "@shared/card-read-contract";
import type { CreditCard } from "@shared/types";
import type { useActionToast } from "@/lib/use-action-toast";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect, Input, Field } from "@/components/ui/form";
import { useWallet } from "@/providers/wallet-provider";
import { limitDecimalPlaces, formatCalendarDate } from "@/lib/utils";
import { finishAction } from "@/lib/async-event";

type Props = {
  card: CreditCard;
  statements: CardActivity["statements"];
  ready: boolean;
  runAction: ReturnType<typeof useActionToast>["runAction"];
};
export function StatementPanel({ card, statements, ready, runAction }: Props) {
  const [params, setParams] = useSearchParams();
  const [bankId, setBankId] = useState("");
  const selected =
    statements.find((item) => item.statement.id === params.get("statementId")) ??
    statements
      .filter((item) => item.dueAmountInLimitCurrency > 0)
      .sort((a, b) => Date.parse(a.statement.dueAt) - Date.parse(b.statement.dueAt))[0] ??
    statements[0];
  const money = (value: number) => formatMoney(value, card.limitCurrency);
  const status =
    !selected || selected.dueAmountInLimitCurrency <= 0
      ? "Settled"
      : selected.statement.status === "overdue"
        ? "Overdue"
        : selected.paidAmountInLimitCurrency > 0
          ? "Partially paid"
          : "Pending";
  const remaining = selected
    ? roundMoney(Math.max(0, selected.dueAmountInLimitCurrency - selected.upcomingPayments))
    : 0;
  return (
    <Card className="min-w-0">
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle>Statement</CardTitle>
          <Badge
            variant={status === "Settled" ? "success" : status === "Overdue" ? "danger" : "warning"}
          >
            {status}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {selected ? (
          <>
            <NativeSelect
              aria-label="Select statement"
              value={selected.statement.id}
              onChange={(event) => {
                const next = new URLSearchParams(params);
                next.set("statementId", event.target.value);
                void setParams(next, { replace: true });
              }}
            >
              {statements.map(({ statement }) => (
                <option key={statement.id} value={statement.id}>
                  {formatCalendarDate(
                    billingDate(statement.cycleEnd, statement.billingTimeZone),
                    "short",
                  )}{" "}
                  · Due{" "}
                  {formatCalendarDate(
                    billingDate(statement.dueAt, statement.billingTimeZone),
                    "short",
                  )}
                </option>
              ))}
            </NativeSelect>
            <div className="rounded-xl bg-primary/[0.07] p-4">
              <p className="text-sm font-medium">
                Amount due ·{" "}
                {formatCalendarDate(
                  billingDate(selected.statement.dueAt, selected.statement.billingTimeZone),
                  "short",
                )}
              </p>
              <p className="mt-1 break-words text-3xl font-bold tracking-tight tabular-nums">
                {money(selected.dueAmountInLimitCurrency)}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                Total {money(selected.totalAmountInLimitCurrency)} · paid{" "}
                {money(selected.paidAmountInLimitCurrency)}
              </p>
              {selected.upcomingPayments > 0 && (
                <p className="mt-2 text-sm">
                  Scheduled {money(selected.upcomingPayments)} · still payable {money(remaining)}
                </p>
              )}
              {selected.currencyBreakdown.some((item) => item.currency !== card.limitCurrency) && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {selected.currencyBreakdown.map((item) => (
                    <Badge key={item.currency} variant="muted">
                      {formatMoney(item.amount, item.currency)}
                    </Badge>
                  ))}
                </div>
              )}
            </div>
            {selected.installments.length > 0 && (
              <ul className="divide-y">
                {selected.installments.map((item) => (
                  <li
                    key={item.id}
                    className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2 text-sm"
                  >
                    <span className="min-w-0 flex-1 break-words">
                      {item.name} · {item.number}/{item.count}
                    </span>
                    <strong>{formatMoney(item.amount, item.currency)}</strong>
                    <InstallmentButton
                      iconOnly
                      card={card}
                      movementId={item.id}
                      count={item.count}
                      highlight={[item.number]}
                      runAction={runAction}
                    />
                  </li>
                ))}
              </ul>
            )}
            {remaining > 0 && (
              <PaymentForm
                key={selected.statement.id}
                bankId={bankId}
                setBankId={setBankId}
                statementId={selected.statement.id}
                card={card}
                remaining={remaining}
                runAction={runAction}
                ready={ready}
              />
            )}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">No closed statement pending</p>
        )}
      </CardContent>
    </Card>
  );
}

type PaymentProps = Omit<Props, "statements"> & {
  statementId: string;
  bankId: string;
  setBankId: (id: string) => void;
  remaining: number;
};
function PaymentForm({
  statementId,
  remaining,
  card,
  runAction,
  ready,
  bankId,
  setBankId,
}: PaymentProps) {
  const { dataset, payCreditCardStatement } = useWallet();
  const id = useId();
  const [amount, setAmount] = useState("");
  const [converted, setConverted] = useState("");
  const request = useRef<{
    fingerprint: string;
    idempotencyKey: string;
    occurredAt: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const bank = dataset.accounts.find((a) => a.id === bankId);
  const same = bank?.currency === card.limitCurrency;
  const bankAmount = same ? amount : converted;
  const valid =
    ready &&
    !busy &&
    Number(amount) > 0 &&
    Number(amount) <= remaining &&
    (!bankId || (bank && Number(bankAmount) > 0));
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid) return;
    const fingerprint = JSON.stringify([statementId, Number(amount), bankId, Number(bankAmount)]);
    if (request.current?.fingerprint !== fingerprint)
      request.current = {
        fingerprint,
        idempotencyKey: crypto.randomUUID(),
        occurredAt: new Date().toISOString(),
      };
    const attempt = request.current;
    setBusy(true);
    const result = await runAction(
      () =>
        payCreditCardStatement(card.id, statementId, {
          amount: Number(amount),
          amountInLimitCurrency: Number(amount),
          currency: card.limitCurrency,
          accountId: bankId || undefined,
          accountAmount: bankId ? Number(bankAmount) : undefined,
          idempotencyKey: attempt.idempotencyKey,
          occurredAt: attempt.occurredAt,
        }),
      {
        singleFlight: "pay:" + statementId,
        processing: "Paying statement…",
        success: "Payment saved",
        error: "Could not save payment",
      },
    );
    setBusy(false);
    if (result.ok) {
      request.current = null;
      setAmount("");
      setConverted("");
    }
  }
  return (
    <form
      className="grid min-w-0 gap-3 border-t pt-4"
      onSubmit={(event) => finishAction(submit(event))}
    >
      <h3 className="font-semibold">Pay statement</h3>
      <Field
        htmlFor={id + "-amount"}
        label={"Payment amount · " + card.limitCurrency}
        error={Number(amount) > remaining ? "This exceeds the unpaid amount." : undefined}
      >
        <div className="flex gap-2">
          <Input
            id={id + "-amount"}
            inputMode="decimal"
            placeholder={"Amount in " + card.limitCurrency}
            value={amount}
            onChange={(e) => setAmount(limitDecimalPlaces(e.target.value))}
          />
          <Button type="button" variant="outline" onClick={() => setAmount(String(remaining))}>
            Full
          </Button>
        </div>
      </Field>
      <Field label="Payment account" htmlFor={id + "-source"}>
        <NativeSelect
          id={id + "-source"}
          value={bankId}
          onChange={(e) => {
            setBankId(e.target.value);
            setConverted("");
          }}
        >
          <option value="">External payment</option>
          {dataset.accounts
            .filter((a) => a.isActive && a.isVisible)
            .map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} · {a.currency}
              </option>
            ))}
        </NativeSelect>
      </Field>
      {bank && (
        <Field
          label={"Account amount · " + bank.currency}
          htmlFor={id + "-bank"}
          description="Only the share that wasn’t reserved at purchase will be debited."
        >
          <Input
            id={id + "-bank"}
            placeholder="Amount debited"
            disabled={same}
            value={bankAmount}
            inputMode="decimal"
            onChange={(e) => setConverted(limitDecimalPlaces(e.target.value))}
          />
        </Field>
      )}
      <Button type="submit" disabled={!valid}>
        {busy ? "Saving…" : "Save payment"}
      </Button>
    </form>
  );
}
