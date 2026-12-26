import type { IncomingMessage, ServerResponse } from "node:http";

// Only the Node HTTP helpers actually used by the function and the local adapter.
// Pulling in the deployment builder for types alone also installs its CLI toolchain.
export interface VercelRequest extends IncomingMessage {
  query: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface VercelResponse extends ServerResponse {
  status(code: number): VercelResponse;
  json(body: unknown): VercelResponse;
}
