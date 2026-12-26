import { listArchives, restoreArchive } from "../../db/archives.js";
import { bootstrapWallet, getWalletBackup, getWalletDataset } from "../../db/index.js";
import { restoreWalletBackup } from "../../db/wallet-restore.js";
import { bootstrapWalletReference, getWalletReference } from "../../db/reference.js";
import { getBackupPart, stageTransferPart, commitTransfer } from "../../db/backup-transfer.js";
import { extractBearerToken } from "../auth.js";

import type { HandlerMap } from "../handler-types.js";
export const walletHandlers = {
  "wallet.reference": (ctx, { query }) => getWalletReference(ctx.db, query),
  "wallet.bootstrapReference": (ctx, { body }) => bootstrapWalletReference(ctx.db, body, ctx.now),
  "health.get": () => ({ ok: true, service: "wallet-web-personal" }),
  "wallet.get": (ctx) => getWalletDataset(ctx.db),
  "archives.list": (ctx, { query }) => listArchives(ctx.db, query),
  "archives.restore": (ctx, { params }) => restoreArchive(ctx.db, params),
  "wallet.exportPart": (ctx, { query }) => getBackupPart(ctx.db, query),
  "wallet.uploadPart": (ctx, { body }) =>
    stageTransferPart(ctx.db, extractBearerToken(ctx.req)!, body),
  "wallet.commitRestore": (ctx, { body }) =>
    commitTransfer(ctx.db, extractBearerToken(ctx.req)!, body),
  "wallet.backup": (ctx) => getWalletBackup(ctx.db),
  "wallet.restore": (ctx, { body }) => restoreWalletBackup(ctx.db, body),
  "wallet.bootstrap": async (ctx, { body }) => {
    const startedAt = performance.now();
    const result = await bootstrapWallet(ctx.db, body);
    ctx.setHeader("Server-Timing", `bootstrap;dur=${(performance.now() - startedAt).toFixed(1)}`);
    return result;
  },
} satisfies Pick<
  HandlerMap,
  | "health.get"
  | "wallet.get"
  | "wallet.backup"
  | "archives.list"
  | "archives.restore"
  | "wallet.exportPart"
  | "wallet.uploadPart"
  | "wallet.commitRestore"
  | "wallet.restore"
  | "wallet.bootstrap"
  | "wallet.reference"
  | "wallet.bootstrapReference"
>;
