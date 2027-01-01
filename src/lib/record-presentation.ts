import type { WalletRecord } from "@shared/types";

export function recordAmountClass({
  type,
  paymentStatus,
}: Pick<WalletRecord, "type" | "paymentStatus">) {
  if (paymentStatus === "cancelled") return "text-muted-foreground line-through";
  if (type === "income") return "text-[#007f39] dark:text-green-400";
  if (type === "expense") return "text-[#d61e29] dark:text-red-400";
  return "text-foreground";
}
