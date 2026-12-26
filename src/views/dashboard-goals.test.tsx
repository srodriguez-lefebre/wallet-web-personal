import { act, create } from "react-test-renderer";
import { Line, LineChart, PieChart, Tooltip } from "recharts";
import { expect, test, vi } from "vitest";
import { calculateAccountBalances } from "@shared/balances";
import { mockWalletData } from "@shared/mock-data";
import { formatMoney } from "@shared/money";

import { DashboardView } from "./dashboard-view";

import type { PropsWithChildren } from "react";

import { MetricCard } from "@/components/wallet/metric-card";
import { BalancePanel } from "@/features/overview/BalancePanel";
import { withWalletMetadata } from "@/test/legacy-wallet-view";

const state = vi.hoisted(() => ({ dataset: ((): unknown => undefined)() }));
vi.mock("@/providers/wallet-provider", () => ({
  useWallet: () =>
    withWalletMetadata({
      dataset: state.dataset,
      selectedMonth: "2026-06",
      selectedPeriodMode: "month",
      selectedDateRange: { from: "2026-06-01", to: "2026-06-30" },
      setRecordFilters: vi.fn(),
      recordDebtPayment: vi.fn(),
      isAllHistoryComplete: true,
    }),
}));
vi.mock("react-router-dom", () => ({
  useNavigate: () => vi.fn(),
  Link: ({ children }: PropsWithChildren) => <a>{children}</a>,
}));
vi.mock("@/lib/use-action-toast", () => ({
  useActionToast: () => ({ toast: null, runAction: vi.fn() }),
}));
vi.mock("recharts", () => {
  const Part = ({ children }: PropsWithChildren) => <div>{children}</div>;
  const parts = Object.fromEntries(
    ["CartesianGrid", "Cell", "Legend", "Pie", "ResponsiveContainer", "XAxis", "YAxis"].map(
      (name) => [name, Part],
    ),
  );
  return {
    ...parts,
    Line: () => null,
    LineChart: ({ children }: PropsWithChildren) => <div>{children}</div>,
    PieChart: ({ children }: PropsWithChildren) => <div>{children}</div>,
    Tooltip: () => null,
  };
});

test("dashboard excludes completed visible goals while keeping active goals", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const dataset = structuredClone(mockWalletData);
  const base = dataset.goals[0]!;
  dataset.goals = [
    {
      ...base,
      id: "closed-goal",
      name: "Closed trip",
      status: "completed",
      isVisible: true,
    },
    {
      ...base,
      id: "active-goal",
      name: "Upcoming trip",
      status: "active",
      isVisible: true,
    },
  ];
  state.dataset = dataset;
  let tree!: ReturnType<typeof create>;
  try {
    await act(async () => {
      tree = create(<DashboardView />);
    });
    const content = JSON.stringify(tree.toJSON());
    expect(content).not.toContain("Closed trip");
    expect(content).toContain("Upcoming trip");
  } finally {
    if (tree) await act(async () => tree.unmount());
    vi.unstubAllGlobals();
  }
});

test("Overview opens with the three balance series and the expense pie in the primary currency", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  state.dataset = structuredClone(mockWalletData);
  let tree: ReturnType<typeof create> | undefined;
  try {
    await act(async () => {
      tree = create(<DashboardView />);
    });
    await act(async () => {
      await import("@/features/overview/OverviewCharts");
    });
    const line = tree!.root.findByType(LineChart);
    expect(line.findAllByType(Line).map((series) => series.props.dataKey)).toEqual([
      "current",
      "previous",
      "previousPrevious",
    ]);
    const tooltip = tree!.root.findByType(PieChart).findByType(Tooltip);
    const format = tooltip.props.formatter as ((value: number) => string) | undefined;
    expect(format?.(1234.56789)).toBe(
      formatMoney(1234.57, mockWalletData.settings.primaryCurrency),
    );
  } finally {
    if (tree) await act(async () => tree?.unmount());
    vi.unstubAllGlobals();
  }
});

test.each([
  [0.01, "success"],
  [0, "success"],
  [-0.01, "danger"],
] as const)(
  "Balance and Cash flow use the sign of %s and keep their own currencies",
  async (amount, tone) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const balance = calculateAccountBalances(mockWalletData, new Date("2026-06-30T12:00:00Z")).find(
      ({ account }) => account.currency === "USD",
    )!;
    let tree!: ReturnType<typeof create>;
    try {
      await act(async () => {
        tree = create(
          <BalancePanel
            balance={{ ...balance, freeBalance: amount }}
            totals={{ primaryCurrency: "UYU", income: 10 + amount, expenses: 10, cashFlow: amount }}
            masked={false}
            onRecords={vi.fn()}
            onReports={vi.fn()}
            onAccounts={vi.fn()}
          />,
        );
      });
      const cards = tree.root.findAllByType(MetricCard);
      expect(cards.map(({ props }) => [props.label, props.tone, props.value])).toEqual([
        ["Balance", tone, formatMoney(amount, "USD")],
        ["Income", "success", formatMoney(10 + amount, "UYU")],
        ["Expenses", "danger", formatMoney(10, "UYU")],
        ["Cash flow", tone, formatMoney(amount, "UYU")],
      ]);
    } finally {
      if (tree) await act(async () => tree.unmount());
      vi.unstubAllGlobals();
    }
  },
);

vi.mock("@/hooks/wallet-entities", async () => {
  const { legacyEntityHooks } = await import("@/test/legacy-wallet-view");
  const { useWallet } = await import("@/providers/wallet-provider");
  const hooks = legacyEntityHooks(useWallet);
  return {
    ...hooks,
    useOverviewSummary: (selection: Parameters<typeof hooks.useAnalytics>[0]) => {
      const report = hooks.useAnalytics(selection);
      return report.totals;
    },
  };
});
