import { writeFile } from "node:fs/promises";
import { assertProductionTarget, releaseRevision } from "./production-target.js";

if (process.env.VERCEL_ENV === "production") {
  assertProductionTarget(process.env.DATABASE_URL);
  const commit = releaseRevision();
  if (process.argv.includes("--manifest")) {
    await writeFile("dist/version.json", JSON.stringify({ commit }) + "\n");
  }
  console.log("Verified Wallet production target and commit " + commit);
}
