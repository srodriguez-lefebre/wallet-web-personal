import { accountTypeLabels } from "@shared/constants";
import { formatMoney } from "@shared/money";
import { BarChart3, ChevronRight, Star, Wallet } from "lucide-react";

import type { AccountBalance } from "@shared/types";

import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { readableForeground } from "@/lib/palette";
import { Badge } from "@/components/ui/badge";

interface Props {
  item: AccountBalance;
  primary: boolean;
  busy: boolean;
  onRecords: () => void;
  onReports: () => void;
  onPrimary: () => void;
}
export function AccountCard({ item, primary, busy, onRecords, onReports, onPrimary }: Props) {
  const { account, freeBalance, totalBalance, reserved, projectedBalance } = item;
  const money = (value: number | undefined) =>
    value === undefined || !Number.isFinite(value)
      ? "Unavailable"
      : formatMoney(value, account.currency);
  return (
    <article className="min-w-0" aria-label={account.name}>
      <Card className="grid h-full min-w-0 gap-3 p-4 sm:p-5">
        <button
          type="button"
          className="group block min-w-0 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={onRecords}
        >
          <span className="sr-only">View records for </span>
          <span className="flex min-w-0 items-center gap-3">
            <span
              aria-hidden
              className="grid size-10 shrink-0 place-items-center rounded-xl"
              style={{ backgroundColor: account.color, color: readableForeground(account.color) }}
            >
              <Wallet size={19} />
            </span>
            <span className="min-w-0 flex-1">
              <strong className="block [overflow-wrap:anywhere] group-hover:text-primary">
                {account.name}
              </strong>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                {accountTypeLabels[account.type]} · {account.currency}
              </span>
            </span>
            {!account.isActive ? (
              <Badge variant="muted">Inactive</Badge>
            ) : !account.isVisible ? (
              <Badge variant="muted">Hidden</Badge>
            ) : null}
            <ChevronRight size={17} className="text-muted-foreground group-hover:text-primary" />
          </span>
          <span className="mt-5 block text-sm text-muted-foreground">Available today</span>
          <span className="text-3xl font-semibold">{money(freeBalance)}</span>
        </button>
        <dl className="grid gap-2 rounded-xl bg-muted/60 p-3 text-sm">
          {(
            [
              ["Total today", totalBalance],
              ["Reserved", reserved],
              ["Projected", projectedBalance ?? freeBalance],
            ] as const
          ).map(([label, value]) => (
            <div key={label} className="flex flex-wrap justify-between gap-2">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="font-semibold tabular-nums">{money(value)}</dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" className="flex-1" onClick={onReports}>
            <BarChart3 size={16} />
            Analytics
          </Button>
          <Button
            variant={primary ? "secondary" : "outline"}
            disabled={busy || primary || !account.isActive}
            size="sm"
            className="flex-1"
            onClick={onPrimary}
          >
            <Star className={primary ? "fill-current" : ""} size={16} />
            {primary ? "Primary" : "Set primary"}
          </Button>
        </div>
      </Card>
    </article>
  );
}
