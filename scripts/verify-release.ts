import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

import { assertProductionTarget, releaseRevision } from "./production-target.js";

const production = process.env.VERCEL_ENV === "production";
if (production) assertProductionTarget(process.env.DATABASE_URL);
if (production || process.env.GITHUB_ACTIONS === "true") {
  const commit = releaseRevision();
  if (process.argv.includes("--manifest")) {
    const html = await readFile("dist/index.html", "utf8");
    const entry = html.match(/<script\b[^>]*\bsrc="(\/assets\/index-[\w-]+\.js)"/)?.[1];
    if (!entry) throw new Error("Missing Wallet entry point");
    const sha256 = createHash("sha256")
      .update(await readFile("dist" + entry))
      .digest("hex");
    await writeFile("dist/version.json", JSON.stringify({ commit, entry, sha256 }) + "\n");
  }
  console.log(
    (production ? "Verified Wallet production target and commit " : "Wallet CI build for ") +
      commit,
  );
}
