import { schedule } from "@shared/card-installments";
import { formatMoney } from "@shared/money";
import { CalendarRange } from "lucide-react";
import { useRef, useState } from "react";
import { Link } from "react-router-dom";

import { ScheduleTable } from "./ScheduleTable";
import { calendarMonth } from "./calendar-month";

import type { CreditCard, CurrencyCode } from "@shared/types";
import type { CardSchedule } from "@shared/card-read-contract";
import type { PurchasePlan } from "@shared/schemas/records";
import type { useActionToast } from "@/lib/use-action-toast";

import { Button } from "@/components/ui/button";
import { FormDialog, Input } from "@/components/ui/form";
import { Progress } from "@/components/ui/progress";
import { useCardSchedule } from "@/hooks/wallet-entities";
import { useWalletData } from "@/providers/wallet-query-provider";
import { cn } from "@/lib/utils";

type Draft = {
  amount: number;
  currency: CurrencyCode;
  occurredAt: string;
  name: string;
  initial?: PurchasePlan;
  hint?: number;
  apply: (value: PurchasePlan) => void;
};
type Props = {
  card: CreditCard;
  movementId?: string;
  walletId?: string;
  count?: number;
  paid?: number;
  highlight?: number[];
  draft?: Draft;
  iconOnly?: boolean;
  onSaved?: (count: number) => void;
  runAction: ReturnType<typeof useActionToast>["runAction"];
};
type OpenProps = Props & { close: () => void; returnFocus: () => void };
export function InstallmentButton(props: Props) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const returnFocus = () => trigger.current?.focus({ preventScroll: true });
  const icon = props.iconOnly ?? (Boolean(props.draft) || Boolean(props.walletId && !props.count));
  return (
    <div className="relative inline-flex shrink-0" onSubmit={(event) => event.stopPropagation()}>
      {icon ? (
        <>
          <button
            ref={trigger}
            type="button"
            aria-label="Installments"
            aria-haspopup="dialog"
            aria-expanded={open}
            className={cn(
              "peer relative grid size-10 place-items-center rounded-md border border-input bg-background transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring",
              (props.count || props.draft?.initial) &&
                "border-primary/40 bg-primary/10 text-primary",
            )}
            onClick={() => setOpen(true)}
          >
            <CalendarRange size={18} aria-hidden="true" />
            {props.draft?.hint && !props.draft.initial ? (
              <span
                aria-hidden="true"
                className="absolute right-1 top-1 size-1.5 rounded-full bg-primary"
              />
            ) : null}
          </button>
          {!open && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute bottom-full right-0 z-10 mb-1.5 hidden rounded-md bg-foreground px-2 py-1 text-xs font-medium text-background peer-hover:block peer-focus-visible:block"
            >
              Installments
            </span>
          )}
        </>
      ) : (
        <button
          ref={trigger}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          title={
            props.paid !== undefined
              ? props.paid + " of " + props.count + " installments paid"
              : undefined
          }
          className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-primary/10 px-2.5 text-xs font-semibold text-primary transition hover:bg-primary/20"
          onClick={() => setOpen(true)}
        >
          <CalendarRange size={14} aria-hidden="true" />
          {props.paid !== undefined
            ? props.paid + "/" + props.count + " paid"
            : props.count
              ? props.count + " installments"
              : "Set installments"}
        </button>
      )}
      {open &&
        (props.movementId || props.walletId ? (
          <LoadPlan {...props} close={() => setOpen(false)} returnFocus={returnFocus} />
        ) : (
          <Plan {...props} close={() => setOpen(false)} returnFocus={returnFocus} />
        ))}
    </div>
  );
}
function LoadPlan(props: OpenProps) {
  const query = useCardSchedule(
    props.card.id,
    props.movementId ? { movementId: props.movementId } : { walletId: props.walletId! },
  );
  if (!query.data || query.isError)
    return (
      <FormDialog
        open
        readOnly
        title="Installments"
        description={
          query.isPending ? "Loading purchase…" : "Purchase unavailable. Refresh and retry."
        }
        onOpenChange={props.close}
        returnFocus={props.returnFocus}
        onSubmit={() => undefined}
      />
    );
  return <Plan {...props} data={query.data} />;
}
function Plan({
  card,
  close,
  returnFocus,
  runAction,
  data,
  draft,
  highlight,
  onSaved,
}: OpenProps & { data?: CardSchedule }) {
  const { mutations } = useWalletData();
  const row = data?.parts[0]?.movement;
  const plan = row?.installment;
  const locked = data?.lockedReason;
  const preview = !plan && !locked ? draft : undefined;
  const total = preview?.amount ?? plan?.total ?? row?.amount ?? 0;
  const currency = preview?.currency ?? row?.currency ?? card.limitCurrency;
  const occurredAt = preview?.occurredAt ?? row?.occurredAt ?? "";
  const [value, setValue] = useState(
    String(plan?.count ?? preview?.initial?.count ?? preview?.hint ?? 3),
  );
  const [deferred, setDeferred] = useState(plan?.deferred ?? preview?.initial?.deferred ?? false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const count = Number(value);
  const validPurchase =
    total > 0 && Number.isFinite(total) && Number.isFinite(Date.parse(occurredAt));
  const valid =
    validPurchase &&
    Number.isInteger(count) &&
    count >= 2 &&
    count <= 60 &&
    Math.round(total * 100) >= count;
  const unchanged = !!plan && plan.count === count && plan.deferred === deferred;
  const undo = !!plan && value === "1";
  const parts = unchanged
    ? data!.parts.map(({ movement, remaining, paid }) => ({
        ...movement.installment!,
        amount: movement.amount,
        remaining,
        paid,
      }))
    : valid && !locked
      ? schedule(card, occurredAt, total, count, deferred)
      : [];
  const zone = unchanged ? (plan?.billingTimeZone ?? "UTC") : card.billingTimeZone;
  const completed = data?.parts.filter((p) => p.remaining === 0).length ?? 0;
  const outstanding = data?.parts.reduce((sum, p) => sum + p.remaining, 0) ?? 0;
  const payable = data?.parts.find((p) => p.remaining > 0 && p.movement.statementId)?.movement;
  const money = (amount: number) => formatMoney(amount, currency);
  const canSave = !busy && !locked && !unchanged && (valid || undo);
  async function save() {
    if (!canSave) return;
    const expectedClose = parts[0]?.close;
    if (preview) {
      preview.apply({ count, deferred, expectedClose });
      close();
      return;
    }
    if (!row) return;
    setBusy(true);
    const result = await runAction(
      () =>
        mutations["cardRecords.installments"]({
          params: { id: card.id, recordId: row.id },
          body: { total, count, deferred, expectedClose },
        }),
      {
        singleFlight: "schedule-" + row.id,
        processing: "Updating schedule…",
        success: undo ? "Single charge restored" : "Installments saved",
        error: "Could not update schedule",
      },
    );
    setBusy(false);
    if (result.ok) {
      onSaved?.(count);
      close();
    } else setError(result.error.message);
  }
  return (
    <FormDialog
      open
      title={plan ? "Installment schedule" : "Set installments"}
      description={[
        preview?.name || row?.counterpartyName || "Card purchase",
        card.name + " • " + card.lastFour,
      ].join(" · ")}
      className="max-w-lg"
      fieldsClassName="min-w-0 space-y-4"
      busy={busy}
      error={
        error ||
        (!validPurchase
          ? "Enter a purchase amount and date first."
          : !locked && !undo && !valid
            ? "Choose 2 to 60 installments of at least one cent each."
            : "")
      }
      onOpenChange={close}
      returnFocus={returnFocus}
      saveLabel={undo ? "Restore single charge" : preview ? "Use schedule" : "Save installments"}
      readOnly={Boolean(locked) || !validPurchase}
      canSubmit={canSave}
      onSubmit={save}
      footer={
        locked && payable && !draft ? (
          <Button asChild>
            <Link to={"/cards/" + card.id + "?statementId=" + payable.statementId}>
              Review payment
            </Link>
          </Button>
        ) : null
      }
    >
      <div className="rounded-xl bg-primary/[0.07] p-4 tabular-nums">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs text-muted-foreground">Purchase total</p>
            <strong className="text-2xl tracking-tight">{money(total)}</strong>
          </div>
          {unchanged ? (
            <span className="rounded-lg bg-card px-2.5 py-1 text-xs font-semibold text-primary">
              {completed}/{count} paid
            </span>
          ) : (
            parts[0] && (
              <div className="text-right">
                <strong>{money(parts[0].amount)}</strong>
                <p className="text-xs text-muted-foreground">
                  {parts.every((p) => p.amount === parts[0]!.amount) ? "per month" : "first month"}
                </p>
              </div>
            )
          )}
        </div>
        {unchanged && (
          <>
            <Progress
              className="mt-3"
              value={(100 * (total - outstanding)) / total}
              label="Purchase paid"
              valueText={money(outstanding) + " remaining"}
            />
            <p className="mt-2 text-sm font-medium">{money(outstanding)} left</p>
          </>
        )}
        {parts.length > 0 && (
          <p className="mt-1 text-xs text-muted-foreground">
            {calendarMonth(parts[0]!.due, zone)} – {calendarMonth(parts.at(-1)!.due, zone)}
          </p>
        )}
      </div>
      {locked ? (
        <p className="rounded-lg bg-muted p-3 text-sm">
          {locked === "archived"
            ? "This card is archived."
            : locked === "payment"
              ? "A statement has a payment. Void it first to change this schedule."
              : "A refund is linked to this purchase."}{" "}
          Amounts and dates are locked.
        </p>
      ) : (
        validPurchase && (
          <>
            {preview?.hint && !preview.initial && (
              <p className="text-sm text-muted-foreground">
                Bank notice suggests {preview.hint} installments. Check the total and the first
                closing date.
              </p>
            )}
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Number of installments</legend>
              <div className="flex gap-1.5">
                {[2, 3, 6, 9, 12].map((n) => (
                  <Button
                    key={n}
                    className="min-w-0 flex-1 px-1"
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
                  className="w-[4.5rem] px-2"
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
                      {calendarMonth(
                        schedule(card, occurredAt, total, 1, next)[0]!.close,
                        card.billingTimeZone,
                      )}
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
        )
      )}
      {!!parts.length && (
        <ScheduleTable
          parts={parts}
          zone={zone}
          currency={currency}
          saved={unchanged}
          highlight={highlight}
        />
      )}
      {!locked && validPurchase && (
        <p className="text-xs text-muted-foreground">
          {undo
            ? "The full purchase will return to a single charge."
            : preview
              ? "You’ll save the purchase and its schedule together. The full amount uses your credit limit."
              : "The full purchase uses your credit limit. This changes only your Wallet schedule."}
        </p>
      )}
    </FormDialog>
  );
}
