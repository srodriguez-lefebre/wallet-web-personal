import { formatMoney, scaleMoney } from "@shared/money";
import { format, parseISO } from "date-fns";
import { Archive, Pencil, RotateCcw } from "lucide-react";
import { useId, useState } from "react";
import { Link } from "react-router-dom";

import { InstallmentButton } from "./Installments";

import type { CreditCard } from "@shared/types";
import type { CardActivity } from "@shared/card-read-contract";
import type { useActionToast } from "@/lib/use-action-toast";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog, Field, FormDialog, Input, MoneyInput } from "@/components/ui/form";
import { useConfirmDialog } from "@/hooks/use-confirm-dialog";
import { useWallet } from "@/providers/wallet-provider";

type Movement = CardActivity["movements"][number];
type Payment = CardActivity["payments"][number];
type Props = {
  card: CreditCard;
  movements: Movement[];
  payments: Payment[];
  edit: (item: Movement) => void;
  runAction: ReturnType<typeof useActionToast>["runAction"];
};
const day = (date: string) => format(parseISO(date), "dd/MM/yyyy");

export function CardHistory({ card, movements, payments, edit, runAction }: Props) {
  const { dataset, deleteCreditCardRecord, deleteCreditCardPayment } = useWallet();
  const [now] = useState(Date.now);
  const { confirm, confirmationProps } = useConfirmDialog();
  const [refund, setRefund] = useState<Movement>();
  function account(payment: Payment) {
    const bank = dataset.accounts.find((a) => a.id === payment.accountId);
    return bank && payment.accountAmount
      ? bank.name + " · " + formatMoney(payment.accountAmount, bank.currency)
      : payment.accountId
        ? "Archived account"
        : "External payment";
  }
  async function voidPayment(payment: Payment) {
    const amount = formatMoney(payment.amount, payment.currency);
    const bankImpact = payment.accountId
      ? "The account debit will be reversed."
      : "No bank account will be changed.";
    if (
      !(await confirm({
        title: "Void payment?",
        description:
          amount +
          " · " +
          account(payment) +
          ". " +
          bankImpact +
          " " +
          (payment.statementId
            ? "The statement balance will be recalculated."
            : "The unassigned credit will be removed.") +
          " You can restore this payment in Settings.",
        confirmLabel: "Void payment",
      }))
    )
      return;
    await runAction(() => deleteCreditCardPayment(card.id, payment.id), {
      singleFlight: "void-payment:" + payment.id,
      processing: "Voiding payment…",
      success: "Payment voided",
      error: "Could not void payment",
    });
  }
  async function archive(m: Movement) {
    if (
      !(await confirm({
        title: "Archive movement?",
        description:
          formatMoney(m.amount, m.currency) +
          " will be removed from card totals. Linked account balances will be recalculated. Restore it in Settings.",
        confirmLabel: "Archive movement",
      }))
    )
      return;
    await runAction(() => deleteCreditCardRecord(card.id, m.id), {
      singleFlight: "archive-movement:" + m.id,
      processing: "Archiving movement…",
      success: "Movement archived",
      error: "Could not archive movement",
    });
  }
  return (
    <>
      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle>Movements</CardTitle>
          </CardHeader>
          <CardContent className="divide-y">
            {!movements.length && (
              <p className="text-sm text-muted-foreground">No card movements yet.</p>
            )}
            {movements.map((m) => (
              <article key={m.id} className="min-w-0 space-y-2 py-3 text-sm first:pt-0">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <p className="font-semibold">
                      {m.counterpartyName || m.note || "Card movement"}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {day(m.occurredAt)} ·{" "}
                      {m.walletRecordId ? (
                        <Link
                          className="font-medium text-primary hover:underline"
                          state={{ fromWallet: true }}
                          to={"/records?recordId=" + m.walletRecordId}
                        >
                          Linked to Records
                        </Link>
                      ) : (
                        "Card only"
                      )}
                    </p>
                  </div>
                  <strong className="tabular-nums">
                    {m.kind === "refund" ? "+" : "−"}
                    {formatMoney(m.installment?.total ?? m.amount, m.currency)}
                  </strong>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {m.kind === "purchase" && (card.isActive || m.installment) && (
                    <div className="mr-auto">
                      <InstallmentButton
                        card={card}
                        movementId={m.id}
                        count={m.installment?.count}
                        paid={m.settledParts}
                        runAction={runAction}
                      />
                    </div>
                  )}
                  {m.kind === "purchase" && !m.installment && (m.refundable ?? m.amount) > 0 && (
                    <Button variant="outline" size="sm" title="Refund" onClick={() => setRefund(m)}>
                      <RotateCcw size={14} />
                      Refund
                    </Button>
                  )}
                  {!m.walletRecordId && !m.installment && (
                    <>
                      <Button
                        size="icon"
                        variant="ghost"
                        title="Edit"
                        aria-label={"Edit " + (m.counterpartyName || "movement")}
                        onClick={() => edit(m)}
                      >
                        <Pencil size={16} />
                      </Button>
                      {!m.locked && (
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={"Archive " + (m.counterpartyName || "movement")}
                          onClick={() => void archive(m)}
                        >
                          <Archive size={16} />
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </article>
            ))}
          </CardContent>
        </Card>
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle>Payments</CardTitle>
          </CardHeader>
          <CardContent className="divide-y">
            {!payments.length && <p className="text-sm text-muted-foreground">No payments yet.</p>}
            {payments.map((p) => (
              <article
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm first:pt-0"
              >
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <strong>{formatMoney(p.amount, p.currency)}</strong>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {day(p.occurredAt)} · {account(p)}
                  </p>
                  {!p.statementId && <Badge variant="warning">Unassigned credit</Badge>}
                  {Date.parse(p.occurredAt) > now && <Badge variant="info">Scheduled</Badge>}
                  {p.note && <p className="mt-1 text-muted-foreground">{p.note}</p>}
                </div>
                <Button size="sm" variant="outline" onClick={() => void voidPayment(p)}>
                  Void
                </Button>
              </article>
            ))}
          </CardContent>
        </Card>
      </div>
      {confirmationProps.open && <ConfirmDialog {...confirmationProps} />}
      {refund && (
        <RefundDialog original={refund} close={() => setRefund(undefined)} runAction={runAction} />
      )}
    </>
  );
}

function RefundDialog({
  original,
  runAction,
  close,
}: {
  original: Movement;
  runAction: Props["runAction"];
  close: () => void;
}) {
  const { addCreditCardRefund } = useWallet();
  const max = original.refundable ?? original.amount;
  const [input, setInput] = useState(String(max));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const id = useId();
  const amount = Number(input);
  const limitAmount = scaleMoney(amount, original.exchangeRateToLimitCurrency);
  const valid = amount > 0 && amount <= max && limitAmount > 0;
  async function save() {
    if (!valid || busy) return;
    setBusy(true);
    const result = await runAction(
      () =>
        addCreditCardRefund(original.creditCardId, {
          kind: "refund",
          originalRecordId: original.id,
          amount,
          currency: original.currency,
          amountInLimitCurrency: limitAmount,
          exchangeRateToLimitCurrency: original.exchangeRateToLimitCurrency,
          categoryId: original.categoryId,
          counterpartyName: original.counterpartyName,
          note: note.trim() || "Purchase refund",
          accountImpactAtCreation: false,
          occurredAt: new Date().toISOString(),
        }),
      {
        singleFlight: "refund:" + original.id,
        processing: "Saving refund…",
        success: "Refund saved",
        error: "Could not save refund",
      },
    );
    setBusy(false);
    if (result.ok) close();
    else setError(result.error.message);
  }
  return (
    <FormDialog
      open
      onOpenChange={close}
      title="Record refund"
      description={
        (original.counterpartyName || "Purchase") +
        " · " +
        formatMoney(max, original.currency) +
        " refundable"
      }
      saveLabel="Record refund"
      canSubmit={valid}
      onSubmit={save}
      busy={busy}
      error={error}
      fieldsClassName="grid gap-4"
    >
      <Field
        label="Refund amount"
        htmlFor={id + "-amount"}
        error={amount > max ? "This exceeds the refundable amount." : undefined}
      >
        <MoneyInput value={input} id={id + "-amount"} onValueChange={setInput} />
      </Field>
      <Field label="Reason" htmlFor={id + "-note"}>
        <Input
          id={id + "-note"}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Optional details"
        />
      </Field>
      <p className="rounded-lg bg-muted p-3 text-sm">
        This reduces the original charge.{" "}
        {original.accountImpactAtCreation
          ? "Only an unpaid reservation returns to the account. "
          : ""}
        Paid amounts cover other purchases on the same statement. Any excess stays as card credit.
      </p>
    </FormDialog>
  );
}
