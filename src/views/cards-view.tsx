import { formatMoney } from "@shared/money";
import { CreditCard as CreditCardIcon, Plus, ChevronDown } from "lucide-react";
import { FormEvent, lazy, Suspense, useState } from "react";
import { Link } from "react-router-dom";

import type { CreditCard } from "@shared/types";

import { CardLimit } from "@/features/cards/CardLimit";
import { StatementAgenda } from "@/features/cards/StatementAgenda";
import { UpcomingPlans } from "@/features/cards/UpcomingPlans";
import { ConfirmDialog } from "@/components/ui/form";
import { useConfirmDialog } from "@/hooks/use-confirm-dialog";
import { readableForeground } from "@/lib/palette";
import { PageHeader } from "@/components/page/page-header";
import { ReadState } from "@/components/page/read-state";
import { ActionToast } from "@/components/ui/action-toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CardFormDialog } from "@/features/cards/CardFormDialog";
import { CardMailSettingsDialog } from "@/features/cards/CardMailSettingsDialog";
import { useCardReads } from "@/features/cards/use-card-reads";
import { draftFromCard, emptyDraft, type CardDraft } from "@/lib/card-draft";
import { useActionToast } from "@/lib/use-action-toast";
import { useWallet } from "@/providers/wallet-provider";

