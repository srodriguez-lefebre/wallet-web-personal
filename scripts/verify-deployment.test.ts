import { createHash } from "node:crypto";

import { expect, test } from "vitest";

import { verifyDeployment } from "./verify-deployment.js";

const commit = "a".repeat(40);
const entry = "/assets/index-abc_123.js";
const bundle = "export const ready = true";
const sha256 = createHash("sha256").update(bundle).digest("hex");

function fixture(change?: string): typeof fetch {
  return (url, options) => {
    expect(options?.credentials).toBe("omit");
    expect(options?.redirect).toBe("error");
    expect(options?.headers).toBeUndefined();
    expect(options?.method ?? "GET").toBe("GET");
    if (typeof url !== "string") throw Error("Expected a public URL");
    const path = new URL(url).pathname;
    if (path === "/version.json") return Promise.resolve(Response.json({ commit, entry, sha256 }));
    if (path === "/")
      return Promise.resolve(
        new Response(
          '<script type="module" src="' +
            (change === "html" ? "/assets/index-old.js" : entry) +
            '"></script>',
          {
            headers: { "Content-Type": "text/html" },
          },
        ),
      );
    if (path === entry)
      return Promise.resolve(
        new Response(change === "entry" ? "old" : bundle, {
          headers: { "Content-Type": "application/javascript; charset=utf-8" },
        }),
      );
    const unknown = path === "/api/unknown-wallet-check";
    return Promise.resolve(
      Response.json(
        { data: null, error: { code: unknown ? "NOT_FOUND" : "UNAUTHORIZED" } },
        {
          status: unknown ? 404 : 401,
          headers: { "X-Request-Id": change === "id" ? "" : "id", "Cache-Control": "no-store" },
        },
      ),
    );
  };
}

test("release verification checks the bundle and protected router without signing in", async () => {
  const result = await verifyDeployment(commit, fixture());
  expect(result.checks.map((item) => item.status)).toEqual([401, 404, 401]);
  expect(result.sha256).toBe(sha256);
});
test("release verification rejects stale revisions, mixed assets and unexpected API envelopes", async () => {
  await expect(verifyDeployment("b".repeat(40), fixture())).rejects.toThrow(/revision/);
  await expect(verifyDeployment(commit, fixture("entry"))).rejects.toThrow(/checksum/);
  await expect(verifyDeployment(commit, fixture("html"))).rejects.toThrow(/page/);
  await expect(verifyDeployment(commit, fixture("id"))).rejects.toThrow(/envelope/);
});
