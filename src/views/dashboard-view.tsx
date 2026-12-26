import { formatMoney } from "@shared/money";
import { ChartNoAxesCombined, ChevronRight } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import type { RecordFilters } from "@shared/types";

import { BalancePanel } from "@/features/overview/BalancePanel";
import { RecentRecords } from "@/features/overview/RecentRecords";
import { OverviewPlanning } from "@/features/overview/OverviewPlanning";
import { StatementAgenda } from "@/features/cards/StatementAgenda";
import { ReadState } from "@/components/page/read-state";
import { PageHeader } from "@/components/page/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useWallet } from "@/providers/wallet-provider";
import {
  useAccounts,
  useGoals,
  useRecords,
  useCardAgenda,
  useAccountBalanceTrend,
  useOverviewSummary,
} from "@/hooks/wallet-entities";
import { categoryBreakdown } from "@/lib/wallet-read-model";

const OverviewCharts = lazy(() => import("@/features/overview/OverviewCharts"));
export function DashboardView() {
  const navigate = useNavigate();
  const {
    dataset,
    selectedMonth,
    selectedPeriodMode,
    selectedDateRange,
    setRecordFilters,
    clearRecordFilters,
  } = useWallet();
  const [charts, setCharts] = useState(false);
  const accounts = useAccounts(),
    goals = useGoals(),
    recent = useRecords(),
    agenda = useCardAgenda();
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const totals = useOverviewSummary({
    ...selectedDateRange,
    timeZone,
    selectedMonth,
    periodMode: selectedPeriodMode,
    spendingBasis: "statement",
  });
  const visible = accounts.balances.filter((b) => b.account.isVisible);
  const primary =
    visible.find((b) => b.account.id === dataset.settings.primaryAccountId) ?? visible[0];
  const trend = useAccountBalanceTrend(
    {
      ...selectedDateRange,
      timeZone,
      selectedMonth,
      periodMode: selectedPeriodMode,
      accountId: primary?.account.id ?? "",
    },
    !!primary,
  );
  if (!totals.data || accounts.metrics.data === undefined)
    return <ReadState label="overview" error={totals.isError || accounts.isError} />;
  const summary = totals.data;
  const forecastMonth = summary.installmentMonth
    ? new Date(summary.installmentMonth + "-01").toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      })
    : null;
  function goToRecords(filters: RecordFilters) {
    clearRecordFilters();
    setRecordFilters(filters);
    void navigate("/records", { state: { fromReport: true } });
  }
  return (
    <div className="min-w-0">
      <PageHeader
        title="Overview"
        description={new Date().toLocaleDateString("en-US", {
          weekday: "long",
          month: "long",
          day: "numeric",
          year: "numeric",
        })}
      >
        <Button
          className="px-3"
          size="sm"
          variant="outline"
          aria-expanded={charts}
          onClick={() => setCharts(!charts)}
        >
          <ChartNoAxesCombined size={16} />
          {charts ? "Hide charts" : "Charts"}
        </Button>
      </PageHeader>
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <div className="contents lg:grid lg:min-w-0 lg:gap-4">
          <BalancePanel
            balance={primary}
            totals={summary}
            trend={trend.data ?? []}
            onRecords={goToRecords}
            onReports={() => void navigate("/analytics")}
          />
          {summary.unresolvedRecords > 0 && (
            <p className="rounded-xl border bg-card p-3 text-sm">
              {summary.unresolvedRecords} records need a conversion rate before they can be included
              in totals.
            </p>
          )}
          <div className="order-3 lg:order-none">
            {recent.query.isError ? (
              <ReadState label="recent records" error />
            ) : (
              <RecentRecords records={recent.records.slice(0, 5)} />
            )}
          </div>
        </div>
        <div className="grid min-w-0 gap-4">
          {agenda.data ? (
            <StatementAgenda entries={agenda.data} overview />
          ) : (
            <ReadState label="upcoming payments" error={agenda.isError} />
          )}
          {!!summary.scheduledInstallments?.length && forecastMonth && (
            <Card className="p-4 sm:p-5">
              <Link
                to="/cards"
                className="flex items-center justify-between gap-2 font-semibold hover:text-primary"
              >
                Installments · {forecastMonth}
                <ChevronRight size={17} />
              </Link>
              <div className="mt-2 divide-y text-sm">
                {summary.scheduledInstallments.map((item) => {
                  const pending =
                    summary.nextInstallments?.find((row) => row.currency === item.currency)
                      ?.amount ?? 0;
                  return (
                    <div
                      key={item.currency}
                      className="flex flex-wrap items-center justify-between gap-2 py-2"
                    >
                      <span className="text-muted-foreground">
                        {formatMoney(item.amount, item.currency)} scheduled
                      </span>
                      <strong className="tabular-nums">
                        {formatMoney(pending, item.currency)} left
                      </strong>
                    </div>
                  );
                })}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Remaining after payments and refunds, by due month.
              </p>
            </Card>
          )}
        </div>
      </div>
      {charts && (
        <Suspense fallback={<ReadState label="charts" error={false} />}>
          <OverviewCharts
            primaryCurrency={summary.primaryCurrency}
            balanceCurrency={primary?.account.currency ?? summary.primaryCurrency}
            balanceTrend={trend.data ?? []}
            categories={categoryBreakdown(summary, "expense")}
            goToRecords={goToRecords}
          />
        </Suspense>
      )}
      {goals.metrics.data ? (
        <OverviewPlanning goals={goals.progress} balances={visible} onRecords={goToRecords} />
      ) : (
        <ReadState label="goals" error={goals.isError} />
      )}
    </div>
  );
}
