import { schedule } from "@shared/card-installments";
import { creditCardRemainingPurchases } from "@shared/cards";
import { formatMoney } from "@shared/money";
import { CalendarRange } from "lucide-react";
import { useState } from "react";

import type { CreditCard, CreditCardRecord, WalletDataset } from "@shared/types";
import type { useActionToast } from "@/lib/use-action-toast";

import { Button } from "@/components/ui/button";
import { FormDialog, Input } from "@/components/ui/form";
import { useCard } from "@/hooks/wallet-entities";
import { useWalletData } from "@/providers/wallet-query-provider";

type Props = {
  card: CreditCard;
  movementId?: string;
  walletId?: string;
  count?: number;
  paid?: number;
  runAction: ReturnType<typeof useActionToast>["runAction"];
};
type Ledger = Pick<
  WalletDataset,
  "creditCardRecords" | "creditCardPayments" | "creditCardPaymentAllocations"
>;
const month = (date: string) =>
  new Date(date).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
function balances(data: Ledger) {
  return new Map(
    creditCardRemainingPurchases(
      data.creditCardRecords,
      data.creditCardPayments.filter((p) => Date.parse(p.occurredAt) <= Date.now()),
      data.creditCardPaymentAllocations,
    ).map((p) => [p.id, p.paidInLimitCurrency]),
  );
}

