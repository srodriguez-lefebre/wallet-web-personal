import { fork } from "node:child_process";

import type { TestProject } from "vitest/node";

export interface TestPostgresConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  disposeWithCluster?: boolean;
}

declare module "vitest" {
  export interface ProvidedContext {
    walletPostgres: TestPostgresConfig;
  }
}

/** Keep embedded-postgres exit hooks out of the Vitest coordinator. */
export default async function setup(project: TestProject) {
  const worker = fork(new URL("./postgres-cluster.ts", import.meta.url), [], {
    execArgv: ["--import", "tsx"],
    stdio: ["ignore", "ignore", "inherit", "ipc"],
  });
  const closed = new Promise<void>((resolve, reject) => {
    worker.once("error", reject);
    worker.once("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`PostgreSQL fixture exited with code ${code}`));
    });
  });
  // Startup failure can reject both promises; cleanup still awaits the original.
  void closed.catch(() => {});
  const started = performance.now();
  const config = await new Promise<TestPostgresConfig>((resolve, reject) => {
    // A cold Windows initdb on a busy volume can exceed 30s. Request a
    // graceful stop on timeout so the worker can drain and remove its files.
    const timer = setTimeout(
      () => {
        reject(new Error("PostgreSQL fixture startup timed out"));
      },
      process.platform === "win32" ? 120_000 : 60_000,
    );
    worker.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    worker.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`PostgreSQL fixture exited before ready (${code})`));
    });
    worker.once("message", (message: unknown) => {
      clearTimeout(timer);
      const value = message as { type?: string; config?: TestPostgresConfig; error?: string };
      if (value.type === "ready" && value.config) resolve(value.config);
      else reject(new Error(value.error ?? "Invalid PostgreSQL fixture response"));
    });
  }).catch(async (error: unknown) => {
    if (worker.connected) worker.disconnect();
    const fallback = setTimeout(() => worker.kill("SIGTERM"), 30_000);
    try {
      await closed.catch(() => {});
    } finally {
      clearTimeout(fallback);
    }
    throw error;
  });
  const elapsedMs = Math.round(performance.now() - started);
  if (process.env.WALLET_TEST_PROFILE === "1" || elapsedMs >= 10000)
    console.warn("[postgres]", JSON.stringify({ event: "startup", elapsedMs }));
  // On Windows DROP DATABASE forces a checkpoint and file deletion under
  // concurrent test workers. Single runs dispose of the whole temp cluster
  // immediately afterwards. Watch mode still reclaims each individual clone.
  project.provide("walletPostgres", {
    ...config,
    disposeWithCluster: process.platform === "win32" && !project.config.watch,
  });
  return async () => {
    if (worker.connected) worker.send({ type: "stop" });
    await closed;
  };
}
