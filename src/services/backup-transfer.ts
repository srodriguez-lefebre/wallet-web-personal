import {
  backupBytesLimit,
  backupPartSize,
  type CommitRequest,
  type UploadPart,
} from "@shared/backup-contract";
import { walletBackupSchema, walletDatasetSchema } from "@shared/schemas";

import { WalletApiError, type WalletClient } from "./api-client";

import type { WalletMutations } from "./mutations";
import type { WalletBackup, WalletDataset } from "@shared/types";

function base64(data: Uint8Array) {
  let result = "";
  for (let i = 0; i < data.byteLength; i += 0x4000)
    result += String.fromCharCode(...data.subarray(i, i + 0x4000));
  return btoa(result);
}
function checksum(data: ArrayBuffer) {
  return crypto.subtle
    .digest("SHA-256", data)
    .then((value) =>
      Array.from(new Uint8Array(value), (b) => b.toString(16).padStart(2, "0")).join(""),
    );
}
function transform(bytes: ArrayBuffer, stream: CompressionStream | DecompressionStream) {
  return new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer();
}
export function downloadSnapshot<Scope extends "backup" | "active">(
  client: WalletClient,
  scope: Scope,
  signal: AbortSignal,
): Promise<{
  text: string;
  bytes: number;
  checksum: string;
  data: Scope extends "backup" ? WalletBackup : WalletDataset;
}>;
export async function downloadSnapshot(
  client: WalletClient,
  scope: "backup" | "active",
  signal: AbortSignal,
) {
  const request = client["wallet.exportPart"];
  const first = await request({ query: { part: 0, scope }, signal });
  const zip = new Uint8Array(first.total * backupPartSize);
  let length = 0;
  for (let i = 0; i < first.total; i++) {
    signal.throwIfAborted();
    const row =
      i === 0
        ? first
        : await request({ query: { part: i, checksum: first.checksum, scope }, signal });
    const chunk = Uint8Array.from(atob(row.payload), (c) => c.charCodeAt(0));
    if (
      row.part !== i ||
      row.checksum !== first.checksum ||
      row.total !== first.total ||
      row.bytes !== first.bytes ||
      chunk.length > backupPartSize
    )
      throw Error("The exported parts do not match. Please export again.");
    zip.set(chunk, length);
    length += chunk.length;
  }
  const raw = await transform(zip.buffer.slice(0, length), new DecompressionStream("gzip"));
  signal.throwIfAborted();
  if (raw.byteLength !== first.bytes || (await checksum(raw)) !== first.checksum)
    throw Error("The exported file failed verification. Please export again.");
  const text = new TextDecoder().decode(raw);
  const parsed: unknown = JSON.parse(text);
  const data =
    scope === "backup" ? walletBackupSchema.parse(parsed) : walletDatasetSchema.parse(parsed);
  return { data, text, bytes: first.bytes, checksum: first.checksum };
}

// Only the final, confirmed request carries the transient decryption key.
export async function prepareTransfer(data: WalletBackup) {
  const raw = new TextEncoder().encode(JSON.stringify(data));
  if (raw.length > backupBytesLimit) throw Error("Maximum backup size is 32 MiB.");
  const transferId = crypto.randomUUID();
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const zip = await transform(raw.buffer, new CompressionStream("gzip"));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(transferId) },
    key,
    zip,
  );
  const bytes = new Uint8Array(iv.length + ciphertext.byteLength);
  bytes.set(iv);
  bytes.set(new Uint8Array(ciphertext), iv.length);
  const total = Math.ceil(bytes.length / backupPartSize);
  const meta = { transferId, total, checksum: await checksum(raw.buffer) };
  const commit: CommitRequest = {
    ...meta,
    key: base64(new Uint8Array(await crypto.subtle.exportKey("raw", key))),
  };
  const part = (index: number): UploadPart => ({
    ...meta,
    part: index,
    payload: base64(bytes.subarray(index * backupPartSize, (index + 1) * backupPartSize)),
  });
  return { commit, part };
}

async function withReceiptRetry<T>(request: () => Promise<T>) {
  try {
    return await request();
  } catch (error) {
    if (
      error instanceof WalletApiError &&
      (error.code === "NETWORK_ERROR" || [502, 503, 504].includes(error.status ?? 0))
    )
      return request();
    throw error;
  }
}

export async function restoreSnapshot(
  mutations: WalletMutations,
  data: WalletBackup,
  signal: AbortSignal,
) {
  const { commit, part } = await prepareTransfer(data);
  for (let i = 0; i < commit.total; i++) {
    signal.throwIfAborted();
    const body = part(i);
    const receipt = await withReceiptRetry(() => mutations["wallet.uploadPart"]({ body, signal }));
    if (receipt.transferId !== commit.transferId || receipt.part !== i)
      throw Error("Missing transfer receipt.");
  }
  const result = await withReceiptRetry(() =>
    mutations["wallet.commitRestore"]({ body: commit, signal }),
  );
  if (
    result.transferId !== commit.transferId ||
    result.checksum !== commit.checksum ||
    result.records !== data.records.length ||
    result.cardRecords !== data.creditCardRecords.length ||
    result.accounts !== data.accounts.length
  )
    throw Error("The restore receipt could not be verified. Refresh before retrying.");
  return result;
}
