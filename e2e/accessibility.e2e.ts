import axe from "axe-core";

import { test, expect, navigate, fits } from "./fixture";

const views = [
  ["/records", "Records"],
  ["/cards", "Cards"],
  ["/accounts", "Accounts"],
  ["/analytics", "Analytics"],
  ["/data", "Import / Export"],
  ["/goals", "Goals"],
  ["/debts", "Debts"],
  ["/investments", "Investments"],
  ["/plans", "Manual plans"],
  ["/settings", "Settings"],
] as const;

for (const mode of ["light", "dark"] as const) {
  test(
    mode + " theme fits small screens and passes automated accessibility checks",
    async ({ wallet: page }) => {
      test.setTimeout(240000);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.addScriptTag({ content: axe.source });
      if (mode === "dark") {
        await navigate(page, "/settings", "Settings");
        await page.getByLabel("Theme", { exact: true }).selectOption("dark");
        await expect(page.locator("html")).toHaveClass(/dark/);
        await navigate(page, "/", "Overview");
      }
      async function checkView(name: string) {
        await fits(page);
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        const violations = await page.evaluate(async () => {
          const report = await (window as typeof window & { axe: typeof axe }).axe.run(document, {
            runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
          });
          return report.violations.map((v) => ({
            rule: v.id,
            nodes: v.nodes.slice(0, 4).map((n) => ({
              target: n.target,
              html: n.html.slice(0, 120),
              reason: n.failureSummary,
            })),
          }));
        });
        expect.soft(violations, name + " · " + mode).toEqual([]);
      }
      await checkView("Overview");
      for (const [route, name] of views) {
        await navigate(page, route, name);
        await checkView(name);
        if (route === "/records") {
          await page.getByRole("button", { name: /^Filters/ }).click();
          await expect(page.getByRole("dialog", { name: "Filters" })).toBeVisible();
          await checkView("Mobile filters");
          await page.keyboard.press("Escape");
        }
      }
    },
  );
}
