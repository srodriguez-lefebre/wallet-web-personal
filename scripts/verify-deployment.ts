import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

import { z } from "zod";

import { releaseRevision } from "./production-target.js";

const origin = "https://wallet-web-personal.vercel.app";
const manifest = z.object({
  commit: z.string().regex(/^[a-f0-9]{40}$/),
  entry: z.string().regex(/^\/assets\/index-[\w-]+\.js$/),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});
const smoke = [
  ["/api/health", 401, "UNAUTHORIZED"],
  ["/api/unknown-wallet-check", 404, "NOT_FOUND"],
  ["/api/records/8e5eefaa-0bc7-4c20-aa05-03d6c42750bb", 401, "UNAUTHORIZED"],
] as const;

/** Public responses only. Never include an unlock token or redirect a request. */
export async function verifyDeployment(expected: string, get: typeof fetch = fetch) {
  async function check(path: string, type: RegExp, status = 200) {
    const response = await get(origin + path, {
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    });
    if (response.status !== status || !type.test(response.headers.get("content-type") ?? ""))
      throw new Error("Unexpected response for " + path);
    return response;
  }
  const json = /^application\/json(?:;|$)/i;
  const version = manifest.safeParse(await (await check("/version.json", json)).json());
  if (!version.success || version.data.commit !== expected)
    throw new Error("The production revision does not match the expected commit.");
  const { entry, sha256 } = version.data;
  const html = await (await check("/", /^text\/html(?:;|$)/i)).text();
  if (html.match(/<script\b[^>]*\bsrc="(\/assets\/index-[\w-]+\.js)"/)?.[1] !== entry)
    throw new Error("The page does not load the published entry.");
  const js = await check(entry, /^(?:text|application)\/javascript(?:;|$)/i);
  if (
    createHash("sha256")
      .update(new Uint8Array(await js.arrayBuffer()))
      .digest("hex") !== sha256
  )
    throw new Error("Entry checksum mismatch.");
  const checks = [];
  for (const [path, status, code] of smoke) {
    const response = await check(path, json, status);
    const body = z.object({ data: z.null(), error: z.object({ code: z.literal(code) }) });
    if (
      !response.headers.get("x-request-id") ||
      !response.headers.get("cache-control")?.includes("no-store") ||
      !body.safeParse(await response.json()).success
    )
      throw new Error("Missing API envelope or headers for " + path);
    checks.push({ path, status, code });
  }
  return { origin, ...version.data, checks };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(await verifyDeployment(releaseRevision()), null, 2));
}
