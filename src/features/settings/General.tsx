import { useState, useEffect } from "react";
import { Settings2 } from "lucide-react";

import type { RunSettingAction } from "./actions";

import { useWallet } from "@/providers/wallet-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { finishAction } from "@/lib/async-event";
import { NativeSelect } from "@/components/ui/form";
import { useAuth } from "@/providers/auth-provider";
export function General({ runSettingAction }: { runSettingAction: RunSettingAction }) {
  const { dataset, updateWalletSettings } = useWallet();
  const { lock, expiresAt, token, client } = useAuth();
  const [sessionControl, setSessionControl] = useState<"disabled" | "ready" | "busy">("disabled");
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    void client["auth.session"]()
      .then((result) => {
        if (!cancelled) setSessionControl(result.revocable ? "ready" : "disabled");
      })
      .catch(() => {
        if (!cancelled) setSessionControl("disabled");
      });
    return () => {
      cancelled = true;
    };
  }, [client, token]);
  async function closeAllSessions() {
    if (!token || sessionControl !== "ready") return;
    setSessionControl("busy");
    const ok = await runSettingAction(() => client["auth.lockAll"](), {
      processing: "Locking all sessions...",
      success: "All sessions locked",
      error: "Could not lock all sessions",
    });
    if (ok) lock();
    else setSessionControl("ready");
  }
  return (
    <Card className="xl:col-span-2">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Settings2 className="h-4 w-4" />
          General
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3">
          <div className="min-w-0 flex-1 basis-36">
            <p className="font-medium">Theme</p>
            <p className="text-sm text-muted-foreground">
              Follow your saved preference on every device
            </p>
          </div>
          <NativeSelect
            aria-label="Theme"
            value={dataset.settings.theme}
            className="w-auto"
            onChange={(event) =>
              void runSettingAction(
                () =>
                  updateWalletSettings({
                    theme: event.target.value as typeof dataset.settings.theme,
                  }),
                {
                  processing: "Saving theme...",
                  success: "Theme saved",
                  error: "Could not save theme",
                },
              )
            }
          >
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </NativeSelect>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3">
          <div className="min-w-0 flex-1 basis-36">
            <p className="font-medium">Session</p>
            <p className="text-sm text-muted-foreground">
              Locking clears the session and private cache in this browser.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {sessionControl !== "disabled" ? (
              <Button
                variant="outline"
                disabled={sessionControl === "busy"}
                onClick={() => finishAction(closeAllSessions())}
              >
                Lock all sessions
              </Button>
            ) : null}
            <Button variant="outline" onClick={lock}>
              Lock
            </Button>
          </div>
        </div>
        {expiresAt && (
          <p className="text-sm text-muted-foreground">
            Session expires {new Date(expiresAt).toLocaleString("es-UY")}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
