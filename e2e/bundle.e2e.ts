import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

import { test, expect, ready } from "./fixture";

// Measure the graph actually requested by a new browser, not a sum of all
// files in dist. gzip sizes aren't network timings or a CDN prediction.
if (process.env.WALLET_TEST_DIST === "1") {
  for (const route of ["/records", "/"] as const) {
    test("cold start of " + route + " defers the chart runtime", async ({ local: page }, info) => {
      const client = await page.context().newCDPSession(page);
      await client.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      await page.setViewportSize({ width: 390, height: 844 });
      const modules = new Map<string, number>();
      page.on("request", (request) => {
        const path = new URL(request.url()).pathname;
        if (/^\/assets\/[\w.-]+\.js$/.test(path))
          modules.set(path, gzipSync(readFileSync("dist" + path)).byteLength);
      });
      const kb = () => Number(([...modules.values()].reduce((a, b) => a + b, 0) / 1000).toFixed(2));
      await page.goto(route);
      await expect(page.locator("[data-qa-banner]")).toContainText("Synthetic QA data");
      await expect(page.locator("input[type=password]")).toBeVisible();
      const access = kb();
      expect(access).toBeGreaterThan(0);
      expect([...modules.keys()].some((s) => s.includes("WalletApp-"))).toBe(false);
      await page.locator("input[type=password]").fill("wallet-local-test");
      await page.locator("button[type=submit]").click();
      await ready(page, route === "/records" ? "Records" : "Overview");
      const view = kb();
      expect(view).toBeGreaterThan(access);
      expect(
        [...modules.keys()].some((s) =>
          /OverviewCharts-|CardInsights-|recharts|CategoricalChart-|LineChart-|generateCategoricalChart-/.test(
            s,
          ),
        ),
      ).toBe(false);
      if (route === "/") {
        await page.getByRole("button", { name: "Charts", exact: true }).click();
        await expect(page.locator(".recharts-surface").first()).toBeVisible();
        expect(kb()).toBeGreaterThan(view);
      }
      const summary = {
        route,
        access,
        view,
        withCharts: route === "/" ? kb() : undefined,
        modules: [...modules],
      };
      console.log("Gzip kB", route, access, view, summary.withCharts ?? "");
      await info.attach("bundle", {
        body: JSON.stringify(summary),
        contentType: "application/json",
      });
    });
  }
  test("an unavailable view offers a safe reload or lock", async ({ local: page }) => {
    await page.goto("/");
    await expect(page.locator("[data-qa-banner]")).toContainText("Synthetic QA data");
    await page.route("**/assets/WalletApp-*.js", (route) =>
      route.fulfill({ status: 404, body: "" }),
    );
    await page.locator("input[type=password]").fill("wallet-local-test");
    await page.locator("button[type=submit]").click();
    await expect(page.getByRole("button", { name: "Reload" })).toBeVisible();
    await page.getByRole("button", { name: "Lock", exact: true }).click();
    await expect(page.locator("input[type=password]")).toBeVisible();
  });
}
