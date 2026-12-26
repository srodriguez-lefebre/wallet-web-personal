import { Archive, Edit3, Eye, EyeOff, Plus, Save, X } from "lucide-react";

import { finishAction } from "@/lib/async-event";
import { PageHeader } from "@/components/page/page-header";
import { ReadState } from "@/components/page/read-state";
import { ActionToast } from "@/components/ui/action-toast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog, FormDialog } from "@/components/ui/form";
import { AccountCard } from "@/features/accounts/AccountCard";
import { AccountFields } from "@/features/accounts/AccountFields";
import { useAccountEditor } from "@/features/accounts/use-account-editor";
export function AccountsView() {
  const {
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
    pendingArchives,
  } = useAccountEditor();

  if (accountReads.metrics.data === undefined)
    return <ReadState label="accounts" error={accountReads.isError} />;
  return (
    <div>
      <ActionToast toast={toast} />
      <PageHeader
        eyebrow="Accounts"
        title="Accounts"
        description="Available excludes reservations. Projected includes future records."
      >
        {isEditing ? (
          <>
            <Button
              size="icon"
              variant="outline"
              aria-label={showHidden ? "Hide hidden accounts" : "Show hidden accounts"}
              onClick={() => setShowHidden((current) => !current)}
            >
              {showHidden ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
            </Button>
            <Button disabled={isWorking} variant="outline" onClick={cancelEditingAccounts}>
              <X className="h-4 w-4" />
              Cancel
            </Button>
            <Button
              disabled={isWorking}
              onClick={() => {
                finishAction(saveAccountEdits());
              }}
            >
              <Save className="h-4 w-4" />
              Save
            </Button>
          </>
        ) : (
          <>
            <Button
              size="icon"
              variant="outline"
              aria-label={showHidden ? "Hide hidden accounts" : "Show hidden accounts"}
              onClick={() => setShowHidden((current) => !current)}
            >
              {showHidden ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
            </Button>
            <Button
              size="icon"
              variant="outline"
              aria-label="Edit accounts"
              disabled={isWorking || Boolean(createdAccountId) || dataset.accounts.length === 0}
              onClick={startEditingAccounts}
            >
              <Edit3 className="h-5 w-5" />
            </Button>
            <Button
              onClick={() => setIsCreateOpen(true)}
              disabled={isWorking}
              aria-label="New account"
            >
              <Plus size={16} />
              New
            </Button>
            <FormDialog
              title="New account"
              open={isCreateOpen}
              onOpenChange={setIsCreateOpen}
              description="Set the balance before the first record in Wallet."
              onSubmit={handleCreateAccount}
              saveLabel={createdAccountId ? "Retry primary selection" : "Create account"}
              busy={isWorking}
              error={editError}
              canSubmit={!!creation.name.trim() && Number.isFinite(Number(creation.initialBalance))}
              fieldsClassName="min-w-0"
            >
              {createdAccountId ? (
                <p className="text-sm">Account created. Retry selecting it as primary.</p>
              ) : (
                <AccountFields
                  draft={creation}
                  change={(patch) => setCreation((current) => ({ ...current, ...patch }))}
                />
              )}
            </FormDialog>
          </>
        )}
      </PageHeader>
      {confirmationProps.open && <ConfirmDialog {...confirmationProps} />}
      {isEditing && pendingArchives > 0 && (
        <p className="mb-3 rounded-xl border bg-muted p-3 text-sm">
          {pendingArchives} marked for archive. Save to apply or cancel to keep the accounts.
        </p>
      )}
      {isEditing ? (
        <fieldset disabled={isWorking} className="grid min-w-0 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visibleAccountDrafts.map((draft) => (
            <Card key={draft.id} className="grid min-w-0 gap-4 border-primary/25 p-4 sm:p-5">
              <AccountFields
                draft={draft}
                change={(patch) => updateAccountDraft(draft.id, patch)}
                primary={draft.isPrimary}
                onPrimary={(isPrimary) => updateAccountDraft(draft.id, { isPrimary })}
              />
              <Button
                className="justify-self-end"
                variant="outline"
                size="sm"
                aria-label="Archive account"
                onClick={() => void markAccountForDeletion(draft.id)}
              >
                <Archive size={15} />
                Archive
              </Button>
            </Card>
          ))}
        </fieldset>
      ) : (
        <div className="grid min-w-0 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visibleBalances.map((item) => (
            <AccountCard
              key={item.account.id}
              item={item}
              primary={dataset.settings.primaryAccountId === item.account.id}
              busy={isWorking}
              onRecords={() => openAccountRecords(item.account.id)}
              onReports={() => openAccountAnalytics(item.account.id)}
              onPrimary={() => void selectPrimary(item.account.id)}
            />
          ))}
          {!visibleBalances.length && (
            <p className="text-sm text-muted-foreground">
              No visible accounts. Add an account or show hidden ones.
            </p>
          )}
        </div>
      )}
      {editError && !isCreateOpen && (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive"
        >
          {editError}
        </p>
      )}
    </div>
  );
}
