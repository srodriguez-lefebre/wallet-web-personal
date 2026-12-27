import { test, expect, navigate, ready, fits } from "./fixture";

test("one save edits the purchase and adds the schedule, with a scoped read", async ({
  wallet: page,
}) => {
  const writes: string[] = [];
  const reads: string[] = [];
  await navigate(page, "/records", "Records");
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/")) return;
    if (request.method() === "GET") reads.push(url.pathname);
    else writes.push(request.method() + " " + url.pathname);
  });
  await page.getByText("Librería del Sur", { exact: true }).first().click();
  const editor = page.getByRole("dialog");
  await editor.getByPlaceholder("0", { exact: true }).first().fill("150");
  await editor.getByRole("button", { name: "Installments", exact: true }).click();
  const draft = page.getByRole("dialog", { name: "Set installments" });
  await draft.getByRole("button", { name: "3", exact: true }).click();
  await expect(draft).toContainText("$ 50");
  await page.keyboard.press("Escape");
  await expect(editor.getByRole("button", { name: "Installments", exact: true })).toBeFocused();
  expect(writes).toEqual([]);
  await page.keyboard.press("Enter");
  await draft.getByRole("button", { name: "3", exact: true }).click();
  await draft.getByRole("button", { name: "Use schedule" }).click();
  await expect(editor).toContainText("3 installments");
  expect(writes).toEqual([]);
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(editor).not.toBeVisible();
  await expect(page.getByText("0/3 paid", { exact: true }).first()).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatch(/^PATCH \/api\/records\//);
  expect(reads.some((path) => path.endsWith("/schedule"))).toBeTruthy();
  expect(
    reads.find((path) => /\/cards\/[^/]+\/(activity|ledger|payments|records)$/.test(path)),
  ).toBeUndefined();
  await page.getByRole("button", { name: "Installments", exact: true }).first().click();
  await expect(page.getByText("Librería del Sur", { exact: true })).toBeVisible();
  await expect(page.getByText("Mercado del Parque", { exact: true })).not.toBeVisible();
});

