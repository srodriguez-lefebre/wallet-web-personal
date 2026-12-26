import { Plus } from "lucide-react";

import { RecordFormDialog } from "./RecordFormDialog";
import { RecordFilters, RecordToolbar } from "./RecordFilters";
import { RecordList } from "./RecordList";
import { ReviewQueueBanner } from "./ReviewQueueBanner";
import { useRecordsView } from "./use-records-view";

import { AccountStateSummary } from "@/components/wallet/account-state-summary";
import { Button } from "@/components/ui/button";
import { ActionToast } from "@/components/ui/action-toast";
import { PageHeader } from "@/components/page/page-header";
export function RecordsView() {
  const model = useRecordsView();
  const { openNewRecordDialog, toast, selectedAccountBalance, form } = model;
  return (
    <div>
      <ActionToast toast={toast} />
      <PageHeader
        title="Records"
        description={
          (model.selectedPeriodMode === "all"
            ? "All dates"
            : model.selectedPeriodMode === "custom"
              ? "Custom range"
              : model.selectedMonth) +
          " · " +
          model.dataset.settings.primaryCurrency
        }
      >
        <Button onClick={openNewRecordDialog}>
          <Plus className="h-4 w-4" />
          New
        </Button>
      </PageHeader>
      <RecordToolbar model={model} />
      <ReviewQueueBanner model={model} />
      {model.recordFilters.spendingBasis === "statement" && (
        <p className="mb-4 rounded-xl bg-primary/[0.07] p-3 text-sm">
          This period includes purchases and installments by statement close. Open a purchase to see
          the original total.
        </p>
      )}
      {selectedAccountBalance ? <AccountStateSummary balance={selectedAccountBalance} /> : null}

      <RecordFormDialog model={form} />

      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-[250px_minmax(0,1fr)]">
        <RecordFilters model={model} />

        <RecordList model={model} />
      </div>
    </div>
  );
}
