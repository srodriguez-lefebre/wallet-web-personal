import { formatMoney } from "@shared/money";
import { Eye, EyeOff, Landmark } from "lucide-react";
import { useId, useState } from "react";

import type { AccountBalance, RecordFilters } from "@shared/types";
import type { AnalyticsResult } from "@shared/analytics-contract";

type Props = {
  balance?: AccountBalance;
  totals: AnalyticsResult;
  trend: Array<{ current: number | null }>;
  onRecords: (filters: RecordFilters) => void;
  onReports: () => void;
};
function Sparkline({ values }: { values: number[] }) {
  const id = useId().replaceAll(":", "");
  if (values.length < 2) return null;
  const lo = Math.min(...values),
    hi = Math.max(...values);
  const points = values.map((n, i) => [
    (i * 124) / (values.length - 1),
    hi === lo ? 24 : 44 - (40 * (n - lo)) / (hi - lo),
  ]);
  const line = points.map(([x, y]) => x + "," + y).join(" ");
  return (
    <svg
      viewBox="-3 0 130 54"
      aria-hidden
      className="w-1/4 max-w-44 shrink-0 overflow-visible sm:w-1/3"
    >
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".36" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon fill={"url(#" + id + ")"} points={"0,54 " + line + " 124,54"} />
      <polyline
        fill="none"
        stroke="#fff"
        strokeOpacity=".9"
        strokeWidth="1.6"
        strokeLinejoin="round"
        strokeLinecap="round"
        points={line}
      />
      <circle cx={124} cy={points.at(-1)?.[1]} r={2.6} fill="#fff" />
    </svg>
  );
}
export function BalancePanel({ balance, totals, trend, onRecords, onReports }: Props) {
  const [masked, setMasked] = useState(false);
  const currency = balance?.account.currency ?? totals.primaryCurrency;
  const money = (amount: number) => (masked ? "••••" : formatMoney(amount, currency));
  const periodMoney = (amount: number) =>
    masked ? "••••" : formatMoney(amount, totals.primaryCurrency);
  const items = [
    {
      label: "Income",
      value: totals.income,
      action: () => onRecords({ type: "income", spendingBasis: "statement" }),
    },
    {
      label: "Expenses",
      value: totals.expenses,
      action: () => onRecords({ type: "expense", spendingBasis: "statement" }),
    },
    { label: "Cash flow", value: totals.cashFlow, action: onReports },
  ];
  return (
    <section
      aria-label="Balance and cash flow"
      className="min-w-0 rounded-2xl bg-gradient-to-br from-[#103b9c] via-[#154fc7] to-[#1d5dd5] p-4 text-white shadow-soft sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold">Available balance</h2>
          <button
            type="button"
            aria-label={masked ? "Show balances" : "Hide balances"}
            onClick={() => setMasked(!masked)}
            className="rounded-full bg-white/10 p-2 hover:bg-white/20 focus-visible:outline-white"
          >
            {masked ? <Eye size={15} /> : <EyeOff size={15} />}
          </button>
        </div>
        {balance && (
          <button
            type="button"
            onClick={() => onRecords({ accountId: balance.account.id, type: "all" })}
            className="flex max-w-full min-w-0 items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium hover:bg-white/20 focus-visible:outline-white"
          >
            <Landmark size={13} className="shrink-0" />
            <span className="truncate">{balance.account.name}</span>
          </button>
        )}
      </div>
      <div className="my-4 flex items-center justify-between gap-3">
        <div className="min-w-0">
          {balance ? (
            <button
              onClick={() => onRecords({ accountId: balance.account.id, type: "all" })}
              type="button"
              className="max-w-full break-words text-left text-[clamp(1.6rem,7vw,2.35rem)] font-bold leading-tight tracking-tight tabular-nums focus-visible:outline-white"
            >
              {money(balance.freeBalance)}{" "}
              <span className="text-sm font-semibold tracking-normal">{currency}</span>
            </button>
          ) : (
            <p className="text-lg font-semibold">Choose a primary account</p>
          )}
          <p className="mt-1 text-xs font-medium text-blue-50">Today · after goal reservations</p>
        </div>
        {!masked && (
          <Sparkline
            values={trend.flatMap((p) =>
              p.current !== null && Number.isFinite(p.current) ? [p.current] : [],
            )}
          />
        )}
      </div>
      {balance && (
        <div className="mb-4 flex flex-wrap gap-x-5 gap-y-1 text-xs text-blue-50">
          <span>
            Reserved <strong className="text-white">{money(balance.reserved)}</strong>
          </span>
          <span title="Available after all dated account movements">
            Projected{" "}
            <strong className="text-white">
              {money(balance.projectedBalance ?? balance.freeBalance)}
            </strong>
          </span>
        </div>
      )}
      <div className="grid grid-cols-3 divide-x divide-white/25 border-t border-white/25 pt-3">
        {items.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={item.action}
            className="min-w-0 px-2 text-left first:pl-0 last:pr-0 hover:underline focus-visible:outline-white sm:px-4"
          >
            <span className="block text-xs font-medium text-blue-50">{item.label}</span>
            <strong className="mt-1 block text-sm tabular-nums [overflow-wrap:anywhere] sm:text-lg">
              {periodMoney(item.value)}
            </strong>
          </button>
        ))}
      </div>
    </section>
  );
}
