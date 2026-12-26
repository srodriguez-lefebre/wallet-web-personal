import { Plus, Search, SlidersHorizontal } from "lucide-react";
import { useId, useRef, useState } from "react";

import type { PaymentStatus, RecordFilters as Filters, RecordType } from "@shared/types";
import type { useRecordsView } from "./use-records-view";

import { NativeSelect, Input, Field, Textarea, FormDialog } from "@/components/ui/form";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CategoryCombobox } from "@/components/ui/form/category-combobox";
import { cn } from "@/lib/utils";

type Model = ReturnType<typeof useRecordsView>;
type FilterProps = { model: Model; draft?: Filters; change?: (next: Filters) => void };
function FilterFields({ model, draft, change }: FilterProps) {
  const id = useId();
  const filters = draft ?? model.recordFilters;
  const update = change ?? model.setRecordFilters;
  const { dataset, categories } = model;
  return (
    <>
      <Field label="Record type" htmlFor={id + "-type"}>
        <NativeSelect
          id={id + "-type"}
          value={filters.type ?? "all"}
          onChange={(e) => update({ type: e.target.value as RecordType | "all" })}
        >
          <option value="all">All</option>
          <option value="expense">Expenses</option>
          <option value="income">Income</option>
          <option value="transfer">Transfers</option>
        </NativeSelect>
      </Field>
      <Field label="Status" htmlFor={id + "-status"}>
        <NativeSelect
          id={id + "-status"}
          value={filters.paymentStatus ?? "all"}
          onChange={(e) => {
            if (!draft && model.isReviewQueueOpen && e.target.value === "all")
              model.closeReviewQueue();
            else update({ paymentStatus: e.target.value as PaymentStatus | "all" });
          }}
        >
          <option value="all">All statuses</option>
          <option value="needs_review">Needs review</option>
          <option value="cleared">Cleared</option>
          <option value="pending">Pending</option>
          <option value="cancelled">Cancelled</option>
        </NativeSelect>
      </Field>
      <Field label="Account" htmlFor={id + "-account"}>
        <NativeSelect
          id={id + "-account"}
          value={filters.accountId ?? ""}
          onChange={(e) => update({ accountId: e.target.value || undefined })}
        >
          <option value="">All accounts</option>
          {dataset.accounts.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Card" htmlFor={id + "-card"}>
        <NativeSelect
          id={id + "-card"}
          value={filters.creditCardId ?? ""}
          onChange={(e) =>
            update({
              creditCardId: e.target.value || undefined,
              accountId: e.target.value ? undefined : filters.accountId,
            })
          }
        >
          <option value="">All cards</option>
          {dataset.creditCards.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name} · {item.lastFour}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Category" htmlFor={id + "-category"}>
        <CategoryCombobox
          id={id + "-category"}
          label="Category"
          categories={categories}
          value={filters.categoryId}
          allowEmpty
          emptyLabel="All categories"
          filter={() => true}
          onChange={(categoryId) => update({ categoryId: categoryId || undefined })}
        />
      </Field>
      <Field label="Tag" htmlFor={id + "-tag"}>
        <NativeSelect
          id={id + "-tag"}
          value={filters.tagId ?? ""}
          onChange={(e) => update({ tagId: e.target.value || undefined })}
        >
          <option value="">All tags</option>
          {dataset.tags.map((tag) => (
            <option key={tag.id} value={tag.id}>
              {tag.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Goal" htmlFor={id + "-goal"}>
        <NativeSelect
          id={id + "-goal"}
          value={filters.goalId ?? ""}
          onChange={(e) => update({ goalId: e.target.value || undefined })}
        >
          <option value="">All goals</option>
          {dataset.goals.map((goal) => (
            <option key={goal.id} value={goal.id}>
              {goal.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      {draft || model.showNoteFilter || filters.note ? (
        <Field label="Note contains" htmlFor={id + "-note"}>
          <Textarea
            id={id + "-note"}
            ref={draft ? undefined : model.focusNoteInput}
            rows={2}
            value={filters.note ?? ""}
            onChange={(e) => update({ note: e.target.value })}
            placeholder="Paste part of a note"
            className="min-h-16"
          />
        </Field>
      ) : (
        <Button type="button" variant="outline" onClick={model.openNoteFilter}>
          <Plus size={16} /> Add filter · Note
        </Button>
      )}
    </>
  );
}

export function RecordFilters({ model }: { model: Model }) {
  return (
    <Card className="hidden h-fit min-w-0 p-4 xl:block">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">Filters</h2>
        <Button
          size="sm"
          variant="ghost"
          className="text-primary"
          onClick={() => {
            model.clearRecordFilters();
            model.setShowNoteFilter(false);
          }}
        >
          Reset
        </Button>
      </div>
      <div className="grid min-w-0 gap-3">
        <FilterFields model={model} />
      </div>
    </Card>
  );
}

export function RecordToolbar({ model }: { model: Model }) {
  const {
    isReviewQueueOpen,
    reviewCount,
    newReviewCount,
    toggleReviewQueue,
    recordFilters,
    appliedFilters,
    setRecordFilters,
    clearRecordFilters,
  } = model;
  const filterTrigger = useRef<HTMLButtonElement>(null);
  const [draft, setDraft] = useState<Filters>();
  const installments = recordFilters.installmentsOnly === "true";
  const count = appliedFilters.filter(([key]) => key !== "search").length;
  const chip = (active: boolean) =>
    cn(
      "min-h-9 rounded-full border bg-card px-3 text-xs font-medium hover:bg-secondary sm:text-sm",
      active && "border-foreground bg-foreground text-background hover:bg-foreground/90",
    );
  const reset = () => {
    if (isReviewQueueOpen) model.closeReviewQueue();
    else clearRecordFilters();
  };
  function apply() {
    if (!draft) return;
    if (isReviewQueueOpen && draft.paymentStatus === "all") model.closeReviewQueue();
    else {
      if (!isReviewQueueOpen || draft.paymentStatus !== "needs_review") clearRecordFilters();
      setRecordFilters(draft);
    }
    setDraft(undefined);
  }
  return (
    <div className="mb-4 grid min-w-0 gap-3">
      <div className="flex min-w-0 gap-2">
        <div className="relative min-w-0 flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-3.5 text-muted-foreground"
            size={17}
            aria-hidden
          />
          <Input
            value={recordFilters.search ?? ""}
            type="search"
            maxLength={100}
            aria-label="Search records"
            className="h-11 rounded-xl border-input bg-card pl-10"
            placeholder="Search records"
            onChange={(e) => model.updateSearch(e.target.value)}
          />
        </div>
        <Button
          ref={filterTrigger}
          className="h-11 rounded-xl px-3 xl:hidden"
          variant="outline"
          aria-haspopup="dialog"
          onClick={() => setDraft({ ...recordFilters })}
        >
          <SlidersHorizontal size={16} /> Filters{count ? " (" + count + ")" : ""}
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={chip(!isReviewQueueOpen && !installments && !appliedFilters.length)}
          aria-pressed={!isReviewQueueOpen && !appliedFilters.length}
          onClick={reset}
        >
          All
        </button>
        <button
          type="button"
          className={chip(isReviewQueueOpen)}
          aria-pressed={isReviewQueueOpen}
          title={isReviewQueueOpen ? "Close review queue" : "Open review queue"}
          aria-controls="record-results"
          onClick={toggleReviewQueue}
        >
          Review ({reviewCount})
          {newReviewCount > 0 && <span className="ml-1 text-xs">· {newReviewCount} new</span>}
        </button>
        <button
          type="button"
          className={chip(installments)}
          aria-pressed={installments}
          onClick={() => {
            if (isReviewQueueOpen) clearRecordFilters();
            setRecordFilters({ installmentsOnly: installments ? undefined : "true" });
          }}
        >
          Installments
        </button>
      </div>
      {draft && (
        <FormDialog
          open
          onOpenChange={() => setDraft(undefined)}
          title="Filters"
          returnFocus={() => filterTrigger.current?.focus({ preventScroll: true })}
          description="Choose which records to show in this period."
          saveLabel="Apply filters"
          onSubmit={apply}
          fieldsClassName="grid grid-cols-1 gap-3 sm:grid-cols-2"
          footer={
            <Button
              type="button"
              variant="outline"
              onClick={() => setDraft({ type: "all", paymentStatus: "all" })}
            >
              Reset
            </Button>
          }
        >
          <FilterFields
            model={model}
            draft={draft}
            change={(patch) => setDraft({ ...draft, ...patch })}
          />
        </FormDialog>
      )}
    </div>
  );
}
