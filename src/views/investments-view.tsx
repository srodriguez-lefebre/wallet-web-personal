import { Archive, Edit3, Eye, EyeOff, Landmark, Plus, Save, X } from "lucide-react";

import { useInvestments } from "@/features/investments/use-investments";
import { Holdings, PortfolioTotals } from "@/features/investments/Portfolio";
import { InvestmentFields } from "@/features/investments/InvestmentFields";
import { PageHeader } from "@/components/page/page-header";
import { ActionToast } from "@/components/ui/action-toast";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { ConfirmDialog, FormDialog } from "@/components/ui/form";
import { finishAction } from "@/lib/async-event";
export function InvestmentsView() {
  const {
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
    marked,
  } = useInvestments();
  return (
    <div>
      <ActionToast toast={toast} />
      <PageHeader
        eyebrow="Investments"
        title="Investments"
        description="Portfolio value and returns by currency."
      >
        {isEditing ? (
          <>
            <Button
              size="icon"
              variant="outline"
              aria-label={showHidden ? "Hide hidden investments" : "Show hidden investments"}
              onClick={() => setShowHidden((current) => !current)}
            >
              {showHidden ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
            </Button>
            <Button variant="outline" disabled={isSaving} onClick={cancelEditingInvestments}>
              <X className="h-4 w-4" />
              Cancel
            </Button>
            <Button
              disabled={isSaving}
              onClick={() => {
                finishAction(saveInvestmentEdits());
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
              aria-label="Edit investments"
              disabled={dataset.investments.length === 0}
              onClick={startEditingInvestments}
            >
              <Edit3 className="h-5 w-5" />
            </Button>
            <Button
              size="icon"
              variant="outline"
              aria-label={showHidden ? "Hide hidden investments" : "Show hidden investments"}
              onClick={() => setShowHidden((current) => !current)}
            >
              {showHidden ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
            </Button>
            <Button
              onClick={() => {
                setEditError("");
                setIsCreateOpen(true);
              }}
              aria-label="New investment"
            >
              <Plus size={16} />
              New
            </Button>
            <FormDialog
              title="New investment"
              description="Leave the current value blank to start at your acquisition cost."
              open={isCreateOpen}
              onOpenChange={setIsCreateOpen}
              saveLabel="Create investment"
              error={editError}
              onSubmit={handleCreateInvestment}
              busy={isSaving}
              fieldsClassName="min-w-0"
            >
              <InvestmentFields
                draft={creation}
                change={(patch) => setCreation((d) => ({ ...d, ...patch }))}
              />
            </FormDialog>
          </>
        )}
      </PageHeader>
      {confirmationProps.open && <ConfirmDialog {...confirmationProps} />}
      {!isEditing && portfolio.length > 0 && (
        <PortfolioTotals portfolio={portfolio} showHidden={showHidden} />
      )}
      {isEditing && marked > 0 && (
        <p className="mb-3 rounded-xl border bg-muted p-3 text-sm">
          {marked} marked for archive. Save to apply or cancel to keep the investments.
        </p>
      )}
      {editError && !isCreateOpen && (
        <p
          role="alert"
          className="mb-3 rounded-xl border bg-destructive/10 p-4 text-sm text-destructive"
        >
          {editError}
        </p>
      )}
      {shouldShowInvestmentsPanel ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Landmark size={17} />
              Investments
            </CardTitle>
          </CardHeader>
          <CardContent>
            {isEditing ? (
              <div className="grid min-w-0 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {visibleInvestmentDrafts.map((draft) => (
                  <fieldset
                    key={draft.id}
                    disabled={isSaving}
                    className="grid min-w-0 gap-3 rounded-xl border p-3"
                  >
                    <InvestmentFields
                      editing
                      draft={draft}
                      change={(patch) => updateInvestmentDraft(draft.id, patch)}
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      className="justify-self-end"
                      aria-label="Archive investment"
                      onClick={() => void markInvestmentForDeletion(draft.id)}
                    >
                      <Archive size={15} />
                      Archive
                    </Button>
                  </fieldset>
                ))}
              </div>
            ) : (
              <Holdings visibleInvestments={visibleInvestments} />
            )}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>
              {dataset.investments.length ? "No visible investments" : "No investments yet"}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {dataset.investments.length ? (
              <>
                <p className="text-sm text-muted-foreground">
                  {isEditing
                    ? "Show hidden investments or cancel your edits to see the portfolio."
                    : "Show hidden investments to see your portfolio."}
                </p>
                {!showHidden && (
                  <Button variant="outline" onClick={() => setShowHidden(true)}>
                    Show hidden
                  </Button>
                )}
              </>
            ) : (
              <>
                <p className="text-sm text-muted-foreground">
                  Add an investment to track how much you invested and its current value.
                </p>
                <Button
                  onClick={() => {
                    setEditError("");
                    setIsCreateOpen(true);
                  }}
                >
                  <Plus className="h-4 w-4" />
                  Add your first investment
                </Button>
              </>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
