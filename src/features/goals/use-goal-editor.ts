import { formatMoney } from "@shared/money";
import { type FormEvent, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import type { ActionToastOptions } from "@/lib/action-toast-runner";
import type { Goal } from "@shared/types";
import type { GoalPatch } from "@shared/schemas";

import { useAccounts, useGoals } from "@/hooks/wallet-entities";
import { useWallet } from "@/providers/wallet-provider";
import { useDraftFields } from "@/hooks/use-draft-fields";
import { useConfirmDialog } from "@/hooks/use-confirm-dialog";
import { commitDraftRows, draftBaseline } from "@/lib/draft-list";
import { buildGoalUpdatePayload, type GoalUpdateDraft } from "@/lib/goal-update";
import { useActionToast } from "@/lib/use-action-toast";
export type GoalDraft = GoalUpdateDraft & {
  id: string;
  isDeleted: boolean;
  includeHistory?: boolean;
};
type HistorySelection = Map<string, NonNullable<GoalPatch["confirmedHistory"]>>;
function buildGoalDrafts(goals: Goal[]): GoalDraft[] {
  return goals.map((goal) => ({
    id: goal.id,
    name: goal.name,
    targetAmount: String(goal.targetAmount),
    currency: goal.currency,
    color: goal.color,
    isVisible: goal.isVisible,
    deadline: goal.deadline?.slice(0, 10) ?? "",
    status: goal.status,
    accountId: goal.accountId ?? "",
    note: goal.note ?? "",
    autoCaptureEnabled: goal.autoCaptureEnabled ?? false,
    autoCaptureStart: goal.autoCaptureStart ?? "",
    autoCaptureEnd: goal.autoCaptureEnd ?? "",
    autoReservationAccountId: goal.autoReservationAccountId ?? "",
    isDeleted: false,
  }));
}

export function useGoalEditor() {
  const savedDrafts = useRef(new Map<string, string>());
  const working = useRef(false);
  const [isWorking, setIsWorking] = useState(false);
  const { confirm, confirmationProps, isActive } = useConfirmDialog();
  const { toast, runAction } = useActionToast();
  const navigate = useNavigate();
  const { dataset, addGoal, updateGoal, deleteGoal, addGoalReservation, previewGoalHistory } =
    useWallet();
  const [showHidden, setShowHidden] = useState(false);
  const goalReads = useGoals();
  const accountReads = useAccounts();
  const goals = goalReads.progress;
  const visibleGoals = goals.filter((item) => showHidden || item.goal.isVisible);
  const [
    { preferredGoalId, accountId, reserveAmount },
    { preferredGoalId: setGoalId, accountId: setAccountId, reserveAmount: setReserveAmount },
  ] = useDraftFields(() => ({
    preferredGoalId: "",
    accountId:
      dataset.accounts.find(
        (a) => a.id === dataset.settings.primaryAccountId && a.isActive && a.isVisible,
      )?.id ??
      dataset.accounts.find((a) => a.isActive && a.isVisible)?.id ??
      "",
    reserveAmount: "",
  }));
  const reservationGoals = dataset.goals.filter(
    (goal) => goal.isVisible && goal.status === "active",
  );
  const goalId = preferredGoalId
    ? (reservationGoals.find((goal) => goal.id === preferredGoalId)?.id ?? "")
    : (reservationGoals[0]?.id ?? "");

  const newGoal = (): GoalDraft => ({
    id: "",
    name: "",
    targetAmount: "",
    currency: dataset.settings.primaryCurrency,
    color: "#2563EB",
    isVisible: true,
    deadline: "",
    status: "active",
    accountId: "",
    note: "",
    autoCaptureEnabled: false,
    autoCaptureStart: "",
    autoCaptureEnd: "",
    autoReservationAccountId: "",
    isDeleted: false,
  });
  const [creation, setCreation] = useState(newGoal);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editError, setEditError] = useState("");
  const [goalDrafts, setGoalDrafts] = useState<GoalDraft[]>(() => buildGoalDrafts(dataset.goals));
  const visibleGoalDrafts = goalDrafts.filter(
    (draft) => !draft.isDeleted && (showHidden || draft.isVisible),
  );

  function startEditingGoals() {
    savedDrafts.current = draftBaseline(buildGoalDrafts(dataset.goals));
    setGoalDrafts(buildGoalDrafts(dataset.goals));
    setShowHidden(false);
    setEditError("");
    setIsEditing(true);
  }

  function cancelEditingGoals() {
    setGoalDrafts(buildGoalDrafts(dataset.goals));
    setShowHidden(false);
    setEditError("");
    setIsEditing(false);
  }

  function updateGoalDraft(goalIdToUpdate: string, patch: Partial<GoalDraft>) {
    setGoalDrafts((current) =>
      current.map((draft) =>
        draft.id === goalIdToUpdate
          ? {
              ...draft,
              ...patch,
            }
          : draft,
      ),
    );
  }

  async function markGoalForDeletion(goalIdToDelete: string) {
    const item = goals.find((g) => g.goal.id === goalIdToDelete);
    if (!item) return;
    const amount = item.hasMissingExchangeRate
      ? "all remaining funds"
      : formatMoney(item.reserved, item.goal.currency);
    const budgets = dataset.budgets.filter((b) => b.goalId === goalIdToDelete).map((b) => b.name);
    if (
      !(await confirm({
        title: "Archive goal?",
        description:
          item.goal.name +
          " · Saving will release " +
          amount +
          " to the original accounts and keep past records." +
          (budgets.length
            ? " Linked budgets will be archived too (" + budgets.join(", ") + ")."
            : "") +
          " Restore items in Settings → Archive. Reservations stay released.",
        confirmLabel: "Mark for archive",
      }))
    )
      return;

    setGoalDrafts((current) =>
      current.map((draft) =>
        draft.id === goalIdToDelete
          ? {
              ...draft,
              isDeleted: true,
            }
          : draft,
      ),
    );
  }

  async function performGoalAction<T>(work: () => Promise<T>, options: ActionToastOptions) {
    if (working.current) return;
    working.current = true;
    setIsWorking(true);
    setEditError("");
    try {
      const result = await runAction(work, options);
      if (!result.ok) setEditError(result.error.message);
      return result;
    } finally {
      working.current = false;
      setIsWorking(false);
    }
  }
  async function saveGoalEdits() {
    const closing = goalDrafts
      .filter(
        (d) =>
          !d.isDeleted &&
          d.status === "completed" &&
          dataset.goals.find((g) => g.id === d.id)?.status !== "completed",
      )
      .map((d) => d.name);
    if (
      closing.length &&
      !(await confirm({
        title: "Complete goals?",
        description:
          closing.join(", ") +
          ". Remaining reservations will be released to their original accounts and automatic capture will stop.",
        confirmLabel: "Complete and release",
        destructive: false,
      }))
    )
      return;
    if (working.current || !isActive()) return;
    const confirmed: HistorySelection = new Map();
    working.current = true;
    setIsWorking(true);
    setEditError("");
    try {
      for (const draft of goalDrafts) {
        if (
          draft.isDeleted ||
          !draft.includeHistory ||
          !draft.autoCaptureEnabled ||
          draft.status !== "active" ||
          savedDrafts.current.get(draft.id) === JSON.stringify(draft)
        )
          continue;
        if (
          !draft.autoCaptureStart ||
          !draft.autoCaptureEnd ||
          draft.autoCaptureStart > draft.autoCaptureEnd
        )
          throw new Error("Choose a valid expense date range.");
        const preview = await previewGoalHistory(
          draft.id,
          draft.autoCaptureStart,
          draft.autoCaptureEnd,
        );
        if (!preview.count) continue;
        if (
          !(await confirm({
            title: "Link existing expenses?",
            description:
              preview.count +
              " matching expense" +
              (preview.count === 1 ? "" : "s") +
              " will be linked to " +
              draft.name +
              " when you save. Existing links and reserved funds stay unchanged.",
            confirmLabel: "Link and save",
            destructive: false,
          }))
        )
          return;
        confirmed.set(draft.id, preview);
      }
    } catch (error) {
      setEditError(error instanceof Error ? error.message : "Could not preview matching expenses.");
      return;
    } finally {
      working.current = false;
      setIsWorking(false);
    }
    if (!isActive()) return;
    await performGoalAction(() => saveGoalDrafts(confirmed), {
      processing: "Saving goals...",
      success: "Goals saved",
      error: "Could not save goals",
    });
  }
  async function saveGoalDrafts(confirmed: HistorySelection) {
    const activeDrafts = goalDrafts.filter((draft) => !draft.isDeleted);
    const invalidDraft = activeDrafts.find(
      (draft) =>
        !draft.name.trim() ||
        !Number.isFinite(Number(draft.targetAmount)) ||
        Number(draft.targetAmount) <= 0 ||
        (draft.autoCaptureEnabled &&
          (!draft.autoCaptureStart ||
            !draft.autoCaptureEnd ||
            draft.autoCaptureStart > draft.autoCaptureEnd)),
    );

    if (invalidDraft) {
      throw new Error("Make sure every goal has a name and an amount greater than zero.");
    }

    await commitDraftRows(goalDrafts, savedDrafts.current, async (draft) => {
      if (!isActive()) throw new DOMException("Goal view closed", "AbortError");
      if (draft.isDeleted) return deleteGoal(draft.id);
      const currentGoal = dataset.goals.find((goal) => goal.id === draft.id);
      if (!currentGoal) throw new Error("Goal no longer available. Reload before continuing.");

      const payload = buildGoalUpdatePayload(draft, currentGoal.icon);
      const history = confirmed.get(draft.id);
      return updateGoal(draft.id, history ? { ...payload, confirmedHistory: history } : payload);
    });

    const selectedDraft = goalDrafts.find((draft) => draft.id === goalId);
    if (!selectedDraft || selectedDraft.isDeleted || !selectedDraft.isVisible) {
      setGoalId(activeDrafts.find((draft) => draft.isVisible)?.id ?? "");
    }

    setShowHidden(false);
    setEditError("");
    setIsEditing(false);
  }

  async function handleCreateGoal() {
    const { name, targetAmount, currency, color, deadline, accountId } = creation;
    const numericTarget = Number(targetAmount);
    if (!name.trim() || numericTarget <= 0) return;

    const result = await performGoalAction(
      () =>
        addGoal({
          name: name.trim(),
          targetAmount: numericTarget,
          currency,
          color,
          icon: "flag",
          isVisible: true,
          deadline: deadline || undefined,
          status: "active",
          accountId: accountId || undefined,
          autoCaptureEnabled: false,
          autoCaptureStart: undefined,
          autoCaptureEnd: undefined,
          autoReservationAccountId: accountId || undefined,
          note: undefined,
        }),
      { processing: "Creating goal...", success: "Goal created", error: "Could not create goal" },
    );
    if (!result?.ok || !isActive()) return;
    const id = result.value;

    setCreation(newGoal());
    setIsCreateOpen(false);
    void navigate(`/goals/${id}`);
  }

  async function handleReserve(event: FormEvent) {
    event.preventDefault();
    const account = dataset.accounts.find((item) => item.id === accountId);
    const numericAmount = Number(reserveAmount);
    if (!account || !goalId || !Number.isFinite(numericAmount) || numericAmount <= 0) return;
    const balance = accountReads.balances.find((item) => item.account.id === accountId);
    if (!balance || !account.isActive || !account.isVisible) return;
    if (
      numericAmount > balance.freeBalance &&
      !(await confirm({
        title: "Reserve more than the available balance?",
        description: `The available balance is ${formatMoney(balance.freeBalance, account.currency)}. Continue with this reservation?`,
        confirmLabel: "Reserve funds",
        destructive: false,
      }))
    )
      return;

    const result = await performGoalAction(
      () =>
        addGoalReservation({
          goalId,
          accountId,
          amount: numericAmount,
          currency: account.currency,
          createdAt: new Date().toISOString(),
          note: "Manual reservation",
        }),
      {
        processing: "Reserving funds...",
        success: "Funds reserved",
        error: "Could not reserve funds",
      },
    );
    if (result?.ok) setReserveAmount("");
  }

  return {
    visibleGoals,
    reservationGoals,
    goalId,
    setGoalId,
    accountId,
    setAccountId,
    reserveAmount,
    setReserveAmount,
    handleReserve,
    accountReads,
    toast,
    isEditing,
    showHidden,
    setShowHidden,
    isWorking,
    cancelEditingGoals,
    saveGoalEdits,
    startEditingGoals,
    dataset,
    editError,
    setEditError,
    isCreateOpen,
    setIsCreateOpen,
    creation,
    setCreation,
    handleCreateGoal,
    visibleGoalDrafts,
    updateGoalDraft,
    markGoalForDeletion,
    confirmationProps,
    marked: goalDrafts.filter((g) => g.isDeleted).length,
    goalReads,
    navigate,
  };
}
