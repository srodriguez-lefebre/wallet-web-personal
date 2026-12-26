import { formatMoney } from "@shared/money";
import { Link } from "react-router-dom";

import type { Debt } from "@shared/types";

import { FormDialog } from "@/components/ui/form";
import { Button } from "@/components/ui/button";
import { useRecords } from "@/hooks/wallet-entities";
import { useWallet } from "@/providers/wallet-provider";
import { formatCalendarDate } from "@/lib/utils";
import { localDateInput } from "@/lib/date-input";
export function DebtHistory({ debt, close }: { debt: Debt; close: () => void }) {
  const { records, query, loadMore, hasMore } = useRecords({ debtId: debt.id, limit: 20 });
  const { dataset } = useWallet();
  const amount = (n: number | null | undefined) =>
    n == null ? "Unknown" : formatMoney(n, debt.currency);
  const corrections = debt.adjustments ?? [];
  return (
    <FormDialog
      open
      readOnly
      title={debt.name}
      description={debt.counterpartyName + " · " + amount(debt.pendingAmount) + " outstanding"}
      onOpenChange={close}
      onSubmit={close}
      fieldsClassName="min-w-0 space-y-5 text-sm"
    >
      <div>
        <h3 className="font-semibold">Balance adjustments</h3>
        {corrections.length === 0 ? (
          <p className="mt-2 text-muted-foreground">No corrections since opening.</p>
        ) : (
          <ul className="divide-y">
            {[...corrections].reverse().map((change) => (
              <li key={change.at} className="space-y-1 py-3">
                <p className="text-xs text-muted-foreground">
                  {formatCalendarDate(localDateInput(change.at))}
                </p>
                <p className="font-medium [overflow-wrap:anywhere]">{change.reason}</p>
                <p>
                  Balance · {amount(change.pendingBefore)} → {amount(change.pendingAfter)}
                </p>
                {change.originalBefore !== change.originalAfter && (
                  <p>
                    Original · {amount(change.originalBefore)} → {amount(change.originalAfter)}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <h3 className="font-semibold">Linked records</h3>
        {query.isPending ? (
          <p role="status">Loading payments…</p>
        ) : query.isError ? (
          <p role="alert">
            Could not load payments.{" "}
            <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
              Retry
            </Button>
          </p>
        ) : !records.length ? (
          <p className="mt-2 text-muted-foreground">No current records.</p>
        ) : null}
        <div className="divide-y">
          {records.map((r) => (
            <Link
              key={r.id}
              className="flex flex-wrap items-center justify-between gap-2 py-3 hover:text-primary"
              to={"/records?recordId=" + r.id}
              state={{ fromWallet: true }}
            >
              <div>
                <p>{formatCalendarDate(localDateInput(r.occurredAt))}</p>
                <p className="text-xs text-muted-foreground">
                  {dataset.accounts.find((a) => a.id === r.accountId)?.name ?? "Archived account"} ·{" "}
                  {r.paymentStatus === "cancelled"
                    ? "Voided"
                    : r.paymentStatus.replaceAll("_", " ")}
                </p>
              </div>
              <strong>{formatMoney(r.amount, r.currency)}</strong>
            </Link>
          ))}
        </div>
        {hasMore && (
          <Button
            type="button"
            onClick={() => void loadMore()}
            disabled={query.isFetchingNextPage}
            size="sm"
            variant="outline"
          >
            More records
          </Button>
        )}
        <p className="mt-2 text-xs text-muted-foreground">
          Find archived records under Settings → Archive.
        </p>
      </div>
    </FormDialog>
  );
}