export function InstallmentButton(props: Props) {
  const [open, setOpen] = useState(false);
  if (props.walletId && props.count === undefined)
    return (
      <div className="relative shrink-0" onSubmit={(event) => event.stopPropagation()}>
        <button
          type="button"
          aria-label="Installments"
          aria-haspopup="dialog"
          aria-expanded={open}
          className="peer grid size-10 place-items-center rounded-md border border-input bg-background transition-colors hover:border-primary/35 hover:bg-primary/[0.08] hover:text-primary focus-visible:text-primary focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => setOpen(true)}
        >
          <CalendarRange size={18} aria-hidden="true" />
        </button>
        {!open && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-full right-0 z-10 mb-1.5 hidden rounded-md bg-foreground px-2 py-1 text-xs font-medium text-background peer-hover:block peer-focus-visible:block"
          >
            Installments
          </span>
        )}
        {open && <LoadPlan {...props} close={() => setOpen(false)} />}
      </div>
    );
  return (
    <>
      <button
        type="button"
        title={
          props.paid !== undefined ? `${props.paid} of ${props.count} installments paid` : undefined
        }
        className="my-1 inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary transition hover:bg-primary/20"
        onClick={() => setOpen(true)}
      >
        <CalendarRange size={14} />
        {props.paid !== undefined
          ? `${props.paid}/${props.count} paid`
          : props.count
            ? props.count + " installments"
            : "Set installments"}
      </button>
      {open && <LoadPlan {...props} close={() => setOpen(false)} />}
    </>
  );
}
function LoadPlan(props: Props & { close: () => void }) {
  const { ledger } = useCard(props.card.id);
  const row = ledger.data?.creditCardRecords.find((m) =>
    props.movementId ? m.id === props.movementId : m.walletRecordId === props.walletId,
  );
  if (!row || !ledger.data)
    return (
      <FormDialog
        open
        title="Installments"
        description={
          ledger.isPending ? "Loading purchase..." : "Purchase unavailable. Refresh and retry."
        }
        onOpenChange={props.close}
        canSubmit={false}
        onSubmit={() => undefined}
      />
    );
  return <Plan {...props} row={row} data={ledger.data} />;
}
function Plan({
  card,
  row,
  close,
  runAction,
  data,
}: Props & { row: CreditCardRecord; close: () => void; data: Ledger }) {
  const { mutations } = useWalletData();
  const plan = row.installment,
    total = plan?.total ?? row.amount;
  const [value, setValue] = useState(String(plan?.count ?? 3)),
    [deferred, setDeferred] = useState(plan?.deferred ?? false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const count = Number(value),
    money = (amount: number) => formatMoney(amount, row.currency);
  const valid =
    Number.isInteger(count) && count >= 2 && count <= 60 && Math.round(total * 100) >= count;
  const existing = data.creditCardRecords
    .filter((m) => m.installment?.root === row.id)
    .sort((a, b) => a.installment!.number - b.installment!.number);
  const paid = balances(data);
  const locked =
    data.creditCardRecords.some((m) => m.originalRecordId === row.id) ||
    data.creditCardPayments.some(
      (p) => p.statementId && [row, ...existing].some((m) => m.statementId === p.statementId),
    );
  const unchanged = plan && plan.count === count && plan.deferred === deferred;
  const parts = unchanged
    ? existing.map((m) => ({ ...m.installment!, amount: m.amount }))
    : valid
      ? schedule(card, row.occurredAt, total, count, deferred)
      : [];
  const completed = existing.filter(
    (m) => (paid.get(m.id) ?? 0) >= m.amountInLimitCurrency - 0.00001,
  ).length;
  const undo = !!plan && value === "1";
  async function save() {
    if (busy || locked || (!valid && !undo)) return;
    setBusy(true);
    const result = await runAction(
      () =>
        mutations["cardRecords.installments"]({
          params: { id: card.id, recordId: row.id },
          body: { total, count, deferred },
        }),
      {
        singleFlight: "schedule-" + row.id,
        processing: "Updating schedule...",
        success: undo ? "Single charge restored" : "Installments saved",
        error: "Could not update schedule",
      },
    );
    setBusy(false);
    if (result.ok) close();
    else setError(result.error.message);
  }
  return (
    <FormDialog
      open
      title={plan ? "Installment schedule" : "Set installments"}
      description={
        card.name + " •••• " + card.lastFour + " · " + (row.counterpartyName || "Card purchase")
      }
      className="max-h-[90dvh] overflow-y-auto"
      fieldsClassName="min-w-0 space-y-4"
      busy={busy}
      error={error}
      onOpenChange={close}
      saveLabel={undo ? "Restore single charge" : "Save installments"}
      canSubmit={!locked && (undo || valid) && !unchanged}
      onSubmit={save}
    >
      <div className="rounded-xl border border-primary/15 bg-gradient-to-br from-primary/10 to-transparent p-4">
        <div className="flex items-center justify-between text-sm">
          <span>Purchase total</span>
          <strong>{money(total)}</strong>
        </div>
        {parts.length > 0 && (
          <>
            <div className="mt-3 text-2xl font-semibold tracking-tight">
              {money(parts[0]!.amount)}{" "}
              <span className="text-sm font-normal text-muted-foreground">
                {parts.every((p) => p.amount === parts[0]!.amount) ? "/ month" : "/ first month"}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              {month(parts[0]!.due)} – {month(parts.at(-1)!.due)} · Interest free
            </p>
          </>
        )}
        {unchanged && (
          <div className="mt-3 text-xs">
            {completed} of {count} paid
            <div className="mt-1.5 h-1.5 rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary"
                style={{ width: (completed / count) * 100 + "%" }}
              />
            </div>
          </div>
        )}
      </div>
      {locked ? (
        <p className="text-sm text-muted-foreground">
          Payments or refunds have been recorded. This schedule is read-only.
        </p>
      ) : (
        <>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Number of installments</legend>
            <div className="flex gap-1.5">
              {[2, 3, 6, 9, 12].map((n) => (
                <Button
                  key={n}
                  className="flex-1 px-1"
                  type="button"
                  variant={count === n ? "default" : "outline"}
                  aria-pressed={count === n}
                  onClick={() => setValue(String(n))}
                >
                  {n}
                </Button>
              ))}
              <Input
                type="number"
                aria-label="Custom count"
                placeholder="2–60"
                className="w-20"
                min={plan ? 1 : 2}
                max={60}
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            </div>
          </fieldset>
          {!undo && (
            <fieldset>
              <legend className="mb-2 text-sm font-medium">First statement closes</legend>
              <div className="flex gap-2">
                {[false, true].map((next) => (
                  <Button
                    key={String(next)}
                    type="button"
                    className="flex-1"
                    variant={deferred === next ? "default" : "outline"}
                    aria-pressed={deferred === next}
                    onClick={() => setDeferred(next)}
                  >
                    {month(schedule(card, row.occurredAt, total, 1, next)[0]!.close)}
                  </Button>
                ))}
              </div>
            </fieldset>
          )}
          {plan && (
            <button
              type="button"
              className="text-sm text-primary underline"
              onClick={() => setValue(undo ? String(plan.count) : "1")}
            >
              {undo ? "Keep installments" : "Switch to one charge"}
            </button>
          )}
        </>
      )}
      {parts.length > 0 && (
        <details open={!!plan}>
          <summary className="cursor-pointer text-sm font-medium">
            Payment schedule · {count}
          </summary>
          <div className="mt-2 max-h-44 divide-y overflow-y-auto text-sm tabular-nums">
            {parts.map((part, i) => {
              const m = unchanged ? existing[i] : undefined,
                amount = m ? (paid.get(m.id) ?? 0) : 0;
              return (
                <div key={part.close} className="flex justify-between gap-2 py-2">
                  <span className="text-muted-foreground">
                    {i + 1}/{count}
                  </span>
                  <span className="flex-1">Due {part.due.slice(0, 10)}</span>
                  {m && amount > 0 && (
                    <span className="text-emerald-600">
                      {amount >= m.amountInLimitCurrency - 0.00001 ? "Paid" : "Partial"}
                    </span>
                  )}
                  <strong>{money(part.amount)}</strong>
                </div>
              );
            })}
          </div>
        </details>
      )}
      <p className="text-xs text-muted-foreground">
        {undo
          ? "The full purchase will return to its original statement."
          : "The full purchase uses your credit limit. This changes only your Wallet schedule."}
      </p>
    </FormDialog>
  );
}

export function Forecast({ data }: { data: Ledger }) {
  const paid = balances(data);
  const groups = new Map<CreditCardRecord["currency"], Map<string, number>>();
  for (const m of data.creditCardRecords) {
    if (!m.installment) continue;
    const amount =
      Math.round(
        m.amount * 100 * Math.max(0, 1 - (paid.get(m.id) ?? 0) / m.amountInLimitCurrency),
      ) / 100;
    if (!amount) continue;
    const period = m.installment.due.slice(0, 7),
      totals = groups.get(m.currency) ?? new Map<string, number>();
    totals.set(period, (totals.get(period) ?? 0) + amount);
    groups.set(m.currency, totals);
  }
  if (!groups.size) return null;
  return (
    <section className="rounded-xl border bg-card p-5 shadow-sm lg:col-span-2">
      <h2 className="flex items-center gap-2 font-semibold">
        <CalendarRange size={18} className="text-primary" />
        Installments by due month
      </h2>
      {Array.from(groups, ([currency, months]) => (
        <div key={currency} className="mt-3">
          <p className="mb-3 text-sm text-muted-foreground">
            {formatMoney(
              Array.from(months.values()).reduce((a, b) => a + b, 0),
              currency,
            )}{" "}
            remaining
          </p>
          <div className="max-h-56 space-y-3 overflow-auto">
            {Array.from(months)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([key, amount]) => (
                <div key={key} className="flex items-center gap-3 text-xs tabular-nums">
                  <span className="w-16">{month(key + "-01")}</span>
                  <div className="h-2 flex-1 rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: (amount / Math.max(...months.values())) * 100 + "%" }}
                    />
                  </div>
                  <strong className="min-w-20 text-right">{formatMoney(amount, currency)}</strong>
                </div>
              ))}
          </div>
        </div>
      ))}
    </section>
  );
}
