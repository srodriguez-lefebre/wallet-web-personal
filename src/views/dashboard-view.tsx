import { calculateVisibleDebtSummary, isOpenDebt } from "@shared/debts";
import { formatMoney } from "@shared/money";
import { debtDirectionLabels, goalStatusLabels } from "@shared/constants";
import {
  ArrowDownRight,
  ArrowUpRight,
  Banknote,
  CheckCircle2,
  Flag,
  Landmark,
  WalletCards,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import {
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { readableForeground } from "@/lib/palette";
import { walletMessages } from "@/lib/i18n";
import { PageHeader } from "@/components/page/page-header";
import { ReadState } from "@/components/page/read-state";
import { ActionToast } from "@/components/ui/action-toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CategoryIcon } from "@/components/wallet/category-icon";
import { DebtNetBadge } from "@/components/wallet/debt-net-badge";
import { MetricCard } from "@/components/wallet/metric-card";
import {
  useAccountBalanceTrend,
  useAccounts,
  useAnalytics,
  useGoals,
  useRecords,
} from "@/hooks/wallet-entities";
import { useActionToast } from "@/lib/use-action-toast";
import { categoryBreakdown } from "@/lib/wallet-read-model";
import { useWallet } from "@/providers/wallet-provider";

export function DashboardView() {
  const navigate = useNavigate();
  const {
    dataset,
    selectedMonth,
    selectedPeriodMode,
    selectedDateRange,
    setRecordFilters,
    settleDebt: settleDebtPayment,
  } = useWallet();
  const accounts = useAccounts();
  const goals = useGoals();
  const recent = useRecords();
  const selection = {
    ...selectedDateRange,
    selectedMonth,
    periodMode: selectedPeriodMode,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
  const report = useAnalytics(selection, new Date());
  const accountBalances = accounts.balances;
  const visibleBalances = accountBalances.filter((item) => item.account.isVisible);
  const primaryBalance =
    accountBalances.find((item) => item.account.id === dataset.settings.primaryAccountId) ??
    visibleBalances[0];
  const balanceCurrency = primaryBalance?.account.currency ?? dataset.settings.primaryCurrency;
  const trend = useAccountBalanceTrend(
    { ...selection, accountId: primaryBalance?.account.id ?? "" },
    Boolean(primaryBalance),
  );
  const balanceTrend = trend.data ?? [];
  const balanceTooltipFormatter = (value: unknown) =>
    formatMoney(Number(value ?? 0), balanceCurrency);
  const visibleGoals = goals.progress.filter(
    (item) => item.goal.isVisible && item.goal.status !== "completed",
  );
  const visibleOpenDebts = dataset.debts.filter((debt) => debt.isVisible && isOpenDebt(debt));
  const debtSummary = calculateVisibleDebtSummary(dataset, new Date());
  const recentRecords = recent.records.slice(0, 5);
  const hasBalances = accounts.metrics.data !== undefined;
  const { toast, runAction } = useActionToast();
  if (!report.model || !report.totals.data || goals.metrics.data === undefined)
    return <ReadState label="dashboard" error={report.isError || goals.isError} />;
  const summary = report.model.summary;
  const categories = categoryBreakdown(report.totals.data, "expense");

  function goToRecords(filters: Parameters<typeof setRecordFilters>[0]) {
    setRecordFilters(filters);
    void navigate("/records");
  }

  async function settleDebt(debt: (typeof dataset.debts)[number]) {
    await runAction(() => settleDebtPayment(debt), {
      singleFlight: `settle:${debt.id}`,
      processing: debt.direction === "receivable" ? "Receiving debt..." : "Paying debt...",
      success: debt.direction === "receivable" ? "Debt received" : "Debt paid",
      error: "Could not close debt",
    });
  }

  return (
    <div>
      <ActionToast toast={toast} />
      <PageHeader
        eyebrow="Dashboard"
        title="Financial overview"
        description="Interactive summary: each metric opens the related records or reports."
      />

      {Boolean(report.totals.data.nextInstallments?.length) && (
        <button
          onClick={() => void navigate("/cards")}
          className="mb-4 flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-sm transition hover:bg-primary/10"
        >
          <span>Installments due next month</span>
          <strong>
            {report.totals.data.nextInstallments
              ?.map((item) => formatMoney(item.amount, item.currency))
              .join("  /  ")}{" "}
            &rarr;
          </strong>
        </button>
      )}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Balance"
          value={
            !hasBalances
              ? "Loading history..."
              : primaryBalance
                ? formatMoney(primaryBalance.balance, primaryBalance.account.currency)
                : formatMoney(summary.balance, dataset.settings.primaryCurrency)
          }
          detail={
            !hasBalances
              ? "Calculating the current balance"
              : primaryBalance
                ? `Available in ${primaryBalance.account.name}`
                : "Primary account"
          }
          icon={<WalletCards className="h-4 w-4" />}
          tone={
            !hasBalances
              ? "default"
              : (primaryBalance?.balance ?? summary.balance) >= 0
                ? "success"
                : "danger"
          }
          onClick={
            hasBalances
              ? () =>
                  primaryBalance
                    ? goToRecords({
                        accountId: primaryBalance.account.id,
                        type: "all",
                      })
                    : goToRecords({ type: "all" })
              : undefined
          }
        />
        <MetricCard
          label="Income"
          value={formatMoney(summary.income, dataset.settings.primaryCurrency)}
          detail="Selected period"
          icon={<ArrowDownRight className="h-4 w-4" />}
          tone="success"
          onClick={() => goToRecords({ type: "income" })}
        />
        <MetricCard
          label="Expenses"
          value={formatMoney(summary.expenses, dataset.settings.primaryCurrency)}
          detail="Selected period"
          icon={<ArrowUpRight className="h-4 w-4" />}
          tone="danger"
          onClick={() => goToRecords({ type: "expense" })}
        />
        <MetricCard
          label="Cash flow"
          value={formatMoney(summary.cashFlow, dataset.settings.primaryCurrency)}
          detail="Income minus expenses"
          icon={<Landmark className="h-4 w-4" />}
          tone={summary.cashFlow >= 0 ? "success" : "danger"}
          onClick={() => {
            void navigate("/analytics");
          }}
        />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[1.35fr_0.9fr]">
        <Card>
          <CardHeader>
            <CardTitle>Primary account balance</CardTitle>
          </CardHeader>
          <CardContent className="h-80 min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={hasBalances ? balanceTrend : []}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="day" tickLine={false} axisLine={false} />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  width={88}
                  tickFormatter={(value) => balanceTooltipFormatter(value)}
                />
                <Tooltip formatter={balanceTooltipFormatter} />
                <Legend />
                <Line
                  type="monotone"
                  dataKey="current"
                  stroke="#2563EB"
                  strokeWidth={3}
                  dot={false}
                  name="Current period"
                  connectNulls
                />
                <Line
                  type="monotone"
                  dataKey="previous"
                  stroke="#14B8A6"
                  strokeWidth={2}
                  dot={false}
                  name="Previous period"
                  connectNulls
                />
                <Line
                  type="monotone"
                  dataKey="previousPrevious"
                  stroke="#64748B"
                  strokeWidth={2}
                  dot={false}
                  name="Two periods ago"
                  connectNulls
                />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Expenses by category</CardTitle>
          </CardHeader>
          <CardContent className="h-72 min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={categories}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={64}
                  outerRadius={104}
                  paddingAngle={3}
                >
                  {categories.map((category) => (
                    <Cell
                      key={category.id}
                      fill={category.color}
                      className="cursor-pointer outline-none"
                      onClick={() =>
                        goToRecords({
                          type: "expense",
                          categoryId: category.id,
                          accountId: dataset.settings.primaryAccountId,
                        })
                      }
                    />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value) =>
                    formatMoney(Number(value), dataset.settings.primaryCurrency)
                  }
                />
              </PieChart>
            </ResponsiveContainer>
          </CardContent>
          <div className="grid gap-2 px-5 pb-5 sm:grid-cols-2">
            {categories.map((category) => (
              <button
                key={category.id}
                type="button"
                onClick={() =>
                  goToRecords({
                    type: "expense",
                    categoryId: category.id,
                    accountId: dataset.settings.primaryAccountId,
                  })
                }
                className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-md border bg-card px-3 py-2 text-left text-sm transition hover:border-primary/50 hover:bg-secondary"
              >
                <span className="flex min-w-0 items-center gap-2 break-words">
                  <CategoryIcon icon={category.icon} color={category.color} size="sm" />
                  {category.name}
                </span>
                <span className="font-medium">
                  {formatMoney(category.value, dataset.settings.primaryCurrency)}
                </span>
              </button>
            ))}
          </div>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[1fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Resume</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {visibleBalances.map(({ account, balance, totalBalance, reserved }) => (
              <div
                key={account.id}
                role="button"
                tabIndex={0}
                onClick={() => goToRecords({ accountId: account.id, type: "all" })}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    goToRecords({ accountId: account.id, type: "all" });
                  }
                }}
                className="flex cursor-pointer items-center justify-between rounded-md border p-3 transition hover:border-primary/50 hover:bg-secondary"
              >
                <div className="flex items-center gap-3">
                  <span
                    className="h-3 w-3 rounded-full"
                    style={{
                      backgroundColor: account.color,
                      color: readableForeground(account.color),
                    }}
                  />
                  <div>
                    <p className="font-medium">{account.name}</p>
                    <p className="text-xs text-muted-foreground">
                      Total {formatMoney(totalBalance, account.currency)}
                      {reserved > 0 ? ` · Reserved ${formatMoney(reserved, account.currency)}` : ""}
                    </p>
                  </div>
                </div>
                <p className="font-semibold">{formatMoney(balance, account.currency)}</p>
              </div>
            ))}
            <div className="border-t pt-3">
              <p className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Goals</p>
              {visibleGoals.length > 0 ? (
                <div className="space-y-3">
                  {visibleGoals.map((item) => (
                    <div
                      key={item.goal.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        void navigate(`/goals/${item.goal.id}`);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          void navigate(`/goals/${item.goal.id}`);
                        }
                      }}
                      className="cursor-pointer rounded-md border p-3 transition hover:border-primary/50 hover:bg-secondary"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-white"
                            style={{
                              backgroundColor: item.goal.color,
                              color: readableForeground(item.goal.color),
                            }}
                          >
                            <Flag className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-medium">{item.goal.name}</p>
                            <p className="text-xs text-muted-foreground">
                              {goalStatusLabels[item.goal.status]} - Reserved{" "}
                              {item.hasMissingExchangeRate
                                ? walletMessages.missingExchangeRate
                                : formatMoney(item.reserved, item.goal.currency)}
                            </p>
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="font-semibold">
                            {item.hasMissingExchangeRate
                              ? "—"
                              : formatMoney(item.remaining, item.goal.currency)}
                          </p>
                          <p className="text-xs text-muted-foreground">remaining</p>
                        </div>
                      </div>
                      {!item.hasMissingExchangeRate && (
                        <div
                          className="mt-3 flex h-3 w-full overflow-hidden rounded-full bg-muted"
                          aria-label={`${item.percentage.toFixed(1)}% committed`}
                        >
                          <span
                            style={{
                              width: `${Math.min(
                                100,
                                (item.spent / item.goal.targetAmount) * 100,
                              )}%`,
                              backgroundColor: item.goal.color,
                            }}
                          />
                          <span
                            className="bg-emerald-400"
                            style={{
                              width: `${Math.min(
                                Math.max(0, 100 - (item.spent / item.goal.targetAmount) * 100),
                                (item.reserved / item.goal.targetAmount) * 100,
                              )}%`,
                            }}
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
                  No visible goals
                </div>
              )}
            </div>
            <div className="border-t pt-3">
              <div className="mb-2 flex items-center justify-between gap-3">
                <p className="text-xs font-semibold uppercase text-muted-foreground">Debts</p>
                {visibleOpenDebts.length > 0 ? (
                  <DebtNetBadge summary={debtSummary} currency={dataset.settings.primaryCurrency} />
                ) : null}
              </div>
              {visibleOpenDebts.length > 0 ? (
                <div className="space-y-3">
                  {visibleOpenDebts.slice(0, 5).map((debt) => (
                    <div
                      key={debt.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        void navigate("/debts");
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          void navigate("/debts");
                        }
                      }}
                      className="cursor-pointer rounded-md border p-3 transition hover:border-primary/50 hover:bg-secondary"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            className={
                              debt.direction === "receivable"
                                ? "grid h-8 w-8 shrink-0 place-items-center rounded-md bg-emerald-500/10 text-emerald-600"
                                : "grid h-8 w-8 shrink-0 place-items-center rounded-md bg-red-500/10 text-red-600"
                            }
                          >
                            <Banknote className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-medium">{debt.name}</p>
                            <p className="text-xs text-muted-foreground">
                              {debtDirectionLabels[debt.direction]} - {debt.counterpartyName}
                              {debt.note ? ` - ${debt.note}` : ""}
                            </p>
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <p
                            className={
                              debt.direction === "receivable"
                                ? "font-semibold text-emerald-600"
                                : "font-semibold text-red-600"
                            }
                          >
                            {debt.pendingAmount === undefined
                              ? "Amount pending"
                              : `${debt.direction === "receivable" ? "+" : "-"}${formatMoney(
                                  debt.pendingAmount,
                                  debt.currency,
                                )}`}
                          </p>
                          {debt.dueAt ? (
                            <p className="text-xs text-muted-foreground">
                              due {debt.dueAt.slice(0, 10)}
                            </p>
                          ) : null}
                        </div>
                      </div>
                      <div className="mt-3 flex flex-wrap justify-end gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={(event) => {
                            event.stopPropagation();
                            void navigate("/debts");
                          }}
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          Partial
                        </Button>
                        <Button
                          size="sm"
                          disabled={debt.pendingAmount === undefined || !debt.accountId}
                          title={
                            debt.accountId
                              ? undefined
                              : "Assign an account to settle this debt directly."
                          }
                          onClick={(event) => {
                            event.stopPropagation();
                            void settleDebt(debt);
                          }}
                          className={
                            debt.direction === "receivable"
                              ? "bg-emerald-600 text-white hover:bg-emerald-700"
                              : "bg-red-600 text-white hover:bg-red-700"
                          }
                        >
                          <Banknote className="h-4 w-4" />
                          {debt.direction === "receivable" ? "Receive" : "Pay"}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
                  No open debts
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Latest records</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {recentRecords.map((record) => {
              const category = dataset.categories.find((item) => item.id === record.categoryId);
              const account = dataset.accounts.find((item) => item.id === record.accountId);

              return (
                <div
                  key={record.id}
                  role="button"
                  tabIndex={0}
                  onClick={() =>
                    goToRecords({
                      type: record.type,
                      accountId: record.accountId,
                      categoryId: record.categoryId,
                    })
                  }
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      goToRecords({
                        type: record.type,
                        accountId: record.accountId,
                        categoryId: record.categoryId,
                      });
                    }
                  }}
                  className="flex cursor-pointer items-center justify-between rounded-md border p-3 transition hover:border-primary/50 hover:bg-secondary"
                >
                  <div className="flex items-center gap-3">
                    <CategoryIcon icon={category?.icon} color={category?.color ?? "#2563EB"} />
                    <div>
                      <p className="font-medium">{category?.name ?? "Transfer"}</p>
                      <p className="text-xs text-muted-foreground">
                        {account?.name}
                        {record.counterpartyName ? ` · ${record.counterpartyName}` : ""}
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p
                      className={
                        record.type === "expense"
                          ? "font-semibold text-red-600"
                          : record.type === "income"
                            ? "font-semibold text-emerald-600"
                            : "font-semibold text-sky-600"
                      }
                    >
                      {record.type === "expense" ? "-" : record.type === "income" ? "+" : ""}
                      {formatMoney(record.amount, record.currency)}
                    </p>
                    <p className="mt-1 text-sm font-semibold text-muted-foreground">
                      {formatRecordDateTime(record.occurredAt)}
                    </p>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function formatRecordDateTime(value: string) {
  return new Intl.DateTimeFormat("en-US", {
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
    minute: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(value));
}
