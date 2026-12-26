import { formatMoney } from "@shared/money";
import { ArrowDownRight, ArrowUpRight, Landmark, WalletCards } from "lucide-react";

import type { AccountBalance, RecordFilters } from "@shared/types";
import type { AnalyticsResult } from "@shared/analytics-contract";

import { MetricCard } from "@/components/wallet/metric-card";

type Props = {
  balance?: AccountBalance;
  totals: Pick<AnalyticsResult, "primaryCurrency" | "income" | "expenses" | "cashFlow">;
  masked: boolean;
  onRecords: (filters: RecordFilters) => void;
  onReports: () => void;
  onAccounts: () => void;
};

export function BalancePanel({ balance, totals, masked, onRecords, onReports, onAccounts }: Props) {
  const money = (amount: number, currency = totals.primaryCurrency) =>
    masked ? "••••" : formatMoney(amount, currency);
  function tone(amount: number) {
    if (masked) return "default";
    return amount < 0 ? "danger" : "success";
  }
  return (
    <section
      aria-label="Balance and cash flow"
      className="grid min-w-0 grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4"
    >
      <MetricCard
        label="Balance"
        value={balance ? money(balance.freeBalance, balance.account.currency) : "—"}
        detail={balance ? `Available in ${balance.account.name}` : "Choose a primary account"}
        icon={WalletCards}
        tone={balance ? tone(balance.freeBalance) : "default"}
        onClick={
          balance ? () => onRecords({ accountId: balance.account.id, type: "all" }) : onAccounts
        }
      />
      <MetricCard
        label="Income"
        value={money(totals.income)}
        detail="Selected period"
        icon={ArrowDownRight}
        tone={masked ? "default" : "success"}
        onClick={() => onRecords({ type: "income", spendingBasis: "statement" })}
      />
      <MetricCard
        label="Expenses"
        value={money(totals.expenses)}
        detail="Selected period"
        icon={ArrowUpRight}
        tone={masked ? "default" : "danger"}
        onClick={() => onRecords({ type: "expense", spendingBasis: "statement" })}
      />
      <MetricCard
        label="Cash flow"
        value={money(totals.cashFlow)}
        detail="Income minus expenses"
        icon={Landmark}
        tone={tone(totals.cashFlow)}
        onClick={onReports}
      />
    </section>
  );
}