const CardInsights = lazy(() => import("@/features/cards/CardInsights"));
export function CardsView() {
  const { confirm, confirmationProps } = useConfirmDialog();
  const [expanded, setExpanded] = useState<string>();
  async function archive(card: CreditCard) {
    if (
      !(await confirm({
        title: "Archive card?",
        description:
          card.name +
          " • " +
          card.lastFour +
          " will no longer accept new purchases. Its history and outstanding statements remain available. You can restore it in Settings.",
        confirmLabel: "Archive card",
      }))
    )
      return;
    await runAction(() => deleteCreditCard(card.id), {
      processing: "Archiving card…",
      success: "Card archived",
      error: "Could not archive card",
    });
  }
  const {
    dataset,
    selectedMonth,
    selectedPeriodMode,
    selectedDateRange,
    addCreditCard,
    updateCreditCard,
    deleteCreditCard,
  } = useWallet();
  const [draft, setDraft] = useState<CardDraft>(emptyDraft);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [noticeCard, setNoticeCard] = useState<CreditCard | null>(null);
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const { toast, runAction } = useActionToast();
  const reads = useCardReads({
    ...selectedDateRange,
    selectedMonth,
    periodMode: selectedPeriodMode,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  const pendingStatements = reads.agenda.data ?? [];
  const cardSummaries = reads.entries;
  const hasCardData = !reads.isPending && !reads.isError;

  function setField<K extends keyof CardDraft>(key: K, value: CardDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function startCreate() {
    setEditingId(null);
    setDraft(emptyDraft());
    setError("");
    setShowForm(true);
  }

  function startEdit(card: CreditCard) {
    setEditingId(card.id);
    setDraft(draftFromCard(card));
    setError("");
    setShowForm(true);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (isSaving) return;
    const creditLimit = Number(draft.creditLimit);
    const closingDay = Number(draft.closingDay);
    const dueDay = Number(draft.dueDay);
    if (
      !draft.name.trim() ||
      !draft.issuer.trim() ||
      !/^\d{4}$/.test(draft.lastFour) ||
      creditLimit <= 0 ||
      closingDay < 1 ||
      closingDay > 31 ||
      dueDay < 1 ||
      dueDay > 31
    ) {
      setError("Complete the card details, limit, last four digits, closing and due days.");
      return;
    }
    const payload: Omit<CreditCard, "id"> = {
      name: draft.name.trim(),
      issuer: draft.issuer.trim(),
      lastFour: draft.lastFour,
      creditLimit,
      limitCurrency: draft.limitCurrency,
      closingDay,
      dueDay,
      billingTimeZone: draft.billingTimeZone,
      color: draft.color,
      icon: "credit-card",
      isActive: true,
      note: draft.note.trim() || undefined,
    };
    setIsSaving(true);
    setError("");
    try {
      if (editingId) {
        {
          const actionResult = await runAction(() => updateCreditCard(editingId, payload), {
            singleFlight: "save-card",
            processing: "Saving card...",
            success: "Card saved",
            error: "Could not save card",
          });
          if (!actionResult.ok) {
            const nextError = actionResult.error;
            setError(nextError instanceof Error ? nextError.message : "Could not save card");
            return;
          }
        }
      } else {
        {
          const actionResult = await runAction(() => addCreditCard(payload), {
            singleFlight: "save-card",
            processing: "Creating card...",
            success: "Card created",
            error: "Could not create card",
          });
          if (!actionResult.ok) {
            const nextError = actionResult.error;
            setError(nextError instanceof Error ? nextError.message : "Could not save card");
            return;
          }
        }
      }
      setShowForm(false);
      setEditingId(null);
      setDraft(emptyDraft());
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <ActionToast toast={toast} />
      <PageHeader
        title="Cards"
        description={"Statements & installments · " + dataset.settings.primaryCurrency}
      >
        <Button onClick={startCreate}>
          <Plus className="mr-2 h-4 w-4" />
          New card
        </Button>
      </PageHeader>

      <CardFormDialog
        open={showForm}
        onOpenChange={setShowForm}
        draft={draft}
        editingId={editingId}
        error={error}
        busy={isSaving}
        onFieldChange={setField}
        onSubmit={submit}
      />
      {noticeCard && (
        <CardMailSettingsDialog
          card={noticeCard}
          accounts={dataset.accounts}
          onClose={() => setNoticeCard(null)}
        />
      )}

      {confirmationProps.open && <ConfirmDialog {...confirmationProps} />}
      {hasCardData ? (
        <>
          <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1.22fr)_minmax(0,1fr)]">
            <StatementAgenda entries={pendingStatements} />
            <UpcomingPlans
              summaries={cardSummaries.map((item) => item.summary)}
              runAction={runAction}
            />
          </div>
          {!!cardSummaries.length && (
            <h2 className="text-lg font-semibold tracking-tight">Credit limits</h2>
          )}
          <div className="grid min-w-0 items-start gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {cardSummaries.map(({ summary }) => {
              const { card } = summary;
              const active = expanded === card.id;
              return (
                <Card className="min-w-0 space-y-4 p-4 sm:p-5" key={card.id}>
                  <div className="flex flex-wrap items-center gap-3">
                    <Link
                      className="flex min-w-0 flex-1 items-center gap-3 hover:underline"
                      to={"/cards/" + card.id}
                    >
                      <span
                        className="grid h-11 w-16 shrink-0 place-items-center rounded-xl shadow-sm"
                        style={{
                          color: readableForeground(card.color),
                          backgroundColor: card.color,
                        }}
                      >
                        <CreditCardIcon size={23} aria-hidden />
                      </span>
                      <div className="min-w-0">
                        <h3 className="font-semibold [overflow-wrap:anywhere]">{card.name}</h3>
                        <p className="text-xs text-muted-foreground">
                          {card.issuer} · •••• {card.lastFour}
                        </p>
                      </div>
                    </Link>
                    {!card.isActive && <Badge variant="muted">Archived</Badge>}
                  </div>
                  <CardLimit summary={summary} />
                  {summary.outstanding.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {summary.outstanding.map((item) => (
                        <Badge key={item.currency} variant="muted">
                          Outstanding {formatMoney(item.amount, item.currency)}
                        </Badge>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button className="grow" asChild>
                      <Link to={"/cards/" + card.id}>Open</Link>
                    </Button>
                    {card.isActive && (
                      <>
                        <Button variant="outline" className="grow" onClick={() => startEdit(card)}>
                          Edit
                        </Button>
                        <Button
                          variant="outline"
                          className="grow"
                          onClick={() => setNoticeCard(card)}
                        >
                          Bank notices
                        </Button>
                        <Button variant="ghost" className="grow" onClick={() => void archive(card)}>
                          Archive
                        </Button>
                      </>
                    )}
                  </div>
                  <div className="min-w-0 border-t pt-2">
                    <button
                      type="button"
                      aria-expanded={active}
                      className="flex min-h-10 w-full items-center justify-between gap-2 text-sm font-medium text-primary"
                      onClick={() => setExpanded(active ? undefined : card.id)}
                    >
                      Spending details{" "}
                      <ChevronDown className={active ? "rotate-180" : ""} size={16} />
                    </button>
                    {active && (
                      <Suspense fallback={<ReadState label="charts" error={false} />}>
                        <CardInsights card={card} selection={reads.selection} />
                      </Suspense>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        </>
      ) : (
        <div className="space-y-3">
          <ReadState label="cards" error={reads.isError} />
          {reads.refreshError && (
            <>
              <p role="alert">{reads.refreshError}</p>
              <Button variant="outline" onClick={reads.retryRefresh} disabled={reads.isRefreshing}>
                Retry cards
              </Button>
            </>
          )}
        </div>
      )}

      {hasCardData && cardSummaries.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            Create your first credit card to start tracking its limit and statement.
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
