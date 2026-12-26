export interface SimulatedMessage {
  id: string;
  subject: string;
  from: string;
  date: string;
  body: string;
  html?: string;
  isRead?: boolean;
}
export interface SimulatedThread {
  id: string;
  labels: string[];
  messages: SimulatedMessage[];
}
export interface MailTargets {
  defaultAccountId?: string;
  cards: Record<string, { creditCardId?: string; accountId?: string }>;
  debitCards?: Record<string, { accountId: string }>;
  bankAccounts?: Record<string, { accountId: string }>;
}
export interface MailRunInput {
  threads: SimulatedThread[];
  targets: MailTargets;
  ingestUrl: string;
  ingestToken: string;
  now?: string;
}
export interface MailResponse {
  status: number;
  body: string;
  contentType?: string;
}
export interface MailRunResult {
  threads: SimulatedThread[];
  logs: string[];
  deliveries: Array<{ payload: unknown; status: number; body: string }>;
}

export function runMailAutomation(
  input: MailRunInput,
  send: (url: string, options: Record<string, unknown>) => MailResponse,
): MailRunResult {
  const threads = structuredClone(input.threads);
  for (const thread of threads) {
    for (const message of thread.messages) message.isRead ??= false;
  }
  const logs: string[] = [];
  const deliveries: MailRunResult["deliveries"] = [];
  const label = (name: string) => ({ name });
  const props: Record<string, string> = {
    WALLET_INGEST_URL: input.ingestUrl,
    WALLET_INGEST_TOKEN: input.ingestToken,
    WALLET_TARGETS_JSON: JSON.stringify(input.targets),
  };
  const context = {
    Utilities: { getUuid: () => randomUUID() },
    console: Object.fromEntries(
      ["log", "warn", "error"].map((level) => [
        level,
        (...args: unknown[]) => logs.push(args.map(String).join(" ")),
      ]),
    ),
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (name: string) => props[name],
      }),
    },
    GmailApp: {
      getUserLabelByName: label,
      createLabel: label,
      search: (query: string, start: number, limit: number) =>
        threads
          .filter((thread) => {
            const labels = [...query.matchAll(/(-?)label:"([^"]+)"/g)];
            if (
              !labels.every(([, excluded, name = ""]) =>
                excluded ? !thread.labels.includes(name) : thread.labels.includes(name),
              )
            )
              return false;
            const age = query.match(/newer_than:(\d+)d/);
            return (
              !age ||
              thread.messages.some(
                (message) =>
                  new Date(message.date).getTime() >
                  new Date(input.now ?? new Date().toISOString()).getTime() -
                    Number(age[1]) * 86_400_000,
              )
            );
          })
          .slice(start, start + limit)
          .map((thread) => ({
            getId: () => thread.id,
            getMessageCount: () => thread.messages.length,
            getMessages: () =>
              thread.messages.map((message) => ({
                getId: () => message.id,
                getSubject: () => message.subject,
                getFrom: () => message.from,
                getDate: () => new Date(message.date),
                getPlainBody: () => message.body,
                getBody: () => message.html ?? message.body,
                markRead: () => {
                  message.isRead = true;
                },
              })),
            addLabel: (value: { name: string }) => {
              if (!thread.labels.includes(value.name)) thread.labels.push(value.name);
            },
            removeLabel: (value: { name: string }) => {
              thread.labels = thread.labels.filter((name) => name !== value.name);
            },
          })),
    },
    UrlFetchApp: {
      fetch: (url: string, options: Record<string, unknown>) => {
        if (url !== input.ingestUrl) throw new Error("Sandbox refused a different ingest URL");
        const response = send(url, options);
        deliveries.push({
          payload: JSON.parse(String(options.payload)),
          ...response,
        });
        return {
          getHeaders: () => ({
            "Content-Type": response.contentType ?? "application/json; charset=utf-8",
          }),
          getResponseCode: () => response.status,
          getContentText: () => response.body,
        };
      },
    },
  };
  const source = ["normalization.gs", "EmailProcessors.gs", "Code.gs"]
    .map((name) => readFileSync(new URL(`../../mail-service/${name}`, import.meta.url), "utf8"))
    .join("\n");
  try {
    runInNewContext(`${source}\nprocessPendingEmails();`, context, {
      timeout: 120_000,
    });
  } catch (error) {
    // Preserve successful prior threads and pending failures, like a stopped trigger.
    logs.push(`Ejecución interrumpida: ${error instanceof Error ? error.message : String(error)}`);
  }
  return { threads, logs, deliveries };
}

export function runMailWorker(input: MailRunInput): Promise<MailRunResult> {
  const url = new URL(input.ingestUrl);
  if (
    url.hostname !== "127.0.0.1" ||
    url.protocol !== "http:" ||
    url.pathname !== "/api/ingest/mail/transactions"
  )
    throw new Error("Only local ingestion is allowed");
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./mail-worker.mjs", import.meta.url), {
      workerData: input,
    });
    const timer = setTimeout(() => {
      void worker.terminate();
      reject(new Error("Simulated trigger timed out; pending messages can be retried"));
    }, 125_000);
    worker.once("message", (result: MailRunResult) => {
      clearTimeout(timer);
      resolve(result);
    });
    worker.once("error", (error: Error) => {
      clearTimeout(timer);
      reject(error);
    });
    worker.once("exit", (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(`Mail worker exited with ${code}`));
    });
  });
}
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { Worker } from "node:worker_threads";
