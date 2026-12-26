import { categoryMatchesKind, selectableCategory } from "@shared/categories";
import { type FormEvent, useMemo, useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { formatMoney } from "@shared/money";
import { recordsForDateRange } from "@shared/dates";
import { backupBytesLimit } from "@shared/backup-contract";
import { walletBackupSchema } from "@shared/schemas";

import type { WalletBackup } from "@shared/types";

import { CategoryField } from "@/components/ui/form/wallet-fields";
import { useDraftFields } from "@/hooks/use-draft-fields";
import { Input } from "@/components/ui/form/controls";
import { finishAction } from "@/lib/async-event";
import { PageHeader } from "@/components/page/page-header";
import { DataHealthPanel } from "@/components/wallet/data-health-panel";
import {
  backupFilename,
  readBackupReceipt,
  rememberBackupExport,
  summarizeCsvPreview,
} from "@/lib/data-health";
import { ActionToast } from "@/components/ui/action-toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useWallet } from "@/providers/wallet-provider";
import { useActionToast } from "@/lib/use-action-toast";
import { prepareCsvRecords, recordsCsv } from "@/lib/record-import";

function downloadText(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const sample = "date,description,amount,type,currency\n2026-06-15,Coffee,180,expense,UYU";

export function ImportsView() {
  const navigate = useNavigate();
  const {
    dataset,
    importRecords,
    getPortableSnapshot,
    restorePortableBackup,
    selectedDateRange,
    selectedPeriodMode,
    clearRecordFilters,
    setRecordFilters,
    setAllPeriod,
  } = useWallet();
  const { toast, runAction } = useActionToast();
  const [
    { csv, accountId, expenseId, incomeId },
    { csv: setCsv, accountId: setAccountId, expenseId: setExpenseId, incomeId: setIncomeId },
  ] = useDraftFields(() => ({ csv: sample, accountId: "", expenseId: "", incomeId: "" }));

  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const [receipt, setReceipt] = useState(readBackupReceipt);
  const [message, setMessage] = useState("");
  const [backup, setBackup] = useState<WalletBackup | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const activeAccountId = accountId || dataset.accounts.find((a) => a.isActive)?.id || "";
  const expenseCategoryId =
    expenseId ||
    dataset.categories.find(
      (category) => selectableCategory(category) && categoryMatchesKind(category, "expense"),
    )?.id ||
    "";
  const incomeCategoryId =
    incomeId ||
    dataset.categories.find(
      (c) =>
        selectableCategory(c) &&
        categoryMatchesKind(c, "income") &&
        c.name.toLowerCase() === "income",
    )?.id ||
    dataset.categories.find(
      (category) => selectableCategory(category) && categoryMatchesKind(category, "income"),
    )?.id ||
    "";
  const preview = useMemo(() => {
    try {
      return {
        rows: prepareCsvRecords(csv, dataset, activeAccountId, expenseCategoryId, incomeCategoryId),
        error: "",
      };
    } catch (error) {
      return {
        rows: [],
        error: error instanceof Error ? error.message : "Invalid CSV",
      };
    }
  }, [csv, dataset, activeAccountId, expenseCategoryId, incomeCategoryId]);
  const previewSummary = summarizeCsvPreview(preview.rows);
  function openRecords(review = false) {
    clearRecordFilters();
    setAllPeriod();
    if (review) setRecordFilters({ paymentStatus: "needs_review" });
    void navigate("/records");
  }

  async function action(work: () => Promise<void>, label: string) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setMessage("");
    try {
      {
        const actionResult = await runAction(
          async () => {
            try {
              await work();
            } catch (error) {
              setMessage(error instanceof Error ? error.message : "Operation failed");
              throw error;
            }
          },
          {
            processing: `${label}...`,
            success: `${label} complete`,
            error: `${label} failed`,
          },
        );
        if (!actionResult.ok) {
          return;
        }
      }
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  async function exportData(format: "json" | "csv" | "period") {
    await action(async () => {
      const snapshot = await getPortableSnapshot(format === "json" ? "backup" : "active");
      const complete = snapshot.data;
      if (format === "json") {
        const requestedAt = new Date();
        downloadText(backupFilename(requestedAt), snapshot.text, "application/json");
        setReceipt(rememberBackupExport(complete, requestedAt, snapshot));
      } else {
        const records =
          format === "period" && selectedPeriodMode !== "all"
            ? recordsForDateRange(complete.records, selectedDateRange)
            : complete.records;
        downloadText(
          format === "period"
            ? `wallet-records-${selectedDateRange.from}-${selectedDateRange.to}.csv`
            : "wallet-records.csv",
          recordsCsv(records),
          "text/csv;charset=utf-8",
        );
      }
    }, "Export");
  }

  async function handleImport(event: FormEvent) {
    event.preventDefault();
    await action(async () => {
      const complete = (await getPortableSnapshot("active")).data;
      const rows = prepareCsvRecords(
        csv,
        complete,
        activeAccountId,
        expenseCategoryId,
        incomeCategoryId,
      );
      const records = rows.flatMap((row) => (row.record ? [row.record] : []));
      if (!records.length)
        throw new Error("No valid new rows to import after checking complete history.");
      const count = await importRecords(records);
      setMessage(
        `Imported ${count} rows. ${rows.length - records.length} invalid or duplicate rows skipped. Each batch of up to 200 rows commits atomically.`,
      );
    }, "Import");
  }

  async function loadBackup(file?: File) {
    setBackup(null);
    setConfirmed(false);
    if (!file) return;
    await action(async () => {
      if (file.size > backupBytesLimit) throw Error("Maximum backup size is 32 MiB.");
      const parsed = walletBackupSchema.parse(JSON.parse(await file.text()));
      setBackup(parsed);
      setMessage(
        `Backup validated · ${(file.size / 1024).toFixed(2)} KiB. Review the contents before replacing this wallet.`,
      );
    }, "Validate backup");
  }

  return (
    <div>
      <PageHeader
        eyebrow="Data"
        title="Import / Export"
        description="Backups and exports load complete history before creating the file."
      >
        <Button disabled={busy} variant="outline" onClick={() => finishAction(exportData("json"))}>
          <Download className="h-4 w-4" />
          JSON backup
        </Button>
        <Button disabled={busy} variant="outline" onClick={() => finishAction(exportData("csv"))}>
          Records CSV
        </Button>
        <Button
          disabled={busy}
          variant="outline"
          onClick={() => finishAction(exportData("period"))}
        >
          Selected period CSV
        </Button>
      </PageHeader>
      <section className="mb-5 rounded-xl border bg-card p-4 text-sm" aria-label="Last backup">
        {receipt ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">
                {receipt.checksum ? "Verified JSON export" : "JSON export requested"}
              </span>
              <time dateTime={receipt.requestedAt} className="text-muted-foreground">
                {new Date(receipt.requestedAt).toLocaleString("es-UY")}
              </time>
            </div>
            <p className="mt-1 text-muted-foreground">
              {receipt.records} records · {receipt.cardRecords} card records
              {receipt.bytes ? ` · ${(receipt.bytes / 1024).toFixed(2)} KiB` : ""}
            </p>
            {receipt.checksum ? (
              <details className="mt-2">
                <summary className="cursor-pointer text-primary">File checksum</summary>
                <p className="mt-2 text-muted-foreground">
                  SHA-256 was verified before download. Keep a private copy of the file.
                </p>
                <code className="break-all text-xs">{receipt.checksum}</code>
              </details>
            ) : null}
          </>
        ) : (
          "No JSON export recorded in this browser."
        )}
      </section>
      <DataHealthPanel
        getSnapshot={async () =>
          walletBackupSchema.parse((await getPortableSnapshot("backup")).data)
        }
        onReview={() => openRecords(true)}
        onRecords={() => openRecords()}
        onCards={() => {
          void navigate("/cards");
        }}
      />
      {
        <p className="mb-4 text-sm text-muted-foreground">
          Complete history will be fetched before import, export, or duplicate checking.
        </p>
      }
      {message ? (
        <p role="status" className="mb-4 rounded-md border p-3 text-sm">
          {message}
        </p>
      ) : null}
      <form className="grid gap-4 xl:grid-cols-2" onSubmit={(event) => void handleImport(event)}>
        <fieldset disabled={busy} className="contents">
          <Card>
            <CardHeader>
              <CardTitle>CSV input</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <label className="block">
                CSV file
                <Input
                  disabled={busy}
                  type="file"
                  accept=".csv,text/csv"
                  className="block w-full"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void action(async () => setCsv(await file.text()), "Load CSV");
                  }}
                />
              </label>
              <label className="block">
                Default account
                <select
                  disabled={busy}
                  className="block w-full rounded border bg-background p-2"
                  value={activeAccountId}
                  onChange={(event) => setAccountId(event.target.value)}
                >
                  {dataset.accounts
                    .filter((a) => a.isActive)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.currency})
                      </option>
                    ))}
                </select>
              </label>
              <CategoryField
                label="Default expense category"
                kind="expense"
                disabled={busy}
                categories={dataset.categories}
                value={expenseCategoryId}
                onChange={setExpenseId}
              />
              <CategoryField
                label="Default income category"
                kind="income"
                disabled={busy}
                categories={dataset.categories}
                value={incomeCategoryId}
                onChange={setIncomeId}
              />
              <p className="text-sm text-muted-foreground">
                CSV currency, exchangeRateToPrimary and accountAmount are preserved. Supply missing
                conversion values when no historical rate is available. Exported account/category
                IDs override defaults.
              </p>
              <textarea
                aria-label="CSV records"
                disabled={busy}
                value={csv}
                onChange={(event) => setCsv(event.target.value)}
                className="min-h-72 w-full rounded-md border bg-background p-3 font-mono text-sm"
              />
              {preview.error ? <p role="alert">{preview.error}</p> : null}
              <Button disabled={busy || !preview.rows.some((row) => row.record)} type="submit">
                <Upload className="h-4 w-4" />
                {busy ? "Working..." : "Import valid rows"}
              </Button>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Preview</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="mb-3 text-sm">
                {previewSummary.ready} ready · {previewSummary.skipped} invalid or duplicate rows
                {" (preliminary until complete history is checked)"}
              </p>
              {previewSummary.totals.map((total) => (
                <p key={total.currency} className="mb-2 text-sm text-muted-foreground">
                  {total.currency}: income {formatMoney(total.income, total.currency)} · expenses{" "}
                  {formatMoney(total.expenses, total.currency)} · transfers{" "}
                  {formatMoney(total.transfers, total.currency)}
                </p>
              ))}
              <div className="overflow-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr>
                      <th>Row</th>
                      <th>Date</th>
                      <th>Amount</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rows.map((row) => (
                      <tr className="border-t" key={row.rowNumber}>
                        <td className="p-2">{row.rowNumber}</td>
                        <td>{row.record?.occurredAt.slice(0, 10)}</td>
                        <td>
                          {row.record?.amount} {row.record?.currency}
                        </td>
                        <td>{row.error || "Ready"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </fieldset>
      </form>
      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Restore JSON backup</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p>
            Restoring replaces wallet data with this backup in one transaction. Export a current
            backup first if you want to keep your changes.
          </p>
          <label className="block">
            Backup file
            <Input
              disabled={busy}
              className="block"
              type="file"
              accept=".json,application/json"
              onChange={(event) => void loadBackup(event.target.files?.[0])}
            />
          </label>
          {backup ? (
            <>
              <p>
                {backup.accounts.length} accounts · {backup.records.length} records ·{" "}
                {backup.creditCardRecords.length} card records · {backup.goals.length} goals
              </p>
              <label className="flex gap-2">
                <input
                  disabled={busy}
                  type="checkbox"
                  checked={confirmed}
                  onChange={(event) => setConfirmed(event.target.checked)}
                />
                Replace the current wallet with this backup.
              </label>
              <Button
                disabled={busy || !confirmed}
                onClick={() =>
                  void action(async () => {
                    const result = await restorePortableBackup(backup);
                    setBackup(null);
                    setConfirmed(false);
                    setMessage(
                      `Restored and verified · ${result.records} records · ${result.cardRecords} card records · ${result.accounts} accounts · ${result.checksum.slice(0, 12)}`,
                    );
                  }, "Restore backup")
                }
              >
                Restore confirmed backup
              </Button>
            </>
          ) : null}
        </CardContent>
      </Card>
      <ActionToast toast={toast} />
    </div>
  );
}
