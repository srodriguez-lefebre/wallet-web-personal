import { useState, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { formatMoney } from "@shared/money";
import { summarizeInvestmentsByCurrency } from "@shared/planning";

import type { CurrencyCode, Investment } from "@shared/types";

import { useWallet } from "@/providers/wallet-provider";
import { commitDraftRows, draftBaseline } from "@/lib/draft-list";
import { useActionToast } from "@/lib/use-action-toast";
import { useConfirmDialog } from "@/hooks/use-confirm-dialog";
import { localDateInput } from "@/lib/date-input";
export interface InvestmentDraft {
  id: string;
  name: string;
  type: Investment["type"];
  amountInvested: string;
  currentValue: string;
  currency: CurrencyCode;
  startedAt: string;
  isVisible: boolean;
  note: string;
  isDeleted: boolean;
}

function buildInvestmentDrafts(investments: Investment[]): InvestmentDraft[] {
  return investments.map((investment) => ({
    id: investment.id,
    name: investment.name,
    type: investment.type,
    amountInvested: String(investment.amountInvested),
    currentValue: String(investment.currentValue),
    currency: investment.currency,
    startedAt: investment.startedAt,
    isVisible: investment.isVisible,
    note: investment.note ?? "",
    isDeleted: false,
  }));
}

export function useInvestments() {
  const savedDrafts = useRef(new Map<string, string>());
  const navigate = useNavigate();
  const { dataset, addInvestment, updateInvestment, deleteInvestment } = useWallet();
  const [showHidden, setShowHidden] = useState(false);
  const { toast, runAction } = useActionToast();
  const [isSaving, setIsSaving] = useState(false);
  const saving = useRef(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editError, setEditError] = useState("");
  const [investmentDrafts, setInvestmentDrafts] = useState<InvestmentDraft[]>(() =>
    buildInvestmentDrafts(dataset.investments),
  );

  const { confirm, confirmationProps } = useConfirmDialog();
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const empty = (): InvestmentDraft => ({
    id: "",
    name: "",
    type: "fund",
    amountInvested: "",
    currentValue: "",
    currency: dataset.settings.primaryCurrency,
    startedAt: localDateInput(),
    isVisible: true,
    note: "",
    isDeleted: false,
  });
  const [creation, setCreation] = useState(empty);
  const visibleInvestments = dataset.investments.filter(
    (investment) => showHidden || investment.isVisible,
  );
  const portfolio = summarizeInvestmentsByCurrency(visibleInvestments);

  const visibleInvestmentDrafts = investmentDrafts.filter(
    (draft) => !draft.isDeleted && (showHidden || draft.isVisible),
  );
  const shouldShowInvestmentsPanel = isEditing
    ? visibleInvestmentDrafts.length > 0
    : visibleInvestments.length > 0;

  function startEditingInvestments() {
    savedDrafts.current = draftBaseline(buildInvestmentDrafts(dataset.investments));
    setInvestmentDrafts(buildInvestmentDrafts(dataset.investments));
    setShowHidden(false);
    setEditError("");
    setIsEditing(true);
  }

  function cancelEditingInvestments() {
    setInvestmentDrafts(buildInvestmentDrafts(dataset.investments));
    setShowHidden(false);
    setEditError("");
    setIsEditing(false);
  }

  function updateInvestmentDraft(investmentIdToUpdate: string, patch: Partial<InvestmentDraft>) {
    setInvestmentDrafts((current) =>
      current.map((draft) =>
        draft.id === investmentIdToUpdate
          ? {
              ...draft,
              ...patch,
            }
          : draft,
      ),
    );
  }

  async function markInvestmentForDeletion(investmentIdToDelete: string) {
    const item = dataset.investments.find((i) => i.id === investmentIdToDelete);
    if (
      !item ||
      !(await confirm({
        title: "Archive investment?",
        description:
          item.name +
          " · " +
          formatMoney(item.currentValue, item.currency) +
          " will leave your portfolio when you save. Restore it in Settings → Archive.",
        confirmLabel: "Mark for archive",
      }))
    )
      return;

    setInvestmentDrafts((current) =>
      current.map((draft) =>
        draft.id === investmentIdToDelete
          ? {
              ...draft,
              isDeleted: true,
            }
          : draft,
      ),
    );
  }

  async function saveInvestmentEdits() {
    if (saving.current) return;
    const activeDrafts = investmentDrafts.filter((draft) => !draft.isDeleted);
    const invalidDraft = activeDrafts.find(
      (draft) =>
        !draft.name.trim() ||
        !draft.startedAt ||
        Number(draft.amountInvested) <= 0 ||
        !draft.currentValue.trim() ||
        !Number.isFinite(Number(draft.amountInvested)) ||
        !Number.isFinite(Number(draft.currentValue)) ||
        Number(draft.currentValue) < 0,
    );

    if (invalidDraft) {
      setEditError("Review name, invested amount, and current value for each investment.");
      return;
    }

    saving.current = true;
    setIsSaving(true);
    try {
      {
        const actionResult = await runAction(
          async () => {
            await commitDraftRows(investmentDrafts, savedDrafts.current, (draft) =>
              draft.isDeleted
                ? deleteInvestment(draft.id)
                : updateInvestment(draft.id, {
                    name: draft.name.trim(),
                    type: draft.type,
                    amountInvested: Number(draft.amountInvested),
                    currentValue: Number(draft.currentValue),
                    currency: draft.currency,
                    startedAt: draft.startedAt,
                    isVisible: draft.isVisible,
                    note: draft.note.trim() || null,
                  }),
            );
          },
          {
            processing: "Saving investments...",
            success: "Investments saved",
            error: "Could not save investments",
          },
        );
        if (!actionResult.ok) {
          const error = actionResult.error;
          setEditError(error instanceof Error ? error.message : "Could not save investments.");
          return;
        }
      }
      setShowHidden(false);
      setEditError("");
      setIsEditing(false);
    } finally {
      saving.current = false;
      setIsSaving(false);
    }
  }

  async function handleCreateInvestment() {
    const { name, amountInvested, currentValue, type, currency, startedAt, isVisible, note } =
      creation;
    if (saving.current) return;
    const invested = Number(amountInvested);
    const current = Number(currentValue || amountInvested);
    if (
      !name.trim() ||
      !Number.isFinite(invested) ||
      !Number.isFinite(current) ||
      invested <= 0 ||
      current < 0
    ) {
      setEditError("Enter a name, positive acquisition cost, and current value of zero or more.");
      return;
    }

    saving.current = true;
    setIsSaving(true);
    setEditError("");
    try {
      const actionResult = await runAction(
        () =>
          addInvestment({
            name: name.trim(),
            type,
            amountInvested: invested,
            currentValue: current,
            currency,
            startedAt,
            isVisible,
            note: note || undefined,
          }),
        {
          processing: "Creating investment...",
          success: "Investment created",
          error: "Could not create investment",
        },
      );
      if (!actionResult.ok) {
        const error = actionResult.error;
        setEditError(error instanceof Error ? error.message : "Could not create investment.");
        return;
      }
      const id = actionResult.value;

      setCreation(empty());
      setIsCreateOpen(false);
      void navigate(`/investments/${id}`);
    } finally {
      saving.current = false;
      setIsSaving(false);
    }
  }

  return {
    toast,
    isEditing,
    showHidden,
    setShowHidden,
    isSaving,
    cancelEditingInvestments,
    saveInvestmentEdits,
    startEditingInvestments,
    dataset,
    editError,
    setEditError,
    isCreateOpen,
    setIsCreateOpen,
    creation,
    setCreation,
    handleCreateInvestment,
    shouldShowInvestmentsPanel,
    portfolio,
    visibleInvestments,
    visibleInvestmentDrafts,
    updateInvestmentDraft,
    markInvestmentForDeletion,
    confirmationProps,
    marked: investmentDrafts.filter((i) => i.isDeleted).length,
  };
}
