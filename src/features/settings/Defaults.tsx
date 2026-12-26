import { currencySchema } from "@shared/schemas";
import { useState } from "react";
import { WalletCards, Save } from "lucide-react";

import type { CurrencyCode } from "@shared/types";
import type { RunSettingAction } from "./actions";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useWallet } from "@/providers/wallet-provider";
import { NativeSelect } from "@/components/ui/form";
import { paymentDefaults } from "@/lib/preferences";
export function Defaults({ runSettingAction }: { runSettingAction: RunSettingAction }) {
  const { dataset, updateWalletSettings } = useWallet();
  const [defaultsDraft, setDefaultsDraft] = useState<
    Partial<{
      defaultAccountId: string;
      defaultPaymentMethod: string;
      defaultPaymentStatus: typeof dataset.settings.defaultPaymentStatus;
      primaryCurrency: CurrencyCode;
    }>
  >({});
  const defaultAccountId =
    defaultsDraft.defaultAccountId ??
    dataset.settings.defaultAccountId ??
    dataset.settings.primaryAccountId ??
    "";
  const defaultPaymentMethod =
    defaultsDraft.defaultPaymentMethod ??
    (dataset.settings.defaultCreditCardId
      ? `card:${dataset.settings.defaultCreditCardId}`
      : dataset.settings.defaultPaymentType);
  const defaultPaymentStatus =
    defaultsDraft.defaultPaymentStatus ?? dataset.settings.defaultPaymentStatus;
  const primaryCurrency = defaultsDraft.primaryCurrency ?? dataset.settings.primaryCurrency;
  const setDefaultAccountId = (value: string) =>
    setDefaultsDraft((current) => ({ ...current, defaultAccountId: value }));
  const setDefaultPaymentMethod = (value: string) =>
    setDefaultsDraft((current) => ({ ...current, defaultPaymentMethod: value }));
  const setDefaultPaymentStatus = (value: typeof defaultPaymentStatus) =>
    setDefaultsDraft((current) => ({ ...current, defaultPaymentStatus: value }));
  const setPrimaryCurrency = (value: CurrencyCode) =>
    setDefaultsDraft((current) => ({ ...current, primaryCurrency: value }));

  async function saveRecordDefaults() {
    const saved = await runSettingAction(
      () =>
        updateWalletSettings({
          primaryCurrency,
          defaultAccountId: defaultAccountId || null,
          ...paymentDefaults(defaultPaymentMethod),
          defaultPaymentStatus,
        }),
      {
        singleFlight: "defaults",
        processing: "Saving defaults...",
        success: "Defaults saved",
        error: "Could not save defaults",
      },
    );
    if (saved) setDefaultsDraft({});
  }

  return (
    <Card className="xl:col-span-2">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <WalletCards className="h-4 w-4" />
          Defaults
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
        <label className="min-w-0 space-y-2">
          <span className="text-sm font-medium">Account</span>
          <NativeSelect
            value={defaultAccountId}
            onChange={(event) => setDefaultAccountId(event.target.value)}
          >
            {dataset.accounts
              .filter((item) => item.isActive)
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
          </NativeSelect>
        </label>
        <label className="min-w-0 space-y-2">
          <span className="text-sm font-medium">Payment method</span>
          <NativeSelect
            value={defaultPaymentMethod}
            onChange={(event) => setDefaultPaymentMethod(event.target.value)}
          >
            <option value="cash">Cash</option>
            <option value="debit">Debit</option>
            {dataset.creditCards
              .filter((item) => item.isActive)
              .map((item) => (
                <option key={item.id} value={`card:${item.id}`}>
                  Credit •••• {item.lastFour} — {item.name}
                </option>
              ))}
            <option value="transfer">Transfer</option>
            <option value="other">Other</option>
          </NativeSelect>
        </label>
        <label className="min-w-0 space-y-2">
          <span className="text-sm font-medium">Status</span>
          <NativeSelect
            value={defaultPaymentStatus}
            onChange={(event) =>
              setDefaultPaymentStatus(event.target.value as typeof defaultPaymentStatus)
            }
          >
            <option value="needs_review">Needs review</option>
            <option value="cleared">Cleared</option>
            <option value="pending">Pending</option>
            <option value="cancelled">Cancelled</option>
          </NativeSelect>
        </label>
        <label className="min-w-0 space-y-2">
          <span className="text-sm font-medium">Primary currency</span>
          <NativeSelect
            value={primaryCurrency}
            onChange={(event) => setPrimaryCurrency(event.target.value as CurrencyCode)}
          >
            {currencySchema.options.map((currency) => (
              <option key={currency}>{currency}</option>
            ))}
          </NativeSelect>
        </label>
        <Button className="self-end" onClick={() => void saveRecordDefaults()}>
          <Save className="h-4 w-4" />
          Save
        </Button>
      </CardContent>
    </Card>
  );
}
