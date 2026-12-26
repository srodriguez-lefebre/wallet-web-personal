import { createHash, createDecipheriv } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";

import { and, eq, gt, sql } from "drizzle-orm";

import {
  backupBytesLimit,
  backupPartSize,
  restoreReceipt,
  type BackupRequest,
  type UploadPart,
  type CommitRequest,
  type RestoreReceipt,
} from "../../shared/backup-contract.js";
import { walletBackupSchema, walletDatasetSchema } from "../../shared/schemas.js";
import { validationError, conflictError } from "../api/errors.js";
import { getWalletDataset } from "./dataset.js";
import { walletTransferParts } from "./schema.js";
import { replaceWalletData } from "./wallet-restore.js";

import type { Db } from "./input-types.js";

const digest = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const transferOwner = (session: string) => digest("wallet:restore:" + session);
const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// Exports are read-only. Recompute a repeatable snapshot for subsequent parts
// and stop if a concurrent change would mix revisions in the downloaded file.
export async function getBackupPart(db: Db, query: BackupRequest) {
  if (query.part > 0 && !query.checksum)
    throw validationError("Start with the first part to identify this snapshot.");
  const archived = query.scope === "backup";
  const data = await getWalletDataset(db, { includeArchived: archived, consistent: true });
  const snapshot = (archived ? walletBackupSchema : walletDatasetSchema).parse(data);
  for (const rows of Object.values(snapshot)) {
    if (Array.isArray(rows)) rows.sort(byId);
  }
  for (const record of snapshot.records) {
    record.tagIds.sort();
    record.goalIds.sort();
    record.goalAssociations.sort((a, b) => a.goalId.localeCompare(b.goalId));
  }
  for (const goal of snapshot.goals) goal.tagIds.sort();
  snapshot.records.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  const raw = Buffer.from(JSON.stringify(snapshot));
  if (raw.length > backupBytesLimit)
    throw validationError("This wallet exceeds the 32 MiB portable backup limit.");
  const checksum = digest(raw);
  if (query.checksum && query.checksum !== checksum)
    throw conflictError("The wallet changed during export. Start a fresh export.");
  const zip = gzipSync(raw, { level: 4 });
  const total = Math.ceil(zip.length / backupPartSize);
  if (query.part >= total) throw validationError("Unknown backup part.");
  const payload = zip
    .subarray(query.part * backupPartSize, (query.part + 1) * backupPartSize)
    .toString("base64");
  return { part: query.part, total, checksum, bytes: raw.length, payload };
}

export async function stageTransferPart(db: Db, session: string, part: UploadPart) {
  const owner = transferOwner(session);
  const { transferId, checksum, total, payload } = part;
  const results = await db.batch([
    db.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${transferId}, 2))`),
    db.execute(sql`DELETE FROM wallet_transfer_parts WHERE expires_at<=now()`),
    db.execute(sql`INSERT INTO wallet_transfer_parts(owner,transfer_id,checksum,part,total,payload,expires_at)
    SELECT ${owner},${transferId}::uuid,${checksum},${part.part},${total},${payload},now()+interval '30 minutes'
    WHERE NOT EXISTS(SELECT 1 FROM wallet_transfer_parts WHERE owner=${owner} AND transfer_id=${transferId} AND
       (checksum<>${checksum} OR total<>${total} OR left(payload,1)='{'))
    AND (SELECT count(DISTINCT transfer_id) FROM wallet_transfer_parts WHERE owner=${owner} AND transfer_id<>${transferId} AND left(payload,1)<>'{')<4
    ON CONFLICT(owner,transfer_id,part) DO UPDATE SET expires_at=excluded.expires_at
      WHERE wallet_transfer_parts.payload=excluded.payload
    RETURNING part`),
  ]);
  if (!results[2].rows.length)
    throw conflictError(
      "Conflicting or completed backup transfer. Wait for older transfers to expire or use a new upload.",
    );
  return { transferId, part: part.part };
}

export async function commitTransfer(
  db: Db,
  session: string,
  input: CommitRequest,
): Promise<RestoreReceipt> {
  const owner = transferOwner(session);
  const { transferId, checksum, total } = input;
  const rows = await db
    .select()
    .from(walletTransferParts)
    .where(
      and(
        eq(walletTransferParts.owner, owner),
        eq(walletTransferParts.transferId, transferId),
        eq(walletTransferParts.checksum, checksum),
        gt(walletTransferParts.expiresAt, sql`now()`),
      ),
    )
    .orderBy(walletTransferParts.part);
  if (rows.length === 1 && rows[0]!.payload.startsWith("{"))
    return restoreReceipt.parse(JSON.parse(rows[0]!.payload));
  if (rows.length !== total || rows.some((r, i) => r.total !== total || r.part !== i))
    throw conflictError("Incomplete or expired backup. Upload all parts again.");
  let raw: Buffer;
  let parsed: unknown;
  try {
    const payload = Buffer.concat(rows.map((r) => Buffer.from(r.payload, "base64")));
    const decipher = createDecipheriv(
      "aes-256-gcm",
      Buffer.from(input.key, "base64"),
      payload.subarray(0, 12),
    );
    decipher.setAAD(Buffer.from(transferId));
    decipher.setAuthTag(payload.subarray(-16));
    const zip = Buffer.concat([decipher.update(payload.subarray(12, -16)), decipher.final()]);
    raw = gunzipSync(zip, { maxOutputLength: backupBytesLimit });
    if (digest(raw) !== checksum) throw Error("checksum");
    parsed = JSON.parse(raw.toString("utf8"));
  } catch {
    throw validationError("Cannot verify this upload. Check the file and start a new transfer.");
  }
  const checked = walletBackupSchema.safeParse(parsed);
  if (!checked.success)
    throw validationError("Invalid backup. Check references and installment schedules.");
  const data = checked.data;
  const receipt = {
    transferId,
    checksum,
    restoredAt: new Date().toISOString(),
    bytes: raw.length,
    records: data.records.length,
    cardRecords: data.creditCardRecords.length,
    accounts: data.accounts.length,
  };
  await replaceWalletData(db, data, { owner, total, receipt });
  return receipt;
}
