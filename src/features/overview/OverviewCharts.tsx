import { useState } from "react";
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

import { balancePeriods } from "./balance-periods";
import { BalanceTooltip } from "./BalanceTooltip";

import type { BalancePeriod } from "./balance-periods";
import type { RecordFilters, CurrencyCode } from "@shared/types";
import type { useAccountBalanceTrend } from "@/hooks/wallet-entities";
import type { categoryBreakdown } from "@/lib/wallet-read-model";

import { Card } from "@/components/ui/card";
import { CategoryIcon } from "@/components/wallet/category-icon";

type Props = {
  balanceCurrency?: CurrencyCode;
  primaryCurrency: CurrencyCode;
  categories: ReturnType<typeof categoryBreakdown>;
  period: BalancePeriod;
  balanceTrend: ReturnType<typeof useAccountBalanceTrend>["data"];
  trendError: boolean;
  goToRecords: (value: RecordFilters) => void;
};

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
  period,
  trendError,
  categories,
  goToRecords,
}: Props) {
  const [compact, setCompact] = useState(false);
  const [touchActive, setTouchActive] = useState(false);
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
            <div
              // A single SVG touch target keeps taps from snapping to a nearby grid line.
              className="absolute inset-0 touch-pan-y touch-pinch-zoom [&_.recharts-surface>g]:pointer-events-none [&_:focus:not(:focus-visible)]:outline-none"
              onPointerDown={(event) => setTouchActive(event.pointerType === "touch")}
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setTouchActive(false);
              }}
            >
              <ResponsiveContainer
                width="100%"
                height="100%"
                onResize={(width) => setCompact(width < 440)}
              >
                <LineChart
                  data={balanceTrend}
                  margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
                  // A delayed synthetic mousemove can reopen the tooltip after the tap ends.
                  throttledEvents={touchActive ? ["touchmove"] : undefined}
                >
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
                    active={touchActive || undefined}
                    cursor={{
                      stroke: "hsl(var(--primary))",
                      strokeOpacity: 0.4,
                      strokeDasharray: "4 4",
                    }}
                    isAnimationActive={false}
                    offset={14}
                    position={compact ? { x: 0, y: 0 } : undefined}
                    wrapperStyle={
                      compact
                        ? { width: "100%", top: "auto", bottom: "100%" }
                        : { maxWidth: "100%" }
                    }
                    content={({ active, activeIndex }) => {
                      if (!active || activeIndex == null) return null;
                      const dayIndex = Number(activeIndex);
                      const point = balanceTrend[dayIndex];
                      return point ? (
                        <BalanceTooltip
                          point={point}
                          dayIndex={dayIndex}
                          period={period}
                          currency={balanceCurrency ?? primaryCurrency}
                          compact={compact}
                        />
                      ) : null;
                    }}
                  />
                  <Legend
                    wrapperStyle={{ paddingTop: 10 }}
                    formatter={(name) => <span className="text-muted-foreground">{name}</span>}
                  />
                  {balancePeriods.map(({ key, name, color }) => (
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
