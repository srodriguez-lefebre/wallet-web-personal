import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { formatMoney } from "@shared/money";

import { BalanceTooltip } from "./BalanceTooltip";

const period = {
  periodMode: "month",
  selectedMonth: "2026-12",
  from: "2026-12-01",
  to: "2026-12-31",
} as const;
const point = { day: "Day 21", current: 6923.27, previous: -10188.71, previousPrevious: -7063.92 };

test("the balance tooltip pairs each date with its own signed balance", () => {
  const html = renderToStaticMarkup(
    <BalanceTooltip period={period} point={point} dayIndex={20} currency="UYU" compact={false} />,
  );
  expect(html).toContain("UYU");
  const values = html.split("</strong>");
  for (const [i, date, amount] of [
    [0, "Dec 21, 2026", point.current],
    [1, "Nov 21", point.previous],
    [2, "Oct 21", point.previousPrevious],
  ] as const) {
    expect(values[i]).toContain(date);
    expect(values[i]).toContain(formatMoney(amount, "UYU"));
  }
});

test("a missing day in February is omitted while a zero balance is shown", () => {
  const html = renderToStaticMarkup(
    <BalanceTooltip
      period={{ ...period, selectedMonth: "2026-02", from: "2026-02-01", to: "2026-02-28" }}
      point={{ day: "Day 31", current: null, previous: 0, previousPrevious: -10 }}
      dayIndex={30}
      currency="USD"
      compact={false}
    />,
  );
  expect(html).not.toContain("Current period");
  expect(html).not.toContain("Mar");
  expect(html).toContain("Jan 31, 2026");
  expect(html).toContain("Dec 31, 2025");
  expect(html).toContain(formatMoney(0, "USD"));
});

test("custom ranges compare the same offset across calendar years", () => {
  const html = renderToStaticMarkup(
    <BalanceTooltip
      period={{
        periodMode: "custom",
        selectedMonth: "2026-01",
        from: "2025-12-30",
        to: "2026-01-05",
      }}
      point={{ ...point, day: "Day 3" }}
      dayIndex={2}
      currency="UYU"
      compact={false}
    />,
  );
  expect(html).toContain("Jan 1, 2026");
  expect(html).toContain("Dec 25, 2025");
  expect(html).toContain("Dec 18, 2025");
});
