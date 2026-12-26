import { Component, lazy, Suspense, type PropsWithChildren } from "react";

import { Button } from "@/components/ui/button";
import { AuthProvider, useAuth } from "@/providers/auth-provider";
import { ThemeProvider } from "@/providers/theme-provider";
import { UnlockView } from "@/views/unlock-view";

const WalletApp = lazy(() => import("./WalletApp"));

class WalletBoundary extends Component<
  PropsWithChildren<{ lock: () => void }>,
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="grid min-h-screen place-items-center p-6">
        <div className="max-w-md space-y-4 rounded-2xl border bg-card p-6">
          <h1 className="text-lg font-semibold">Could not display Wallet</h1>
          <p className="text-sm text-muted-foreground" role="alert">
            Reload to get the current version. Check your last change before saving it again.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => window.location.reload()}>Reload</Button>
            <Button variant="outline" onClick={this.props.lock}>
              Lock
            </Button>
          </div>
        </div>
      </main>
    );
  }
}
function ProtectedApp() {
  const { isUnlocked, lock } = useAuth();
  if (!isUnlocked) return <UnlockView />;
  return (
    <WalletBoundary lock={lock}>
      <Suspense
        fallback={
          <main className="grid min-h-screen place-items-center">
            <p role="status">Loading wallet...</p>
          </main>
        }
      >
        <WalletApp />
      </Suspense>
    </WalletBoundary>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <ProtectedApp />
      </AuthProvider>
    </ThemeProvider>
  );
}