test("pay before the deadline, void, and reactivate the same payment", async ({ wallet: page }) => {
  await navigate(page, "/cards", "Cards");
  await page
    .getByRole("link", { name: /QA Early/ })
    .first()
    .click();
  await ready(page, /QA Early/);
  await page.getByRole("button", { name: "Full", exact: true }).click();
  await page.getByLabel("Payment account").selectOption({ label: "QA Bank · UYU" });
  const bank = page.getByLabel(/Account amount/);
  await expect(bank).toBeDisabled();
  await expect(bank).toHaveValue("250");
  await page.getByRole("button", { name: "Save payment" }).click();
  await expect(page.getByText("Settled", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Void", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("QA Bank");
  await dialog.getByRole("button", { name: "Void payment" }).click();
  await expect(page.getByRole("button", { name: "Save payment" })).toBeVisible();
  await navigate(page, "/settings", "Settings");
  await page.getByRole("button", { name: "Archive", exact: true }).click();
  await dialog.getByRole("button", { name: /Restore QA Early/ }).click();
  await page
    .getByRole("dialog", { name: "Restore this item?" })
    .getByRole("button", { name: "Restore", exact: true })
    .click();
  const archive = page.getByRole("dialog", { name: "Archive", exact: true });
  await expect(archive.getByRole("button", { name: /Restore QA Early/ })).toHaveCount(0);
  await archive.getByRole("button", { name: "Close", exact: true }).last().click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await navigate(page, "/cards", "Cards");
  await expect(page.getByRole("link", { name: /QA Early/ })).toHaveCount(1);
  await page.getByRole("link", { name: /QA Early/ }).click();
  await ready(page, /QA Early/);
  await expect(page.getByText("Settled", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Void", exact: true })).toHaveCount(1);
});

test("Overview shows four metrics and both charts before the activity lists", async ({
  wallet: page,
}) => {
  const summary = page.getByRole("region", { name: "Balance and cash flow" });
  const metrics = summary.getByRole("button");
  const balance = page.getByRole("region", { name: "Primary account balance" });
  const expenses = page.getByRole("region", { name: "Expenses by category" });
  const lines = balance.locator(".recharts-line-curve");
  const pie = expenses.locator(".recharts-pie-sector").first();
  const period = page.locator("header select").first();
  const selected = await period.inputValue();

  await expect(metrics).toHaveText([/^Balance/i, /^Income/i, /^Expenses/i, /^Cash flow/i]);
  await expect(lines).toHaveCount(3);
  await expect(balance).toBeInViewport({ ratio: 0.95 });
  await expect(expenses).toBeInViewport({ ratio: 0.95 });
  await expect(pie).toBeVisible();
  const rows = () =>
    metrics.evaluateAll(
      (buttons) =>
        new Set(buttons.map((button) => Math.round(button.getBoundingClientRect().top))).size,
    );
  await expect.poll(rows).toBe(1);
  // Exercise the chart tooltip before resizing. Its old position must not widen the page.
  await balance.locator(".recharts-wrapper").hover({ position: { x: 400, y: 90 } });
  const tooltip = balance.getByRole("status");
  await expect(tooltip).toContainText("UYU");
  await expect(tooltip.locator("strong")).toHaveCount(3);
  await expect(tooltip).not.toContainText("Day ");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(rows).toBe(2);
  await fits(page);
  await expect(lines.first()).toBeInViewport();
  await balance.locator(".recharts-wrapper").hover({ position: { x: 160, y: 90 } });
  await expect(tooltip.locator("strong")).toHaveCount(3);
  await expect
    .poll(() =>
      tooltip.evaluate((node) => {
        const plot = node.closest(".recharts-wrapper");
        return (
          !!plot && node.getBoundingClientRect().bottom <= plot.getBoundingClientRect().top + 1
        );
      }),
    )
    .toBe(true);
  await fits(page);

  await page.getByRole("button", { name: "Hide balances" }).click();
  await expect(summary.locator("strong")).toHaveText(["••••", "••••", "••••", "••••"]);
  await expect(balance).not.toBeVisible();
  await expect(expenses).not.toBeVisible();
  await page.getByRole("button", { name: "Show balances" }).click();
  await expect(pie).toBeVisible();
  await expenses.getByRole("button", { name: /Groceries/ }).click();
  await ready(page, "Records");
  await expect(page.getByText("Mercado del Parque", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Librería del Sur", { exact: true })).not.toBeVisible();
  await page.getByRole("button", { name: /Back to report/ }).click();
  await ready(page, "Overview");
  await expect(period).toHaveValue(selected);
  await expect(lines).toHaveCount(3);
  await expect(pie).toBeVisible();
});

test.describe("Touch balance chart", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("successive taps keep the selected day visible until focus leaves the chart", async ({
    wallet: page,
  }) => {
    const balance = page.getByRole("region", { name: "Primary account balance" });
    const chart = balance.locator(".recharts-wrapper");
    const tooltip = balance.getByRole("status");
    let lastDay = "";
    for (const x of [160, 240, 115]) {
      await chart.tap({ position: { x, y: 90 } });
      // Touch browsers may send a synthetic mouseleave immediately after a tap.
      await page.mouse.move(1, 1);
      await expect(tooltip.locator("strong")).toHaveCount(3);
      await expect(tooltip).not.toHaveText(lastDay);
      lastDay = (await tooltip.textContent()) ?? "";
    }
    await page.getByRole("heading", { name: "Overview", exact: true }).tap();
    await expect(tooltip).toBeHidden();
  });
});

test("a statement drill-down returns to the originating period", async ({ wallet: page }) => {
  const period = page.locator("header select").first();
  const selected = await period.inputValue();
  await page
    .getByRole("button", { name: /Expenses/ })
    .first()
    .click();
  await ready(page, "Records");
  await expect(page.getByText(/installments by statement close/)).toBeVisible();
  await page.getByRole("button", { name: /Back to report/ }).click();
  await ready(page, "Overview");
  await expect(period).toHaveValue(selected);
});

test("an archived debt keeps its adjustments and can be restored", async ({ wallet: page }) => {
  await navigate(page, "/debts", "Debts");
  await page.getByRole("button", { name: "Edit debt" }).click();
  const modal = page.getByRole("dialog");
  await expect(modal.getByLabel("Currency")).toBeDisabled();
  await modal.getByLabel("Outstanding balance").fill("4400");
  await modal.getByLabel("Reason for adjustment").fill("Supplier credit note");
  await modal.getByRole("button", { name: "Save adjustment" }).click();
  await expect(modal).toHaveCount(0);
  await page
    .getByRole("button", { name: /History/ })
    .first()
    .click();
  await expect(modal).toContainText("Supplier credit note");
  await expect(modal).toContainText("$ 4.400");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Archive debt" }).click();
  await expect(modal).toContainText("linked records (1)");
  await modal.getByRole("button", { name: "Archive", exact: true }).click();
  await expect(page.getByText("Studio furniture", { exact: true })).not.toBeVisible();
  await navigate(page, "/settings", "Settings");
  await page.getByRole("button", { name: "Archive", exact: true }).click();
  await modal.getByRole("button", { name: /Restore Studio furniture/ }).click();
  await page
    .getByRole("dialog", { name: "Restore this item?" })
    .getByRole("button", { name: "Restore", exact: true })
    .click();
  const archive = page.getByRole("dialog", { name: "Archive", exact: true });
  await expect(archive.getByRole("button", { name: /Restore Studio furniture/ })).toHaveCount(0);
  await archive.getByRole("button", { name: "Close", exact: true }).last().click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await navigate(page, "/debts", "Debts");
  await expect(page.getByText("Studio furniture", { exact: true })).toBeVisible();
});

test("complete download and verified replacement on the synthetic database", async ({
  wallet: page,
}, info) => {
  await navigate(page, "/data", "Import / Export");
  const file = info.outputPath("synthetic.json");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "JSON backup" }).click();
  await (await download).saveAs(file);
  await page.locator('input[type=file][accept*="json"]').setInputFiles(file);
  await expect(page.getByText(/Backup validated/)).toBeVisible();
  const restore = page.getByRole("button", { name: "Restore confirmed backup" });
  await expect(restore).toBeDisabled();
  await page.getByLabel(/Replace the current wallet/).check();
  await restore.click();
  await expect(page.getByText(/Restored and verified/)).toBeVisible();
});

test("locking clears the wallet in both browser tabs", async ({ wallet: page, context }) => {
  const second = await context.newPage();
  await second.goto("/");
  await ready(second, "Overview");
  await navigate(page, "/settings", "Settings");
  await page.getByRole("button", { name: "Lock", exact: true }).click();
  for (const tab of [page, second]) {
    await expect(tab.locator("input[type=password]")).toBeVisible();
    await expect(tab.getByText("QA Bank", { exact: true })).toHaveCount(0);
  }
});

test("mobile filter sheet is reversible and keeps keyboard focus", async ({ wallet: page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await navigate(page, "/records", "Records");
  const filter = page.getByRole("button", { name: /^Filters/ });
  await filter.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await fits(page);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(filter).toBeFocused();
});

test("going back to the card list restores the previous scroll position", async ({
  wallet: page,
}) => {
  await page.setViewportSize({ width: 390, height: 720 });
  await navigate(page, "/cards", "Cards");
  const link = page.getByRole("link", { name: /QA Early/ }).first();
  await link.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(10);
  const offset = await page.evaluate(() => window.scrollY);
  await link.click();
  await ready(page, /QA Early/);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await page.goBack();
  await ready(page, "Cards");
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(offset);
});

test("overview, records, credit and the installment editor fit narrow displays", async ({
  wallet: page,
}) => {
  const widths = [320, 360, 390];
  async function narrow() {
    for (const width of widths) {
      await page.setViewportSize({ width, height: 780 });
      await fits(page);
    }
  }
  await narrow();
  await navigate(page, "/cards", "Cards");
  await expect(page.getByRole("link", { name: /QA Early/ }).first()).toBeVisible();
  await narrow();
  await page.getByRole("button", { name: "Spending details" }).first().click();
  await expect(page.locator(".recharts-surface").first()).toBeVisible();
  await narrow();
  await page
    .getByRole("link", { name: /QA Early/ })
    .first()
    .click();
  await ready(page, /QA Early/);
  await narrow();
  await navigate(page, "/records", "Records");
  await page.getByText("Librería del Sur", { exact: true }).first().click();
  await narrow();
  await page.getByRole("button", { name: "Installments", exact: true }).click();
  await expect(page.getByRole("dialog", { name: /installment/i })).toBeVisible();
  await narrow();
});

test("the simulated inbox retains unknown bank mail unread for review without retries", async ({
  wallet: page,
}) => {
  await page.goto("/__sandbox");
  const counts = page.locator("#counts");
  await expect(counts).toContainText("movimientos");
  const before = (await counts.innerText()).split(" · ").slice(0, 2).join(" · ");
  await page.locator("#format").selectOption("itau");
  await expect(page.locator("#from")).toHaveValue(/itau/);
  await page.locator("#subject").fill("Nueva autorización de compra");
  await page.getByRole("button", { name: "Guardar pendiente" }).click();
  await expect(page.locator("#threads")).toContainText("Wallet/Pendiente");
  const run = page.getByRole("button", { name: "Ejecutar processPendingEmails" });
  await run.click();
  const thread = page.locator(".message").last();
  await expect(thread.locator("strong")).toHaveText("Wallet/Revisar");
  await expect(thread.locator("pre")).toContainText("No leído");
  await expect(page.locator("#deliveries")).toHaveText("[]");
  await expect(page.locator("#logs")).not.toContainText("TEST MARKET");
  await run.click();
  await expect(run).toBeEnabled();
  await expect(thread.locator("strong")).toHaveText("Wallet/Revisar");
  await expect(thread.locator("pre")).toContainText("No leído");
  await expect(page.locator("#deliveries")).toHaveText("[]");
  await expect(counts).toContainText(before);
});

test("card summaries load together and a failed chart can be retried in place", async ({
  wallet: page,
}) => {
  const reads: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/api/") && request.method() === "GET") reads.push(path);
  });
  await navigate(page, "/cards", "Cards");
  const early = page.getByRole("link", { name: /QA Early/ }).first();
  await expect(early).toBeVisible();
  expect(reads).toContain("/api/cards/summaries");
  expect(
    reads.some((path) => /\/cards\/[^/]+\/(summary|category-usage|activity|ledger)$/.test(path)),
  ).toBe(false);
  const route = "**/api/cards/*/category-usage*";
  await page.route(route, (request) =>
    request.fulfill({
      status: 503,
      json: { data: null, error: { code: "UNAVAILABLE", message: "Simulated outage" } },
    }),
  );
  await page.getByRole("button", { name: "Spending details" }).first().click();
  const retry = page.getByRole("button", { name: "Retry details" });
  await expect(retry).toBeVisible();
  await expect(early).toBeVisible();
  const before = reads.length;
  await page.unroute(route);
  await retry.click();
  await expect(page.getByRole("heading", { name: "Expenses by period" })).toBeVisible();
  expect(reads.slice(before).filter((p) => /\/cards\/[^/]+\/category-usage$/.test(p))).toHaveLength(
    1,
  );
  expect(reads.slice(before)).not.toContain("/api/analytics/details");
});

test("goal history uses a preview, honors cancellation and saves with one patch", async ({
  wallet: page,
}) => {
  await navigate(page, "/goals", "Goals");
  const writes: string[] = [],
    reads: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (!path.startsWith("/api/")) return;
    if (request.method() === "GET") reads.push(path);
    else writes.push(request.method() + " " + path);
  });
  const edit = page.getByRole("button", { name: "Edit goals" });
  await edit.click();
  await page.getByLabel("Automatically link expenses by date").check();
  await page.getByLabel("From", { exact: true }).fill("2026-09-10");
  await page.getByLabel("Through", { exact: true }).fill("2026-09-10");
  await page.getByLabel("Also link existing expenses in this range").check();
  const save = page.getByRole("button", { name: "Save", exact: true }).first();
  await save.click();
  const dialog = page.getByRole("dialog", { name: "Link existing expenses?" });
  await expect(dialog).toContainText("1 matching expense");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toHaveLength(0);
  await save.click();
  await dialog.getByRole("button", { name: "Link and save" }).click();
  await expect(edit).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatch(/^PATCH \/api\/goals\//);
  expect(reads.filter((path) => path.endsWith("/history-preview"))).toHaveLength(2);
  expect(reads).not.toContain("/api/wallet");
});
