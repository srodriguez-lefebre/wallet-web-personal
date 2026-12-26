import { sql } from "drizzle-orm";

// Spending projections use the date on the statement. Unsplit purchases, transfers,
// income, and the explicit purchase basis follow the viewer's local calendar.
export function spendingDay({
  spendingBasis,
  timeZone,
}: {
  spendingBasis?: "purchase" | "statement";
  timeZone: string;
}) {
  const local = sql`(r.occurred_at AT TIME ZONE ${timeZone})::date`;
  return spendingBasis === "purchase" ? local : sql`coalesce(r.statement_day,${local})`;
}
