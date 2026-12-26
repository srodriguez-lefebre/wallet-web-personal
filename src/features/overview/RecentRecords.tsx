import { formatMoney } from "@shared/money";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";

import type { WalletRecord } from "@shared/types";

import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { CategoryIcon } from "@/components/wallet/category-icon";
import { useWallet } from "@/providers/wallet-provider";

export function RecentRecords({ records }: { records: WalletRecord[] }) {
  const { dataset, clearRecordFilters, setAllPeriod } = useWallet();
  return (
    <Card className="min-w-0 p-4 sm:p-5">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="font-semibold tracking-tight">Recent records</h2>
        <Link
          to="/records"
          onClick={() => {
            clearRecordFilters();
            setAllPeriod();
          }}
          className="flex min-h-8 items-center gap-1 text-sm font-medium text-primary"
        >
          See all
          <ChevronRight size={15} />
        </Link>
      </div>
      {!records.length && <p className="text-sm text-muted-foreground">No records yet.</p>}
      <div className="divide-y">
        {records.map((r) => {
          const category = dataset.categories.find((c) => c.id === r.categoryId);
          const account = dataset.accounts.find((a) => a.id === r.accountId);
          const card = dataset.creditCards.find((c) => c.id === r.creditCardId);
          const source = card ? card.name + " · " + card.lastFour : account?.name;
          const title = r.counterpartyName || r.importMerchant || category?.name || "Transfer";
          return (
            <Link
              key={r.id}
              state={{ fromWallet: true }}
              to={"/records?recordId=" + r.id}
              className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 py-3 text-sm hover:text-primary"
            >
              <CategoryIcon icon={category?.icon} color={category?.color} className="rounded-xl" />
              <div className="min-w-0">
                <p className="truncate font-semibold">{title}</p>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {[category?.name !== title ? category?.name : undefined, source]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              <div className="text-right">
                <p
                  className={
                    "font-semibold tabular-nums " +
                    (r.paymentStatus === "cancelled"
                      ? "line-through"
                      : r.type === "income"
                        ? "text-emerald-800 dark:text-emerald-300"
                        : "")
                  }
                >
                  {r.type === "income" ? "+" : r.type === "expense" ? "−" : ""}
                  {formatMoney(r.amount, r.currency)}
                </p>
                {r.paymentStatus === "needs_review" ? (
                  <Badge variant="warning">Review</Badge>
                ) : (
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {new Date(r.occurredAt).toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                    })}
                  </p>
                )}
              </div>
            </Link>
          );
        })}
      </div>
    </Card>
  );
}
