import { existsSync } from "node:fs";

import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:4175";
const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.e2e.ts",
  workers: 1,
  retries: 0,
  timeout: 120000,
  expect: { timeout: 18000 },
  reporter: "list",
  use: {
    baseURL,
    actionTimeout: 20000,
    navigationTimeout: 40000,
    timezoneId: "America/Montevideo",
    locale: "en-US",
    colorScheme: "light",
    reducedMotion: "reduce",
    viewport: { width: 1380, height: 920 },
    browserName: "chromium",
    launchOptions:
      process.platform === "win32" && existsSync(chrome) ? { executablePath: chrome } : {},
    screenshot: "only-on-failure",
  },
  webServer: {
    command:
      "node --import tsx scripts/sandbox/qa.ts" +
      (process.env.WALLET_TEST_DIST === "1" ? " --built" : ""),
    url: baseURL,
    timeout: 150000,
    reuseExistingServer: false,
    gracefulShutdown: { signal: "SIGTERM", timeout: 10000 },
  },
});
