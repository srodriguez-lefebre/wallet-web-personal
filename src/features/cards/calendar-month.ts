import { billingDate } from "@shared/card-cycle";

import type { CreditCard } from "@shared/types";
export function calendarMonth(iso: string, zone?: CreditCard["billingTimeZone"]) {
  return new Date(billingDate(iso, zone)).toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}
