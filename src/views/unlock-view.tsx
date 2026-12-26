import { FormEvent, useState } from "react";
import { LockKeyhole, WalletCards } from "lucide-react";

import { Input } from "@/components/ui/form/controls";
import { finishAction } from "@/lib/async-event";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { useAuth } from "@/providers/auth-provider";

export function UnlockView() {
  const { unlock } = useAuth();
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    const ok = await unlock(token);
    setBusy(false);

    if (!ok) {
      setError("Enter a valid token to unlock the wallet.");
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-background px-4 text-foreground">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="mb-4 grid h-12 w-12 place-items-center rounded-lg bg-primary text-primary-foreground">
            <WalletCards className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">Unlock wallet</h1>
          <p className="text-sm leading-6 text-muted-foreground">
            This app uses a personal token. There are no public users or signups.
          </p>
        </CardHeader>
        <CardContent>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              finishAction(handleSubmit(event));
            }}
          >
            <label className="block space-y-2">
              <span className="text-sm font-medium">Token</span>
              <Input
                value={token}
                onChange={(event) => {
                  setToken(event.target.value);
                  setError(null);
                }}
                disabled={busy}
                autoComplete="current-password"
                type="password"
                className="h-11 w-full rounded-md border bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring"
                placeholder="Enter your token"
              />
            </label>
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
            <Button className="w-full" type="submit" disabled={busy}>
              <LockKeyhole className="h-4 w-4" />
              {busy ? "Unlocking…" : "Enter"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
