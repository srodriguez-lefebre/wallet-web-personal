import { z } from "zod";

import { uuidSchema } from "./schemas/common.js";

export const backupBytesLimit = 32 * 1024 * 1024;
export const backupPartSize = 900_000;
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const part = z.number().int().min(0).max(63);
const total = z.number().int().positive().max(64);
const payload = z
  .string()
  .min(4)
  .max(1_400_000)
  .regex(/^[A-Za-z0-9+/]+={0,2}$/);
export const backupRequest = z.object({
  part: z.coerce.number().int().min(0).max(63),
  checksum: digest.optional(),
  scope: z.enum(["backup", "active"]).default("backup"),
});
export const backupPart = z.object({
  part,
  total,
  checksum: digest,
  bytes: z.number().int().positive().max(backupBytesLimit),
  payload,
});
export const transferIdentity = z.object({ transferId: uuidSchema, checksum: digest, total });
export const uploadPart = transferIdentity
  .extend({ part, payload })
  .refine((v) => v.part < v.total);
export const uploadReceipt = z.object({ transferId: uuidSchema, part });
export const commitRequest = transferIdentity.extend({
  key: z.string().regex(/^[A-Za-z0-9+/]{43}=$/),
});
export const restoreReceipt = z.object({
  transferId: uuidSchema,
  checksum: digest,
  restoredAt: z.iso.datetime(),
  bytes: z.number().int().positive(),
  records: z.number().int().nonnegative(),
  cardRecords: z.number().int().nonnegative(),
  accounts: z.number().int().nonnegative(),
});
export type BackupRequest = z.infer<typeof backupRequest>;
export type UploadPart = z.infer<typeof uploadPart>;
export type CommitRequest = z.infer<typeof commitRequest>;
export type RestoreReceipt = z.infer<typeof restoreReceipt>;
