import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { formatMoney } from "@shared/money";

import {
  buildAccountDrafts,
  accountValues,
  newAccountFields,
  type AccountDraft,
} from "./account-draft";

import { useActionToast } from "@/lib/use-action-toast";
import { useWallet } from "@/providers/wallet-provider";
import { useAccounts } from "@/hooks/wallet-entities";
import { useConfirmDialog } from "@/hooks/use-confirm-dialog";
export function useAccountEditor() {
  const navigate = useNavigate();
  const {
    dataset,
    addAccount,
    updateAccount,
    deleteAccount,
    clearRecordFilters,
    setRecordFilters,
    setPrimaryAccount,
  } = useWallet();
  const [showHidden, setShowHidden] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editError, setEditError] = useState("");
  const [isWorking, setIsWorking] = useState(false);
  const mutationPending = useRef(false);
  const createdAccount = useRef<string | null>(null);
  const [createdAccountId, setCreatedAccountId] = useState<string | null>(null);
  const editBaseline = useRef<AccountDraft[]>([]);
  const savedPrimary = useRef<string | undefined>(dataset.settings.primaryAccountId);
  const { toast, runAction } = useActionToast();
  const [accountDrafts, setAccountDrafts] = useState<AccountDraft[]>(() =>
    buildAccountDrafts(dataset.accounts, dataset.settings.primaryAccountId),
  );
  const [creation, setCreation] = useState(() =>
    newAccountFields(dataset.settings.primaryCurrency),
  );
  const { confirm, confirmationProps } = useConfirmDialog();
  const accountReads = useAccounts();
  const balances = accountReads.balances;

  const visibleBalances = balances.filter((item) => showHidden || item.account.isVisible);
  const visibleAccountDrafts = accountDrafts.filter(
    (draft) => !draft.isDeleted && (showHidden || draft.isVisible),
  );

  function openAccountRecords(accountId: string) {
    clearRecordFilters();
    setRecordFilters({ accountId, type: "all" });
    void navigate("/records");
  }

  function openAccountAnalytics(accountId: string) {
    clearRecordFilters();
    setRecordFilters({ accountId, type: "all" });
    void navigate("/analytics");
  }

  function startEditingAccounts() {
    editBaseline.current = buildAccountDrafts(dataset.accounts, dataset.settings.primaryAccountId);
    savedPrimary.current = dataset.settings.primaryAccountId;
    setAccountDrafts(buildAccountDrafts(dataset.accounts, dataset.settings.primaryAccountId));
    setShowHidden(false);
    setEditError("");
    setIsEditing(true);
  }

  function cancelEditingAccounts() {
    setAccountDrafts(buildAccountDrafts(dataset.accounts, dataset.settings.primaryAccountId));
    setShowHidden(false);
    setEditError("");
    setIsEditing(false);
  }

  function updateAccountDraft(accountIdToUpdate: string, patch: Partial<AccountDraft>) {
    setAccountDrafts((current) =>
      current.map((draft) => {
        if (patch.isPrimary && draft.id !== accountIdToUpdate) {
          return {
            ...draft,
            isPrimary: false,
          };
        }

        return draft.id === accountIdToUpdate
          ? {
              ...draft,
              ...patch,
            }
          : draft;
      }),
    );
  }

  async function markAccountForDeletion(accountIdToDelete: string) {
    const item = balances.find((b) => b.account.id === accountIdToDelete);
    if (!item) return;
    const { account } = item;
    if (
      !(await confirm({
        title: "Archive account?",
        description:
          account.name +
          " · " +
          formatMoney(item.freeBalance, account.currency) +
          " available. Saving will hide it from new records and totals. Its history stays linked. Restore it in Settings → Archive.",
        confirmLabel: "Mark for archive",
      }))
    )
      return;

    setAccountDrafts((current) =>
      current.map((draft) =>
        draft.id === accountIdToDelete
          ? {
              ...draft,
              isDeleted: true,
              isPrimary: false,
            }
          : draft,
      ),
    );
  }

  async function saveAccountEdits() {
    if (mutationPending.current) return;
    const activeDrafts = accountDrafts.filter((draft) => !draft.isDeleted);
    const invalidDraft = activeDrafts.find(
      (draft) => !draft.name.trim() || !Number.isFinite(Number(draft.initialBalance)),
    );

    if (invalidDraft) {
      setEditError("Make sure every account has a name and a valid balance.");
      return;
    }

    mutationPending.current = true;
    setIsWorking(true);
    setEditError("");
    try {
      {
        const actionResult = await runAction(
          async () => {
            const failures: string[] = [];
            for (const draft of accountDrafts) {
              const baseline = editBaseline.current.find((item) => item.id === draft.id);
              const payload = accountValues;
              if (
                baseline?.isDeleted ||
                (!draft.isDeleted &&
                  baseline &&
                  JSON.stringify(payload(draft)) === JSON.stringify(payload(baseline)))
              )
                continue;
              const currentAccount = dataset.accounts.find((account) => account.id === draft.id);
              if (!currentAccount) continue;
              try {
                if (draft.isDeleted) await deleteAccount(draft.id);
                else
                  await updateAccount(draft.id, {
                    ...payload(draft),
                    icon: currentAccount.icon,
                  });
                editBaseline.current = editBaseline.current.map((item) =>
                  item.id === draft.id ? { ...draft } : item,
                );
              } catch (error) {
                failures.push(
                  `${draft.name}: ${error instanceof Error ? error.message : "Could not save"}`,
                );
              }
            }
            if (failures.length)
              throw new Error(
                `Some changes could not be saved. Your drafts are retained. Retry saves only unfinished changes. ${failures.join(" · ")}`,
              );
            const primaryDraft =
              activeDrafts.find((draft) => draft.isPrimary && draft.isActive) ??
              activeDrafts.find((draft) => draft.isActive && draft.isVisible) ??
              activeDrafts.find((draft) => draft.isActive);
            if (primaryDraft && primaryDraft.id !== savedPrimary.current) {
              await setPrimaryAccount(primaryDraft.id);
              savedPrimary.current = primaryDraft.id;
            }
          },
          {
            singleFlight: "save-accounts",
            processing: "Saving account changes...",
            success: "Account changes saved",
            error: "Some changes could not be saved. Retry the retained drafts.",
          },
        );
        if (!actionResult.ok) {
          const error = actionResult.error;
          setEditError(error instanceof Error ? error.message : "Could not save account changes");
          return;
        }
      }
      setShowHidden(false);
      setIsEditing(false);
    } finally {
      mutationPending.current = false;
      setIsWorking(false);
    }
  }

  async function handleCreateAccount() {
    const { name, type, initialBalance } = creation;
    if (mutationPending.current || !name.trim() || !Number.isFinite(Number(initialBalance))) return;
    mutationPending.current = true;
    setIsWorking(true);
    setEditError("");
    try {
      {
        const actionResult = await runAction(
          async () => {
            const id =
              createdAccount.current ??
              (await addAccount({
                ...accountValues(creation),
                note: creation.note.trim() || undefined,
                icon: type === "credit_card" ? "credit-card" : "wallet",
              }));
            createdAccount.current = id;
            setCreatedAccountId(id);
            if (creation.isActive && !dataset.settings.primaryAccountId) {
              await setPrimaryAccount(id);
            }
          },
          {
            singleFlight: "create-account",
            processing: createdAccount.current
              ? "Setting primary account..."
              : "Creating account...",
            success: "Account created",
            error: createdAccount.current
              ? "Account exists. Retry setting it as primary."
              : "Could not complete account creation",
          },
        );
        if (!actionResult.ok) {
          const error = actionResult.error;
          setEditError(
            `${createdAccount.current ? "Account created. Retry to finish selecting it as primary. " : ""}${error instanceof Error ? error.message : "Could not create account"}`,
          );
          return;
        }
      }
      createdAccount.current = null;
      setCreatedAccountId(null);
      setCreation(newAccountFields(dataset.settings.primaryCurrency));
      setIsCreateOpen(false);
    } finally {
      mutationPending.current = false;
      setIsWorking(false);
    }
  }

  async function selectPrimary(accountId: string) {
    if (mutationPending.current) return;
    mutationPending.current = true;
    setIsWorking(true);
    setEditError("");
    try {
      {
        const actionResult = await runAction(() => setPrimaryAccount(accountId), {
          singleFlight: "primary-account",
          processing: "Selecting primary account...",
          success: "Primary account selected",
          error: "Could not select primary account",
        });
        if (!actionResult.ok) {
          const error = actionResult.error;
          setEditError(error instanceof Error ? error.message : "Could not select primary account");
          return;
        }
      }
    } finally {
      mutationPending.current = false;
      setIsWorking(false);
    }
  }

  return {
    dataset,
    visibleBalances,
    visibleAccountDrafts,
    accountReads,
    openAccountRecords,
    openAccountAnalytics,
    selectPrimary,
    showHidden,
    setShowHidden,
    isEditing,
    cancelEditingAccounts,
    startEditingAccounts,
    saveAccountEdits,
    updateAccountDraft,
    markAccountForDeletion,
    isCreateOpen,
    setIsCreateOpen,
    creation,
    setCreation,
    handleCreateAccount,
    createdAccountId,
    editError,
    isWorking,
    toast,
    confirmationProps,
    pendingArchives: accountDrafts.filter((d) => d.isDeleted).length,
  };
}
