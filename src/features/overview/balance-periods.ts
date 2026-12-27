import { addDays, parseISO } from "date-fns";
import { relativeDateRanges, relativeMonthKeys } from "@shared/dates";

import type { BalanceTrendQuery } from "@shared/report-contract";

export const balancePeriods = [
  { key: "current", name: "Current period", color: "hsl(var(--primary))" },
  { key: "previous", name: "Previous period", color: "var(--previous)" },
  { key: "previousPrevious", name: "Two periods ago", color: "var(--earlier)" },
] as const;

export type BalancePeriod = Pick<BalanceTrendQuery, "selectedMonth" | "from" | "to" | "periodMode">;

export function balanceDatesForDay(period: BalancePeriod, dayIndex: number) {
  // The chart compares days by position. The shared helpers return the oldest period first.
  const starts =
    period.periodMode === "custom"
      ? relativeDateRanges(period).map((range) => range.from)
      : relativeMonthKeys(period.selectedMonth).map((month) => month + "-01");
  return starts.reverse().map((start) => addDays(parseISO(start), dayIndex));
}
