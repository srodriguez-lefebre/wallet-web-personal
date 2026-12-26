import { expect, ready, test } from "./fixture";

test("notifications include statements closed while the wallet was offline before visiting Cards", async ({
  wallet: page,
}) => {
  await page.getByRole("button", { name: /^Notifications/ }).click();
  const entry = page.getByTitle("Open statement QA Early");
  await expect(entry).toHaveCount(1);
  await expect(entry).toContainText("250");
  await entry.click();
  await ready(page, /QA Early/);
  await expect(page).toHaveURL(/\/cards\/[\w-]+\?statementId=[\w-]+/);
  await expect(page.getByRole("button", { name: "Full", exact: true })).toBeVisible();
});
