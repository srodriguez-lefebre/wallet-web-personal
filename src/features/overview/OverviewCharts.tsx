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

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CategoryIcon } from "@/components/wallet/category-icon";

type Props = {
  balanceCurrency: CurrencyCode;
  primaryCurrency: CurrencyCode;
  categories: ReturnType<typeof categoryBreakdown>;
  balanceTrend: NonNullable<ReturnType<typeof useAccountBalanceTrend>["data"]>;
  goToRecords: (value: RecordFilters) => void;
};
export default function OverviewCharts({
  balanceCurrency,
  primaryCurrency,
  balanceTrend,
  categories,
  goToRecords,
}: Props) {
  const balanceTooltipFormatter = (value: unknown) =>
    formatMoney(Number(value ?? 0), balanceCurrency);
  return (
    <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      <Card>
        <CardHeader>
          <CardTitle>Primary account balance</CardTitle>
          <p className="text-xs text-muted-foreground">
            Today uses the current balance. Later dates include scheduled movements.
          </p>
        </CardHeader>
        <CardContent className="h-80 min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={balanceTrend}>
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
                        spendingBasis: "statement",
                      })
                    }
                  />
                ))}
              </Pie>
              <Tooltip formatter={(value) => formatMoney(Number(value), primaryCurrency)} />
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
                  spendingBasis: "statement",
                })
              }
              className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-md border bg-card px-3 py-2 text-left text-sm transition hover:border-primary/50 hover:bg-secondary"
            >
              <span className="flex min-w-0 items-center gap-2 break-words">
                <CategoryIcon icon={category.icon} color={category.color} size="sm" />
                {category.name}
              </span>
              <span className="font-medium">{formatMoney(category.value, primaryCurrency)}</span>
            </button>
          ))}
        </div>
      </Card>
    </div>
  );
}
