import { test, expect, vi } from "vitest";

import {
  assertProductionTarget,
  productionTargetFingerprint,
  releaseRevision,
} from "./production-target.js";
test("a pooled endpoint matches its direct equivalent, never another branch or database", () => {
  const direct = productionTargetFingerprint("postgres://qa:example@ep-demo.test/wallet");
  expect(direct).toMatch(/^[a-f0-9]{64}$/);
  expect(
    productionTargetFingerprint("postgresql://ep-demo-pooler.test/wallet?sslmode=require"),
  ).toBe(direct);
  expect(productionTargetFingerprint("postgres://ep-demo.test/test")).not.toBe(direct);
  expect(productionTargetFingerprint("postgres://other.test/wallet")).not.toBe(direct);
  expect(() => assertProductionTarget("postgres://ep-demo.test/wallet")).toThrow(
    /^Production database target mismatch$/,
  );
  for (const connection of [
    undefined,
    "bad input",
    "https://ep-demo.test/wallet",
    "postgres://demo.test/",
  ]) {
    expect(() => assertProductionTarget(connection)).toThrow(/^Invalid PostgreSQL target$/);
  }
});
test("the release manifest accepts only a complete revision from the chosen builder", () => {
  try {
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "bad-revision");
    expect(() => releaseRevision()).toThrow(/Missing release commit/);
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", undefined);
    vi.stubEnv("WALLET_BUILD_SHA", "b".repeat(40));
    expect(releaseRevision()).toBe("b".repeat(40));
    vi.stubEnv("WALLET_BUILD_SHA", undefined);
    vi.stubEnv("GITHUB_ACTIONS", "true");
    vi.stubEnv("GITHUB_SHA", "a".repeat(40));
    expect(releaseRevision()).toBe("a".repeat(40));
  } finally {
    vi.unstubAllEnvs();
  }
});
