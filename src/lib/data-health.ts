import { readStorage, writeStorage } from "./storage";

export { walletDataHealth, summarizeCsvPreview } from "@shared/data-quality";

export interface BackupReceipt {
  requestedAt: string;
  records: number;
  cardRecords: number;
  bytes?: number;
  checksum?: string;
}
export function backupFilename(date = new Date()) {
  return `wallet-backup-${date.toISOString().replaceAll(":", "-").replace(".", "-")}.json`;
}
export function rememberBackupExport(
  dataset: { records: readonly unknown[]; creditCardRecords: readonly unknown[] },
  date = new Date(),
  verified?: { bytes: number; checksum: string },
): BackupReceipt {
  const receipt = {
    requestedAt: date.toISOString(),
    ...(verified ? { bytes: verified.bytes, checksum: verified.checksum } : {}),
    records: dataset.records.length,
    cardRecords: dataset.creditCardRecords.length,
  };
  writeStorage("wallet-last-backup-export", JSON.stringify(receipt));
  return receipt;
}
export function readBackupReceipt(): BackupReceipt | null {
  try {
    const value = JSON.parse(
      readStorage("wallet-last-backup-export") ?? "null",
    ) as BackupReceipt | null;
    return value &&
      typeof value.requestedAt === "string" &&
      Number.isFinite(Date.parse(value.requestedAt)) &&
      Number.isInteger(value.records) &&
      value.records >= 0 &&
      Number.isInteger(value.cardRecords) &&
      value.cardRecords >= 0
      ? {
          requestedAt: value.requestedAt,
          ...(Number.isInteger(value.bytes) &&
          (value.bytes ?? 0) > 0 &&
          value.checksum &&
          /^[a-f0-9]{64}$/.test(value.checksum)
            ? { bytes: value.bytes, checksum: value.checksum }
            : {}),
          records: value.records,
          cardRecords: value.cardRecords,
        }
      : null;
  } catch {
    return null;
  }
}
