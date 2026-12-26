import { archiveLabels, archiveKind, type ArchiveEntry } from "@shared/archive-contract";
import { formatMoney } from "@shared/money";
import { useInfiniteQuery } from "@tanstack/react-query";
import { RotateCcw } from "lucide-react";
import { useState } from "react";

import type { useActionToast } from "@/lib/use-action-toast";

import { Button } from "@/components/ui/button";
import { FormDialog, ConfirmDialog, NativeSelect, Field } from "@/components/ui/form";
import { useConfirmDialog } from "@/hooks/use-confirm-dialog";
import { useWalletData } from "@/providers/wallet-query-provider";
import { formatCalendarDate } from "@/lib/utils";
import { localDateInput } from "@/lib/date-input";

const effects: Partial<Record<ArchiveEntry["kind"], string>> = {
  accounts: "The account becomes active and visible. Its historical balance returns to totals.",
  cards: "The card becomes active. Its linked movements will be included again.",
  goals: "Automatic capture stays off. Released reservations will not be recreated.",
  recurringDebts: "The rule returns paused. Review the dates before activating it.",
  records: "This record will count toward the applicable account balances and reports again.",
  cardPayments:
    "The original allocations and bank impact will return. The balance is checked again before saving.",
  cardRecords:
    "The charge or refund will count toward the card balance again. Account balances may change.",
  debts: "Its balance will count toward the applicable debt totals again.",
};
export function ArchiveDialog({
  close,
  runAction,
}: {
  close: () => void;
  runAction: ReturnType<typeof useActionToast>["runAction"];
}) {
  const { client, mutations } = useWalletData();
  const [kind, setKind] = useState<ArchiveEntry["kind"]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { confirm, confirmationProps } = useConfirmDialog();
  const query = useInfiniteQuery({
    queryKey: ["archives", kind ?? "all"],
    initialPageParam: 0,
    queryFn: ({ signal, pageParam }) =>
      client["archives.list"]({ query: { kind, offset: pageParam }, signal }),
    getNextPageParam: (page) => page.next ?? undefined,
  });
  const first = query.data?.pages[0];
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  async function restore(item: ArchiveEntry) {
    const impact = effects[item.kind] ?? "This item will be available in Wallet again.";
    const amount =
      item.amount !== null && item.currency ? " · " + formatMoney(item.amount, item.currency) : "";
    if (
      !(await confirm({
        title: "Restore this item?",
        description: item.name + amount + ". " + impact,
        confirmLabel: "Restore",
        destructive: false,
      }))
    )
      return;
    setError("");
    setBusy(true);
    const result = await runAction(
      () => mutations["archives.restore"]({ params: { kind: item.kind, id: item.id } }),
      {
        singleFlight: "restore:" + item.kind + ":" + item.id,
        processing: "Restoring…",
        success: "Item restored",
        error: "Could not restore item",
      },
    );
    setBusy(false);
    if (!result.ok) setError(result.error.message);
  }
  return (
    <>
      <FormDialog
        open
        readOnly
        onOpenChange={close}
        onSubmit={close}
        title="Archive"
        description="Archived items and voided payments stay in your backup. Restoring an item keeps its original history."
        busy={busy}
        className="max-w-2xl"
        fieldsClassName="space-y-4 min-w-0"
      >
        <Field htmlFor="archive-filter" label="Show">
          <NativeSelect
            id="archive-filter"
            value={kind ?? ""}
            onChange={(e) => {
              setKind(e.target.value ? archiveKind.parse(e.target.value) : undefined);
              setError("");
            }}
          >
            <option value="">All archived items</option>
            {archiveKind.options.map((k) => (
              <option key={k} value={k}>
                {archiveLabels[k]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        {first && first.historicReferences > 0 && (
          <p className="rounded-xl border bg-muted/60 p-3 text-xs leading-5 text-muted-foreground">
            Historical records without a matching debt · {first.historicReferences}. Their amounts
            and original references are preserved in the backup.
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {query.isPending && (
          <p role="status" className="py-3 text-sm text-muted-foreground">
            Loading archive…
          </p>
        )}
        {query.isError && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span role="alert">Could not load this page.</span>
            <Button type="button" variant="outline" size="sm" onClick={() => void query.refetch()}>
              Retry
            </Button>
          </div>
        )}
        {first && (
          <p role="status" className="text-xs text-muted-foreground">
            {first.total === 0
              ? "No archived items here."
              : items.length === first.total
                ? first.total + (first.total === 1 ? " item" : " items")
                : items.length + " of " + first.total + " items"}
          </p>
        )}
        <ul className="divide-y">
          {items.map((item) => (
            <li
              key={item.kind + item.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
            >
              <div className="min-w-0 flex-1 basis-48 [overflow-wrap:anywhere]">
                <p className="font-semibold">{item.name}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {archiveLabels[item.kind]} · {formatCalendarDate(localDateInput(item.deletedAt))}
                </p>
                {item.blocked && (
                  <p className="mt-1 text-xs text-muted-foreground">{item.blocked}</p>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-end gap-3">
                {item.currency && item.amount !== null && (
                  <strong className="tabular-nums">
                    {formatMoney(item.amount, item.currency)}
                  </strong>
                )}
                {!item.blocked && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={"Restore " + item.name}
                    onClick={() => void restore(item)}
                  >
                    <RotateCcw size={14} />
                    Restore
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
        {query.hasNextPage && (
          <Button
            type="button"
            disabled={query.isFetching}
            variant="outline"
            className="w-full"
            onClick={() => void query.fetchNextPage()}
          >
            Show more
          </Button>
        )}
      </FormDialog>
      {confirmationProps.open && <ConfirmDialog {...confirmationProps} />}
    </>
  );
}
