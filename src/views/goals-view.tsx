import { Archive, Edit3, Eye, EyeOff, Plus, Save, X } from "lucide-react";

import { useGoalEditor } from "@/features/goals/use-goal-editor";
import { GoalFields } from "@/features/goals/GoalFields";
import { GoalCard } from "@/features/goals/GoalCard";
import { GoalReserves } from "@/features/goals/GoalReserves";
import { PageHeader } from "@/components/page/page-header";
import { ReadState } from "@/components/page/read-state";
import { ActionToast } from "@/components/ui/action-toast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog, FormDialog } from "@/components/ui/form";
import { finishAction } from "@/lib/async-event";
export function GoalsView() {
  const model = useGoalEditor();
  const {
    visibleGoals,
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
    marked,
    goalReads,
    navigate,
  } = model;
  if (goalReads.metrics.data === undefined)
    return <ReadState label="goals" error={goalReads.isError} />;
  return (
    <div>
      <ActionToast toast={toast} />
      {confirmationProps.open && <ConfirmDialog {...confirmationProps} />}
      {editError && !isCreateOpen && (
        <p role="alert" className="mb-4 text-sm text-destructive">
          {editError}
        </p>
      )}
      <PageHeader
        eyebrow="Goals"
        title="Goals"
        description="Track spending and set money aside for your goals."
      >
        <Button
          size="icon"
          variant="outline"
          aria-label={showHidden ? "Hide hidden goals" : "Show hidden goals"}
          onClick={() => setShowHidden((current) => !current)}
        >
          {showHidden ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
        </Button>
        {isEditing ? (
          <>
            <Button variant="outline" disabled={isWorking} onClick={cancelEditingGoals}>
              <X className="h-4 w-4" />
              Cancel
            </Button>
            <Button
              disabled={isWorking}
              onClick={() => {
                finishAction(saveGoalEdits());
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
              aria-label="Edit goals"
              disabled={dataset.goals.length === 0}
              onClick={startEditingGoals}
            >
              <Edit3 className="h-5 w-5" />
            </Button>

            <Button
              onClick={() => {
                setEditError("");
                setIsCreateOpen(true);
              }}
              aria-label="New goal"
            >
              <Plus size={16} />
              New
            </Button>
            <FormDialog
              title="New goal"
              description="Set a target and an optional deadline. Reserve money after creating the goal."
              open={isCreateOpen}
              onOpenChange={setIsCreateOpen}
              saveLabel="Create goal"
              busy={isWorking}
              error={editError}
              fieldsClassName="min-w-0"
              canSubmit={!!creation.name.trim() && Number(creation.targetAmount) > 0}
              onSubmit={handleCreateGoal}
            >
              <GoalFields
                draft={creation}
                change={(patch) => setCreation((previous) => ({ ...previous, ...patch }))}
              />
            </FormDialog>
          </>
        )}
      </PageHeader>
      {isEditing && marked > 0 && (
        <p className="mb-3 rounded-xl border bg-muted p-3 text-sm">
          {marked} marked for archive. Save to apply or cancel to keep your goals.
        </p>
      )}
      {isEditing ? (
        <div className="grid min-w-0 items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visibleGoalDrafts.map((draft) => (
            <Card key={draft.id} className="min-w-0 p-4 sm:p-5">
              <fieldset disabled={isWorking} className="grid min-w-0 gap-4">
                <GoalFields
                  editing
                  draft={draft}
                  change={(patch) => updateGoalDraft(draft.id, patch)}
                />
                <Button
                  variant="outline"
                  size="sm"
                  className="justify-self-end"
                  aria-label="Archive goal"
                  onClick={() => void markGoalForDeletion(draft.id)}
                >
                  <Archive size={15} />
                  Archive
                </Button>
              </fieldset>
            </Card>
          ))}
        </div>
      ) : (
        <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,0.5fr)]">
          <div className="grid min-w-0 items-start gap-4 md:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
            {!visibleGoals.length && (
              <p className="text-sm text-muted-foreground">No visible goals yet.</p>
            )}
            {visibleGoals.map((item) => (
              <GoalCard
                key={item.goal.id}
                item={item}
                open={() => void navigate("/goals/" + item.goal.id)}
              />
            ))}
          </div>
          <GoalReserves model={model} />
        </div>
      )}
    </div>
  );
}
