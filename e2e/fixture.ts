import { test as base, expect, type Page } from "@playwright/test";

export const test = base.extend<{ wallet: Page; local: Page }>({
  local: async ({ page, context, baseURL }, provide) => {
    const errors: string[] = [];
    await context.route("**/*", (route) => {
      const u = new URL(route.request().url());
      if (u.origin === baseURL || ["data:", "blob:"].includes(u.protocol)) return route.continue();
      return route.abort();
    });
    context.on("weberror", (e) => errors.push(e.error().message));
    await provide(page);
    expect(errors).toEqual([]);
  },
  wallet: async ({ local: page }, provide) => {
    await page.goto("/");
    await expect(page.locator("[data-qa-banner]")).toContainText("Synthetic QA data");
    await page.addStyleTag({ content: "[data-qa-banner]{display:none !important}" });
    await page.locator("input[type=password]").fill("wallet-local-test");
    await page.locator("button[type=submit]").click();
    await ready(page, "Overview");
    await provide(page);
  },
});
export { expect };
export async function ready(page: Page, heading: string | RegExp) {
  await expect(
    page.getByRole("heading", { level: 1, name: heading, exact: typeof heading === "string" }),
  ).toBeVisible();
  await expect(page.getByText(/^Loading /).first()).not.toBeVisible();
}
export async function navigate(page: Page, path: string, heading: string) {
  const link = page.locator('a[href="' + path + '"]:visible');
  if (!(await link.count())) await page.getByRole("button", { name: "More", exact: true }).click();
  await link.first().click();
  await ready(page, heading);
}
export async function fits(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    )
    .toBeLessThanOrEqual(1);
  const modal = page.getByRole("dialog").last();
  if (await modal.isVisible())
    expect(await modal.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
}
