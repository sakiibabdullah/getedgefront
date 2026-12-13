/**
 * The netflix-web client (server side only: see ./server.ts). 5 s timeout, one retry on a network
 * error, every response validated, results cached (5 min; a day other than today ET: 1 h). Any
 * failure becomes NfUnavailable with a short reason, logged; the page shows "temporarily
 * unavailable" and never crashes. The token is sent only to netflix-web, never logged.
 */
import {
  type NfDay,
  type NfDays,
  type NfHealth,
  NfShapeError,
  type NfTitle,
  parseDay,
  parseDays,
  parseHealth,
  parseTitle,
} from "./types";
import { etDate } from "./week";

export class NfUnavailable extends Error {
  constructor(readonly reason: string) {
    super(`Netflix data unavailable: ${reason}`);
  }
}

export interface NfClientConfig {
  baseUrl: string | undefined;
  token: string | undefined;
  fetch?: typeof fetch;
  now?: () => number;
  log?: (level: "warn" | "error", msg: string, extra: object) => void;
  timeoutMs?: number;
}

const MIN5 = 5 * 60_000;
const HOUR = 60 * 60_000;

export function createNetflixClient(cfg: NfClientConfig) {
  const doFetch = cfg.fetch ?? fetch;
  const now = cfg.now ?? Date.now;
  const log = cfg.log ?? (() => {});
  const timeout = cfg.timeoutMs ?? 5000;
  const cache = new Map<string, { at: number; ttl: number; value: unknown }>();

  async function once(path: string, auth: boolean): Promise<Response> {
    return doFetch(`${cfg.baseUrl!.replace(/\/$/, "")}${path}`, {
      headers: auth ? { "X-Internal-Token": cfg.token!, Accept: "application/json" } : { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(timeout),
    });
  } // prettier-ignore

  async function get<T>(path: string, parse: (v: unknown) => T, ttl: number, auth = true): Promise<T> {
    const hit = cache.get(path);
    if (hit && now() - hit.at < hit.ttl) return hit.value as T;
    if (!cfg.baseUrl || (auth && !cfg.token)) {
      log("error", "netflix not configured", { path: path.split("/").slice(0, 4).join("/") });
      throw new NfUnavailable("not configured");
    }
    let res: Response;
    try {
      res = await once(path, auth);
    } catch (e) {
      // one retry on a network error (a timeout is not retried: it already took 5 s)
      if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) {
        log("warn", "netflix timeout", { path, timeout_ms: timeout });
        throw new NfUnavailable("timeout");
      }
      try {
        res = await once(path, auth);
      } catch (e2) {
        log("warn", "netflix network error", { path, error: e2 instanceof Error ? e2.name : "unknown" });
        throw new NfUnavailable("network");
      }
    }
    if (res.status === 401) {
      log("error", "netflix auth refused (401): check NETFLIX_INTERNAL_TOKEN", { path });
      throw new NfUnavailable("unauthorized");
    }
    if (res.status === 404) throw new NfUnavailable("not_found");
    if (!res.ok) {
      log("warn", "netflix error status", { path, status: res.status });
      throw new NfUnavailable(`status ${res.status}`);
    }
    let value: T;
    try {
      value = parse(await res.json());
    } catch (e) {
      log("error", "netflix response rejected", { path, error: e instanceof NfShapeError ? e.message : "invalid JSON" });
      throw new NfUnavailable("bad response");
    }
    cache.set(path, { at: now(), ttl, value });
    return value;
  } // prettier-ignore

  /** today in ET changes during the day; any other day's list is final */
  const dayTtl = (date: string) => (date === etDate(now()) ? MIN5 : HOUR);

  return {
    latest: () => get<NfDay>("/api/v1/latest", parseDay, MIN5),
    day: (date: string) => get<NfDay>(`/api/v1/day/${date}`, parseDay, dayTtl(date)),
    days: () => get<NfDays>("/api/v1/days", parseDays, MIN5),
    title: (id: number) => get<NfTitle>(`/api/v1/title/${id}`, parseTitle, MIN5),
    /** /healthz needs no token; null when it can't be reached (never throws) */
    health: async (): Promise<NfHealth | null> => {
      try {
        return await get<NfHealth>("/healthz", parseHealth, 60_000, false);
      } catch {
        return null;
      }
    },
  };
}

export type NetflixClient = ReturnType<typeof createNetflixClient>;
