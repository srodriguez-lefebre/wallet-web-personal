import { expect, ready, test } from "./fixture";

test("notifications include statements closed while the wallet was offline before visiting Cards", async ({
  wallet: page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.getByRole("button", { name: /^Notifications/ }).click();
  const dialog = page.getByRole("dialog", { name: "Wallet notifications" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("region", { name: "Debts due soon" })).toHaveCount(0);
  await expect
    .poll(async () => Math.round((await dialog.boundingBox())?.x ?? 0))
    .toBeGreaterThanOrEqual(12);
  const entry = page.getByTitle("Open statement QA Early");
  await expect(entry).toHaveCount(1);
  await expect(entry).toContainText("250");
  await entry.click();
  await ready(page, /QA Early/);
  await expect(page).toHaveURL(/\/cards\/[\w-]+\?statementId=[\w-]+/);
  await expect(page.getByRole("button", { name: "Full", exact: true })).toBeVisible();
});
