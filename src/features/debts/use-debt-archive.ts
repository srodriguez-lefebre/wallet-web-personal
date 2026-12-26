import { formatMoney } from "@shared/money";

import type { DebtAction } from "./debt-draft";
import type { Debt, RecurringDebt } from "@shared/types";

import { useConfirmDialog } from "@/hooks/use-confirm-dialog";
import { useWallet } from "@/providers/wallet-provider";
export function useDebtArchive(runAction: DebtAction) {
  const { confirm, confirmationProps } = useConfirmDialog();
  const { debtRecordCounts, archivedDebtRecordCounts, deleteDebt, deleteRecurringDebt, dataset } =
    useWallet();
  async function archive(item: Debt | RecurringDebt) {
    const recurring = "dayOfMonth" in item;
    const count = recurring
      ? dataset.debts.filter((d) => d.recurringDebtId === item.id).length
      : (debtRecordCounts[item.id] ?? 0) + (archivedDebtRecordCounts?.[item.id] ?? 0);
    const impact = recurring
      ? "Stops future charges. Existing debts (" + count + ") and their payments will be kept."
      : (item.pendingAmount === undefined
          ? "Balance unknown."
          : formatMoney(item.pendingAmount, item.currency) + " outstanding.") +
        " This debt leaves the totals. All linked records (" +
        count +
        ") and adjustments will be kept.";
    const ok = await confirm({
      title: recurring ? "Archive monthly rule?" : "Archive debt?",
      description: item.name + " · " + impact + " Restore it in Settings → Archive.",
      confirmLabel: "Archive",
    });
    if (!ok) return;
    await runAction(() => (recurring ? deleteRecurringDebt(item.id) : deleteDebt(item.id)), {
      singleFlight: "archive:" + item.id,
      processing: "Archiving…",
      success: recurring ? "Rule archived" : "Debt archived",
      error: "Could not archive this item",
    });
  }
  return { archive, confirmationProps };
}
