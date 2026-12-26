import { formatMoney } from "@shared/money";
import { paymentStatusLabels, paymentTypeLabels, recordTypeLabels } from "@shared/constants";
import { normalizeBankMerchant, recordReviewDate, splitImportNote } from "@shared/record-review";
import { Archive } from "lucide-react";

import type { PaymentType, WalletRecord } from "@shared/types";
import type { RecordIndexes } from "./record-indexes";
import type { useRecordsView } from "./use-records-view";

import { useConfirmDialog } from "@/hooks/use-confirm-dialog";
import { ConfirmDialog } from "@/components/ui/form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CategoryIcon } from "@/components/wallet/category-icon";
import { ImportHistory } from "@/components/wallet/record-import-history";
import { ReviewRecordActions } from "@/components/wallet/review-record-actions";
import { InstallmentButton } from "@/features/cards/Installments";
import { cn } from "@/lib/utils";
import { readableForeground } from "@/lib/palette";

const paymentMethodClasses: Record<PaymentType, string> = {
  cash: "bg-muted text-muted-foreground",
  debit: "bg-emerald-50 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300",
  credit: "bg-blue-50 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300",
  transfer: "bg-violet-50 text-violet-800 dark:bg-violet-900/30 dark:text-violet-300",
  other: "bg-muted text-muted-foreground",
};
function formatRecordDateTime(value: string) {
  return new Intl.DateTimeFormat("en-US", {
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
    minute: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(value));
}
export type RecordRowModel = Pick<
  ReturnType<typeof useRecordsView>,
  | "dataset"
  | "merchantCorrections"
  | "loadRecord"
  | "reviewSeenThrough"
  | "runAction"
  | "deleteRecord"
  | "reviewCategories"
  | "reviewWrite"
  | "saveReview"
>;
export function RecordRow({
  record,
  model,
  indexes,
}: {
  record: WalletRecord;
  model: RecordRowModel;
  indexes: RecordIndexes;
}) {
  const {
    dataset,
    merchantCorrections,
    loadRecord,
    reviewSeenThrough,
    runAction,
    deleteRecord,
    reviewCategories,
    reviewWrite,
    saveReview,
  } = model;

  const category = record.categoryId ? indexes.categories.get(record.categoryId) : undefined;
  const account = record.accountId ? indexes.accounts.get(record.accountId) : undefined;
  const creditCard = record.creditCardId ? indexes.cards.get(record.creditCardId) : undefined;
  const tags = record.tagIds.map((id) => indexes.tags.get(id)).filter(Boolean);

  const review = record.paymentStatus === "needs_review";
  const parsedNote = splitImportNote(record.note);
  const correction = record.importMerchant
    ? merchantCorrections.get(normalizeBankMerchant(record.importMerchant))
    : undefined;
  const modelSuggestion =
    record.suggestedCategoryId && !indexes.categoryParentIds.has(record.suggestedCategoryId)
      ? indexes.categories.get(record.suggestedCategoryId)
      : undefined;
  const { confirm, confirmationProps } = useConfirmDialog();
  const categoryName = category
    ? (indexes.categoryNames.get(category.id) ?? category.name)
    : record.type === "transfer"
      ? "Transfer"
      : "Uncategorized";
  const merchant = record.counterpartyName || record.importMerchant;
  const bill = record.billedInstallments;
  const amount = bill?.length ? bill.reduce((sum, p) => sum + p.amount, 0) : record.amount;
  const label = merchant || categoryName;
  const source = [account?.name, creditCard && creditCard.name + " · " + creditCard.lastFour]
    .filter(Boolean)
    .join(" · ");
  async function archive() {
    if (
      !(await confirm({
        title: "Archive record?",
        description:
          label +
          " · " +
          formatMoney(record.amount, record.currency) +
          " will be excluded from balances and reports. Restore it in Settings.",
        confirmLabel: "Confirm archive",
      }))
    )
      return;
    await runAction(() => deleteRecord(record.id), {
      processing: "Archiving record…",
      success: "Record archived",
      error: "Could not archive record",
    });
  }
  return (
    <article
      key={record.id}
      className={cn("min-w-0 py-2.5", review && "rounded-xl bg-amber-500/[0.05] px-2")}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <button
          type="button"
          role="button"
          tabIndex={0}
          onClick={() => loadRecord(record)}
          className="group grid min-h-11 min-w-0 flex-1 basis-52 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 rounded-xl text-left transition hover:bg-muted/70 sm:gap-3 sm:p-1"
        >
          <CategoryIcon
            icon={category?.icon}
            color={category?.color ?? "#2563EB"}
            className="rounded-xl"
          />
          <div className="min-w-0 text-sm">
            <p className="truncate font-semibold group-hover:text-primary" title={label}>
              {label}
            </p>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {merchant && <span>{categoryName}</span>}
              {merchant && source && " · "}
              {source}
            </p>
            {parsedNote.note && (
              <p
                className="mt-0.5 hidden truncate text-xs text-muted-foreground sm:block"
                title={parsedNote.note}
              >
                {parsedNote.note}
              </p>
            )}
            <div className="mt-1 hidden flex-wrap items-center gap-1 sm:flex">
              {tags.map((tag) =>
                tag ? (
                  <Badge key={tag.id} variant="info">
                    {tag.name}
                  </Badge>
                ) : null,
              )}
              <span className="text-xs text-muted-foreground">{recordTypeLabels[record.type]}</span>
              <Badge
                variant="muted"
                className={paymentMethodClasses[record.paymentType]}
                style={
                  record.paymentType === "credit" && creditCard
                    ? {
                        color: readableForeground(creditCard.color),
                        backgroundColor: creditCard.color,
                      }
                    : undefined
                }
              >
                {paymentTypeLabels[record.paymentType]}
              </Badge>
            </div>
          </div>
          <div className="min-w-0 text-right">
            <p
              className={cn(
                "text-sm font-semibold tabular-nums sm:text-base",
                record.type === "income" && "text-emerald-800 dark:text-emerald-300",
                record.paymentStatus === "cancelled" && "line-through",
              )}
            >
              {record.type === "expense" ? "-" : record.type === "income" ? "+" : ""}
              {formatMoney(amount, record.currency)}
            </p>
            <p className="mt-1 hidden text-xs text-muted-foreground sm:block">
              {formatRecordDateTime(record.occurredAt)}
            </p>
            {record.paymentStatus !== "cleared" && (
              <Badge variant={review ? "warning" : "muted"} className="mt-1">
                {paymentStatusLabels[record.paymentStatus]}
              </Badge>
            )}
            {review && Date.parse(recordReviewDate(record)) > reviewSeenThrough && (
              <Badge variant="warning">New</Badge>
            )}
          </div>
          {bill?.length ? (
            <div className="col-span-full rounded-lg bg-primary/[0.07] p-2 text-xs">
              <span className="font-semibold text-primary">
                {bill
                  .map(
                    (part) =>
                      "Installment " +
                      part.number +
                      "/" +
                      record.installmentCount +
                      " · " +
                      formatMoney(part.amount, record.currency),
                  )
                  .join("  /  ")}
              </span>
              <p className="mt-1 text-muted-foreground">
                Purchased {formatRecordDateTime(record.occurredAt)} ·{" "}
                {formatMoney(record.amount, record.currency)} total
              </p>
            </div>
          ) : null}
        </button>
        {creditCard &&
          record.installmentCount !== undefined &&
          record.installmentsPaid !== undefined && (
            <InstallmentButton
              card={creditCard}
              walletId={record.id}
              count={record.installmentCount}
              paid={record.installmentsPaid}
              runAction={runAction}
              highlight={bill?.map((part) => part.number)}
            />
          )}
        {!record.cardLock &&
          !record.installmentCount &&
          record.linkedCardRecordKind !== "refund" && (
            <Button
              variant="ghost"
              size="icon"
              className="hidden text-muted-foreground sm:inline-flex"
              aria-label="Archive record"
              onClick={() => void archive()}
            >
              <Archive size={16} />
            </Button>
          )}
      </div>
      {confirmationProps.open && <ConfirmDialog {...confirmationProps} />}
      {review && (
        <ReviewRecordActions
          key={`${record.id}:${record.updatedAt ?? record.categoryId}`}
          record={record}
          dataset={dataset}
          categories={reviewCategories}
          suggestion={correction?.category ?? modelSuggestion}
          isAiSuggestion={Boolean(!correction && modelSuggestion)}
          autoApply={Boolean(
            correction?.record.merchantCorrection?.autoApply &&
            correction.category.id === record.categoryId,
          )}
          busy={Boolean(reviewWrite)}
          onSave={(patch) => void saveReview(record, patch)}
        />
      )}
      {Boolean(record.importHistory?.length || parsedNote.history.length) && (
        <div className="px-3 pb-3">
          <ImportHistory record={record} />
        </div>
      )}
    </article>
  );
}
