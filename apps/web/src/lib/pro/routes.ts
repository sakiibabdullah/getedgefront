/**
 * The Pro + API's endpoints (v3 Phase 17 part 2): read-only JSON under /api/pro/v1, the same
 * values, sources and time stamps as the site. Pure, so routing, validation, source credits and
 * the removal of venue fields are unit-tested. No venue or market data is ever served (owner).
 */
import registry from "@/generated/stations.json";
import { SOURCES, type Source } from "@/lib/sources";

export const API_VERSION = "v1";
const KNOWN = new Set(registry.stations.map((s) => s.id));

type SourceName =
  | "NOAA Aviation Weather Center"
  | "National Weather Service"
  | "NOAA RCC-ACIS"
  | "Iowa Environmental Mesonet"
  | "NOAA MADIS"
  | "GFS (NOAA / NCEP)"
  | "ECMWF"
  | "NWS station guidance";

export interface SourceCredit {
  name: string;
  credit: string;
  url: string;
}

/** The credit for a source, worded as on /sources (" · Premium" labels dropped). */
export function credit(name: SourceName): SourceCredit {
  const s = SOURCES.find((x: Source) => x.name.replace(/ · .*$/, "") === name);
  if (!s) throw new Error(`unknown source ${name}`);
  return { name, credit: s.credit, url: s.url };
}

interface QueryParam {
  name: string;
  /** Allowed values, or an inclusive integer range. */
  values?: readonly string[];
  range?: [number, number];
  default: string;
}

interface Endpoint {
  /** e.g. "stations/:id/metars" */
  pattern: string;
  /** Upstream FastAPI path: `public` (/api/v1) or `internal` (/api/v1/internal, token). */
  upstream: { base: "public" | "internal"; path: (id: string) => string };
  params: QueryParam[];
  sources: SourceName[];
  /** One line for the docs. */
  about: string;
}

const HOURS = (def: string): QueryParam => ({ name: "hours", range: [1, 168], default: def });

export const ENDPOINTS: Endpoint[] = [
  { pattern: "stations", upstream: { base: "public", path: () => "/stations" }, params: [], sources: ["NOAA Aviation Weather Center"], about: "Every station, with its latest METAR temperature." },
  { pattern: "stations/:id", upstream: { base: "public", path: (id) => `/stations/${id}` }, params: [], sources: ["NOAA Aviation Weather Center"], about: "One station: location, time zone and climate day." },
  { pattern: "stations/:id/current", upstream: { base: "public", path: (id) => `/stations/${id}/current` }, params: [], sources: ["NOAA Aviation Weather Center"], about: "The latest METAR and today's high and low so far." },
  { pattern: "stations/:id/metars", upstream: { base: "internal", path: (id) => `/stations/${id}/metars-history` }, params: [HOURS("24")], sources: ["NOAA Aviation Weather Center"], about: "METAR and SPECI reports, newest first, up to 7 days (hours=1-168)." },
  { pattern: "stations/:id/five-minute", upstream: { base: "internal", path: (id) => `/stations/${id}/hf-history` }, params: [HOURS("24")], sources: ["NOAA MADIS"], about: "5-minute ASOS readings, up to 7 days (hours=1-168). Not official METARs." },
  { pattern: "stations/:id/daily-summaries", upstream: { base: "public", path: (id) => `/stations/${id}/daily-summaries` }, params: [], sources: ["National Weather Service", "Iowa Environmental Mesonet"], about: "Daily Climate Reports (CLI) and ASOS Daily Summaries (DSM)." },
  { pattern: "stations/:id/daily-history", upstream: { base: "internal", path: (id) => `/stations/${id}/daily-history` }, params: [{ name: "days", range: [1, 90], default: "30" }], sources: ["National Weather Service", "Iowa Environmental Mesonet"], about: "CLI and DSM for each climate day, newest first, up to 90 days (days=1-90)." },
  { pattern: "stations/:id/forecast", upstream: { base: "public", path: (id) => `/stations/${id}/forecast` }, params: [], sources: ["National Weather Service"], about: "The NWS forecast for the station's point." },
  { pattern: "stations/:id/models", upstream: { base: "public", path: (id) => `/stations/${id}/models` }, params: [{ name: "var", values: ["temp", "dewpt", "wind", "cloud", "rh"], default: "temp" }, { name: "span", values: ["today", "48h"], default: "today" }], sources: ["NWS station guidance", "GFS (NOAA / NCEP)", "ECMWF"], about: "Model guidance: each model's latest run, at its own valid times." },
  { pattern: "stations/:id/nbm-ranges", upstream: { base: "internal", path: (id) => `/stations/${id}/forecast/ranges` }, params: [], sources: ["NWS station guidance"], about: "NBM chances for temperature ranges, today and tomorrow." },
  { pattern: "stations/:id/climate", upstream: { base: "internal", path: (id) => `/stations/${id}/climate` }, params: [{ name: "range", values: ["year", "12m"], default: "year" }], sources: ["NOAA RCC-ACIS", "National Weather Service"], about: "Daily climate history, records and 1991-2020 normals." },
  { pattern: "stations/:id/climate-today", upstream: { base: "public", path: (id) => `/stations/${id}/climate-today` }, params: [], sources: ["NOAA RCC-ACIS", "National Weather Service"], about: "Today's normal and record high and low." },
  { pattern: "stations/:id/precip", upstream: { base: "internal", path: (id) => `/stations/${id}/precip` }, params: [], sources: ["National Weather Service", "NOAA Aviation Weather Center"], about: "Rain and snow today and month to date." },
]; // prettier-ignore

export type Resolved =
  | { ok: true; endpoint: Endpoint; upstreamUrl: string; base: "public" | "internal" }
  | { ok: false; status: 400 | 404; error: string };

/** `segments`: the path after /api/pro/v1/. Builds the upstream path + validated query. */
export function resolve(segments: string[], query: URLSearchParams): Resolved {
  let id = "";
  const shape = segments.map((seg, i) => {
    if (i === 1 && segments[0] === "stations") {
      id = seg.toUpperCase();
      return ":id";
    }
    return seg;
  });
  const endpoint = ENDPOINTS.find((e) => e.pattern === shape.join("/"));
  if (!endpoint) return { ok: false, status: 404, error: "not_found" };
  if (id && !KNOWN.has(id)) return { ok: false, status: 404, error: "unknown_station" };
  const out = new URLSearchParams();
  for (const p of endpoint.params) {
    const v = query.get(p.name) ?? p.default;
    const ok = p.values
      ? p.values.includes(v)
      : /^\d+$/.test(v) && Number(v) >= p.range![0] && Number(v) <= p.range![1];
    if (!ok) return { ok: false, status: 400, error: `bad_${p.name}` };
    out.set(p.name, v);
  }
  const qs = out.toString();
  return {
    ok: true,
    endpoint,
    base: endpoint.upstream.base,
    upstreamUrl: endpoint.upstream.path(id) + (qs ? `?${qs}` : ""),
  };
}

const VENUE_KEY = /^(venues?|venues_verified)$|kalshi|polymarket|robinhood/i;

/** Removes every venue / market field, at any depth (the API serves weather data only). */
export function stripVenues(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripVenues);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) if (!VENUE_KEY.test(k)) out[k] = stripVenues(v);
    return out;
  }
  return value;
}

/** The body of every successful response. */
export function envelope(endpoint: Endpoint, data: unknown) {
  return {
    api_version: API_VERSION,
    sources: endpoint.sources.map(credit),
    data: stripVenues(data),
  };
}
