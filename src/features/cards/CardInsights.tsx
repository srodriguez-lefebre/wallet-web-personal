import { formatMoney } from "@shared/money";
import {
  CartesianGrid,
  Line,
  LineChart,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import type { CreditCard } from "@shared/types";

import { useCardInsights } from "@/hooks/wallet-entities";
import { useWallet } from "@/providers/wallet-provider";
import { ReadState } from "@/components/page/read-state";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";

export default function CardInsights({
  card,
  selection,
}: {
  card: CreditCard;
  selection: Parameters<typeof useCardInsights>[1];
}) {
  const { dataset } = useWallet();
  const { categoryUsage, expenseTrend, isError, isPending, retry, isFetching } = useCardInsights(
    card.id,
    selection,
  );
  const total = categoryUsage.reduce((sum, item) => sum + item.amount, 0);
  const money = (value: number) => formatMoney(value, dataset.settings.primaryCurrency);
  if (isPending || (isError && isFetching)) return <ReadState label="spending details" />;
  if (isError)
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span>Spending details are unavailable.</span>
        <Button size="sm" variant="outline" onClick={retry}>
          Retry details
        </Button>
      </div>
    );
  return (
    <div className="mt-3 min-w-0 space-y-3 text-sm">
      <h3 className="font-semibold">Limit use by category</h3>
      {categoryUsage.length === 0 ? (
        <p className="text-muted-foreground">No current credit usage.</p>
      ) : (
        categoryUsage.map((item) => (
          <div key={item.id}>
            <div className="mb-1 flex flex-wrap justify-between gap-2">
              <span className="min-w-0 [overflow-wrap:anywhere]">{item.name}</span>
              <strong>{formatMoney(item.amount, card.limitCurrency)}</strong>
            </div>
            <Progress
              label={item.name + " share"}
              value={total === 0 ? 0 : (100 * item.amount) / total}
              className="h-1.5"
              indicatorStyle={{ backgroundColor: item.color }}
            />
          </div>
        ))
      )}
      <h3 className="font-semibold">Expenses by period</h3>
      <div className="h-56 min-w-0 text-xs">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={expenseTrend}>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
            <XAxis dataKey="day" tickLine={false} axisLine={false} />
            <YAxis
              width={76}
              tickFormatter={(v) => money(Number(v))}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip formatter={(v) => money(Number(v))} />
            <Legend />
            <Line
              dataKey="current"
              name="Current period"
              type="monotone"
              stroke={card.color}
              dot={false}
              strokeWidth={3}
            />
            <Line
              dataKey="previous"
              name="Previous period"
              type="monotone"
              stroke="#B45309"
              dot={false}
              strokeWidth={2}
            />
            <Line
              dataKey="previousPrevious"
              name="Two periods ago"
              type="monotone"
              stroke="#64748B"
              dot={false}
              strokeWidth={2}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
