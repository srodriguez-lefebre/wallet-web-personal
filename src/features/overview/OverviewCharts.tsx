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
import { formatMoney } from "@shared/money";

import type { RecordFilters, CurrencyCode } from "@shared/types";
import type { useAccountBalanceTrend } from "@/hooks/wallet-entities";
import type { categoryBreakdown } from "@/lib/wallet-read-model";

import { Card } from "@/components/ui/card";
import { CategoryIcon } from "@/components/wallet/category-icon";

type Props = {
  balanceCurrency?: CurrencyCode;
  primaryCurrency: CurrencyCode;
  categories: ReturnType<typeof categoryBreakdown>;
  balanceTrend: ReturnType<typeof useAccountBalanceTrend>["data"];
  trendError: boolean;
  goToRecords: (value: RecordFilters) => void;
};

const periods = [
  { key: "current", name: "Current period", color: "hsl(var(--primary))" },
  { key: "previous", name: "Previous period", color: "var(--previous)" },
  { key: "previousPrevious", name: "Two periods ago", color: "var(--earlier)" },
] as const;

const tooltipStyle = {
  backgroundColor: "hsl(var(--card))",
  borderColor: "hsl(var(--border))",
  borderRadius: 12,
  color: "hsl(var(--card-foreground))",
  fontSize: 12,
  whiteSpace: "normal",
  overflowWrap: "anywhere",
} as const;

export default function OverviewCharts({
  balanceCurrency,
  primaryCurrency,
  balanceTrend,
  trendError,
  categories,
  goToRecords,
}: Props) {
  const balanceMoney = (value: unknown) =>
    formatMoney(Number(value), balanceCurrency ?? primaryCurrency);
  function openExpenses(categoryId: string) {
    goToRecords({ type: "expense", categoryId, spendingBasis: "statement" });
  }

  return (
    <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
      <Card
        role="region"
        aria-labelledby="overview-balance"
        className="flex flex-col overflow-clip p-4 sm:p-5"
      >
        <h2 id="overview-balance" className="font-semibold tracking-tight">
          Primary account balance
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Future balances include scheduled transactions.
        </p>
        <div className="relative mt-4 min-h-56 min-w-0 flex-1 text-xs text-muted-foreground [--earlier:#64748b] [--previous:#0d9488] md:min-h-64 dark:[--earlier:#94a3b8] dark:[--previous:#2dd4bf]">
          {balanceTrend?.length ? (
            <div className="absolute inset-0">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={balanceTrend} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis
                    dataKey="day"
                    tickLine={false}
                    axisLine={false}
                    stroke="currentColor"
                    minTickGap={18}
                    interval="preserveStartEnd"
                  />
                  <YAxis
                    width="auto"
                    tickLine={false}
                    axisLine={false}
                    stroke="currentColor"
                    tickFormatter={balanceMoney}
                  />
                  <Tooltip
                    formatter={balanceMoney}
                    wrapperStyle={{ maxWidth: "100%" }}
                    contentStyle={tooltipStyle}
                    itemStyle={{ color: "hsl(var(--card-foreground))" }}
                  />
                  <Legend
                    wrapperStyle={{ paddingTop: 10 }}
                    formatter={(name) => <span className="text-muted-foreground">{name}</span>}
                  />
                  {periods.map(({ key, name, color }) => (
                    <Line
                      key={key}
                      type="monotone"
                      dataKey={key}
                      stroke={color}
                      strokeWidth={key === "current" ? 3 : 2}
                      dot={balanceTrend.length === 1}
                      name={name}
                      isAnimationActive={false}
                      connectNulls
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p
              role="status"
              className="grid h-full min-h-40 place-items-center text-center text-sm"
            >
              {!balanceCurrency
                ? "Choose a primary account to see its balance."
                : trendError
                  ? "Could not load the balance history."
                  : balanceTrend
                    ? "No balance history for this period."
                    : "Loading balance history..."}
            </p>
          )}
        </div>
      </Card>

      <Card
        role="region"
        aria-labelledby="overview-expenses"
        className="flex flex-col overflow-clip p-4 sm:p-5"
      >
        <h2 id="overview-expenses" className="font-semibold tracking-tight">
          Expenses by category
        </h2>
        {categories.length ? (
          <>
            <div className="my-2 h-44 min-w-0 sm:h-48">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={categories}
                    dataKey="value"
                    nameKey="name"
                    innerRadius="64%"
                    outerRadius="96%"
                    paddingAngle={3}
                    stroke="hsl(var(--card))"
                    isAnimationActive={false}
                  >
                    {categories.map((category) => (
                      <Cell
                        key={category.id}
                        fill={category.color}
                        className="cursor-pointer"
                        onClick={() => openExpenses(category.id)}
                      />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(value) => formatMoney(Number(value), primaryCurrency)}
                    wrapperStyle={{ maxWidth: "100%" }}
                    contentStyle={tooltipStyle}
                    itemStyle={{ color: "hsl(var(--card-foreground))" }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-auto grid gap-1 md:max-h-[13.5rem] md:overflow-y-auto">
              {categories.map((category) => (
                <button
                  key={category.id}
                  type="button"
                  onClick={() => openExpenses(category.id)}
                  className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-lg px-1.5 py-1.5 text-left text-sm transition hover:bg-secondary"
                >
                  <span className="flex min-w-0 items-center gap-2 [overflow-wrap:anywhere]">
                    <CategoryIcon icon={category.icon} color={category.color} size="sm" />
                    {category.name}
                  </span>
                  <span className="ml-auto font-medium tabular-nums">
                    {formatMoney(category.value, primaryCurrency)}
                  </span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <p className="grid min-h-32 flex-1 place-items-center text-center text-sm text-muted-foreground">
            No categorized expenses for this period.
          </p>
        )}
      </Card>
    </div>
  );
}
