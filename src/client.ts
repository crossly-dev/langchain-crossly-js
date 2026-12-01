/**
 * A small fetch client for the Crossly seller REST API (https://crossly.net/api/v1).
 *
 * Every call sends the Personal Access Token as a bearer token and, for writes, an Idempotency-Key that stays the
 * same across retries of that call. 429 is retried for every method (honouring Retry-After); 5xx and network
 * errors only for reads.
 */

export const VERSION = "0.1.0";
export const DEFAULT_BASE_URL = "https://crossly.net/api";

export type Method = "GET" | "POST" | "PATCH" | "DELETE";
export type Query = Record<string, string | number | boolean | undefined | null>;

export interface CrosslyClientOptions {
  /** Personal Access Token (crossly_pat_…). Defaults to process.env.CROSSLY_API_KEY. */
  apiKey?: string;
  /** Defaults to process.env.CROSSLY_BASE_URL, then https://crossly.net/api. */
  baseUrl?: string;
  /** Per-request timeout in milliseconds (default 30000). */
  timeoutMs?: number;
  /** Retries after the first attempt (default 2). */
  maxRetries?: number;
  /** A fetch implementation (default globalThis.fetch). */
  fetch?: typeof fetch;
}

/** A failed Crossly API call (or missing configuration), with a message an agent can act on. */
export class CrosslyError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "CrosslyError";
  }
}

const READS = new Set<Method>(["GET"]);
const TRANSIENT = new Set([500, 502, 503, 504]);
const MAX_WAIT_MS = 10_000;

function env(name: string): string | undefined {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return proc?.env?.[name] || undefined;
}

function retryAfterMs(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const at = Date.parse(value);
  return Number.isNaN(at) ? undefined : Math.max(0, at - Date.now());
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function errorFrom(response: Response): Promise<CrosslyError> {
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    payload = undefined;
  }
  let code: string | undefined;
  let message: string | undefined;
  let correlation: string | undefined;
  if (payload && typeof payload === "object") {
    const p = payload as Record<string, unknown>;
    const err = p.error;
    if (err && typeof err === "object") {
      code = (err as Record<string, unknown>).code as string | undefined;
      message = (err as Record<string, unknown>).message as string | undefined;
    } else if (typeof err === "string") {
      message = err;
    }
    message = message ?? (p.message as string | undefined);
    correlation = p.correlationId as string | undefined;
  }
  let text = `Crossly API error ${response.status}`;
  if (code) text += ` ${code}`;
  text += `: ${message || response.statusText || "request failed"}`;
  if (response.status === 401) text += " (check that CROSSLY_API_KEY is a valid crossly_pat_ token)";
  if (correlation) text += ` [correlationId ${correlation}]`;
  return new CrosslyError(text, response.status, code);
}

export class CrosslyClient {
  readonly baseUrl: string;
  readonly timeoutMs: number;
  readonly maxRetries: number;
  readonly #apiKey: string | undefined;
  readonly #fetch: typeof fetch;

  constructor(options: CrosslyClientOptions = {}) {
    this.#apiKey = options.apiKey ?? env("CROSSLY_API_KEY");
    this.baseUrl = (options.baseUrl ?? env("CROSSLY_BASE_URL") ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.maxRetries = options.maxRetries ?? 2;
    this.#fetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  }

  /** Whether a token is configured (the token itself is never exposed). */
  get hasApiKey(): boolean {
    return Boolean(this.#apiKey);
  }

  #waitMs(method: Method, attempt: number, response?: Response): number | undefined {
    if (attempt >= this.maxRetries) return undefined;
    const retryable = response
      ? response.status === 429 || (READS.has(method) && TRANSIENT.has(response.status))
      : READS.has(method);
    if (!retryable) return undefined;
    const hinted = response ? retryAfterMs(response.headers.get("retry-after")) : undefined;
    return Math.min(MAX_WAIT_MS, hinted ?? 500 * 2 ** attempt);
  }

  /** Call the API and return the decoded JSON. Throws CrosslyError on an error response. */
  async request(method: Method, path: string, query?: Query, body?: unknown): Promise<unknown> {
    if (!this.#apiKey) {
      throw new CrosslyError(
        "No Crossly API key. Set the CROSSLY_API_KEY environment variable to a Personal Access Token " +
          "(crossly_pat_…, from Crossly → Settings → Developer) or pass apiKey.",
      );
    }
    const url = new URL(this.baseUrl + path);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    }
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.#apiKey}`,
      Accept: "application/json",
      "User-Agent": `crossly-langchain-js/${VERSION}`,
    };
    if (!READS.has(method)) headers["Idempotency-Key"] = crypto.randomUUID();
    if (body !== undefined) headers["Content-Type"] = "application/json";

    for (let attempt = 0; ; attempt++) {
      let response: Response | undefined;
      try {
        response = await this.#fetch(url, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (err) {
        const wait = this.#waitMs(method, attempt);
        if (wait === undefined) {
          throw new CrosslyError(`Could not reach the Crossly API: ${(err as Error).message}`);
        }
        await sleep(wait);
        continue;
      }
      if (response.status >= 429) {
        const wait = this.#waitMs(method, attempt, response);
        if (wait !== undefined) {
          await sleep(wait);
          continue;
        }
      }
      if (response.status >= 400) throw await errorFrom(response);
      const text = await response.text();
      if (!text) return { ok: true, status: response.status };
      try {
        return JSON.parse(text);
      } catch {
        return { ok: true, status: response.status, body: text };
      }
    }
  }
}
