import { Banknote, ArrowRight, Archive, WalletCards, Upload, Target } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

import type { ActionToastOptions } from "@/lib/action-toast-runner";

import { useWallet } from "@/providers/wallet-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { RecordTemplateManager } from "@/components/wallet/record-template-manager";
import { ActionToast } from "@/components/ui/action-toast";
import { PageHeader } from "@/components/page/page-header";
import { useActionToast } from "@/lib/use-action-toast";
import { Defaults } from "@/features/settings/Defaults";
import { General } from "@/features/settings/General";
import { TagsPanel } from "@/features/settings/TagsPanel";
import { BudgetPanel } from "@/features/settings/BudgetPanel";
import { MailPreferences } from "@/features/settings/MailPreferences";
import { ArchiveDialog } from "@/features/settings/ArchiveDialog";

export function SettingsView() {
  const { dataset } = useWallet();
  const navigate = useNavigate();
  const [archive, setArchive] = useState(false);
  const { toast, runAction } = useActionToast();
  const busy = toast?.status === "processing";
  async function runSettingAction(work: () => Promise<unknown>, options: ActionToastOptions) {
    return (await runAction(work, options)).ok;
  }
  const recentCategories = dataset.categories
    .filter((category) => category.createdAt)
    .sort(
      (a, b) =>
        (b.createdAt ?? "").localeCompare(a.createdAt ?? "") || a.name.localeCompare(b.name),
    )
    .slice(0, 3);

  return (
    <div className="min-w-0">
      <ActionToast toast={toast} />
      <PageHeader title="Settings" description="Wallet preferences and administration">
        <Button variant="outline" onClick={() => setArchive(true)}>
          <Archive size={17} />
          Archive
        </Button>
      </PageHeader>
      {archive && <ArchiveDialog close={() => setArchive(false)} runAction={runAction} />}
      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-2">
        <Defaults runSettingAction={runSettingAction} />
        <General runSettingAction={runSettingAction} />
        <MailPreferences runSettingAction={runSettingAction} />
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <WalletCards className="h-4 w-4" />
              Categories
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {dataset.categories.length} active categories
            </p>
            {recentCategories.length > 0 && (
              <p className="text-sm">
                Recently added · {recentCategories.map(({ name }) => name).join(", ")}
              </p>
            )}
            <Button variant="outline" onClick={() => void navigate("/settings/categories")}>
              Manage categories <ArrowRight className="h-4 w-4" />
            </Button>
          </CardContent>
        </Card>
        <BudgetPanel busy={busy} runSettingAction={runSettingAction} />
        <TagsPanel busy={busy} runSettingAction={runSettingAction} />
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Banknote className="h-4 w-4" />
              Administration
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            <Button
              variant="outline"
              className="justify-between"
              onClick={() => {
                void navigate("/accounts");
              }}
            >
              Accounts
              <ArrowRight className="h-4 w-4" />
            </Button>
            <Button
              variant="outline"
              className="justify-between"
              onClick={() => {
                void navigate("/goals");
              }}
            >
              Goals
              <Target className="h-4 w-4" />
            </Button>
            <Button
              variant="outline"
              className="justify-between"
              onClick={() => {
                void navigate("/investments");
              }}
            >
              Investments
              <ArrowRight className="h-4 w-4" />
            </Button>
            <Button
              variant="outline"
              className="justify-between"
              onClick={() => {
                void navigate("/data");
              }}
            >
              Data
              <Upload className="h-4 w-4" />
            </Button>
          </CardContent>
        </Card>
      </div>
      <RecordTemplateManager />
    </div>
  );
}
