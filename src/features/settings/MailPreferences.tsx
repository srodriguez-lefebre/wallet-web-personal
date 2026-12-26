import { ScanLine } from "lucide-react";
import { useState } from "react";

import type { RunSettingAction } from "./actions";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useWallet } from "@/providers/wallet-provider";

export function MailPreferences({ runSettingAction }: { runSettingAction: RunSettingAction }) {
  const { dataset, classificationConfigured, updateWalletSettings } = useWallet();
  const [saving, setSaving] = useState(false);
  const local = !!dataset.settings.localClassificationOnly;
  const enabled = classificationConfigured && !local;
  async function change(next: boolean) {
    setSaving(true);
    try {
      await runSettingAction(() => updateWalletSettings({ localClassificationOnly: next }), {
        singleFlight: "mail-privacy",
        processing: "Saving preference…",
        success: "Classification preference saved",
        error: "Could not save preference",
      });
    } finally {
      setSaving(false);
    }
  }
  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          <ScanLine size={17} />
          Mail classification{" "}
          <Badge variant={enabled ? "info" : "muted"}>
            {local ? "Local rules only" : enabled ? "OpenAI enabled" : "OpenAI not configured"}
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="leading-6 text-muted-foreground">
          Wallet checks merchant rules and your corrections first.{" "}
          {classificationConfigured
            ? "When enabled, OpenAI can suggest a category using a cleaned merchant description and category options."
            : "OpenAI is not configured. Unmatched purchases go to Review."}
        </p>
        <label className="flex items-start gap-3 rounded-xl bg-muted/70 p-3">
          <input
            className="mt-1 size-4 shrink-0"
            type="checkbox"
            checked={local}
            disabled={saving}
            onChange={(e) => void change(e.target.checked)}
          />
          <span>
            <strong className="block">Use local rules only</strong>
            <span className="mt-1 block text-xs leading-5 text-muted-foreground">
              Skip OpenAI for new notices. You can assign unknown merchants in Review.
            </span>
          </span>
        </label>
      </CardContent>
    </Card>
  );
}
