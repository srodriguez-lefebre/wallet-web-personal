import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";

const digest = (s: string) => createHash("sha256").update(s).digest("hex");
// Fingerprint only. Never log URLs, roles, database names or secrets.
const fingerprint = "05ea7890f9181b40e0ef5c73fa1a466504c6976a97f81aa6b643076a84576aa5";
export function assertProductionTarget(connection: string | undefined) {
  let matches = false;
  try {
    const url = new URL(connection ?? "");
    matches =
      ["postgres:", "postgresql:"].includes(url.protocol) &&
      digest([digest(url.hostname.replace("-pooler.", ".")), digest(url.pathname)].join(":")) ===
        fingerprint;
  } catch {
    /* Reject without exposing the invalid URL. */
  }
  if (!matches) throw Error("Production database target mismatch");
}
export function releaseRevision() {
  const sha =
    process.env.VERCEL_GIT_COMMIT_SHA ||
    process.env.WALLET_BUILD_SHA ||
    execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  if (!/^[0-9a-f]{40}$/.test(sha)) throw Error("Missing release commit");
  return sha;
}
