/**
 * v3 Phase 16 buoys & coast layer (owner 2026-12-07): the latest observation from every NOAA buoy
 * and coastal station, from NOAA's National Data Buoy Center (one file, updated about every 5
 * minutes). NDBC also relays NOAA's NOS/CO-OPS tide-gauge stations, so these come in the same file.
 *
 *  - latest_obs.txt: one row per station; columns named in the first header line, "MM" = missing;
 *    wind m/s, temperatures °C, times UTC.
 *  - activestations.xml: each station's name, owner and type (buoy, fixed, …).
 *
 * Only NOAA's own stations (US government data, public domain): NDBC, NOS (CO-OPS, PORTS), GLERL
 * and NWS offices. Partner stations NDBC relays (universities, other countries, private platforms)
 * are left out until their terms are checked.
 */
export const BUOYS_OBS_URL = "https://www.ndbc.noaa.gov/data/latest_obs/latest_obs.txt";
export const BUOYS_META_URL = "https://www.ndbc.noaa.gov/activestations.xml";
export const BUOYS_SOURCE = "NOAA National Data Buoy Center (incl. NOS/CO-OPS coastal stations)";
/** Older than this, a reading isn't shown. */
export const MAX_AGE_MS = 3 * 3600_000;

export interface StationMeta {
  name: string;
  owner: string;
  type: string;
}

export interface BuoyObs {
  id: string;
  lat: number;
  lon: number;
  time: string;
  windDir: number | null;
  windMs: number | null;
  gustMs: number | null;
  airC: number | null;
  seaC: number | null;
}

export function isNoaa(owner: string): boolean {
  return ["NDBC", "NOS", "NOAA NOS PORTS", "GLERL"].includes(owner) || owner.startsWith("NWS ");
}

const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const unescape = (s: string) => s.replace(/&amp;/g, "&").replace(/&apos;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">"); // prettier-ignore

/** Station id (lower case) → name, owner, type. */
export function parseStations(xml: string): Map<string, StationMeta> {
  const out = new Map<string, StationMeta>();
  for (const m of xml.matchAll(/<station\s[^>]*>/g)) {
    const id = attr(m[0], "id");
    if (!id) continue;
    out.set(id.toLowerCase(), {
      name: unescape(attr(m[0], "name") ?? ""),
      owner: unescape(attr(m[0], "owner") ?? ""),
      type: attr(m[0], "type") ?? "",
    });
  }
  return out;
}

/** The rows of latest_obs.txt; a value of "MM" (missing) or one that isn't a number is null. */
export function parseLatest(text: string): BuoyObs[] {
  const lines = text.split(/\r?\n/);
  const head = (lines[0] ?? "").replace(/^#/, "").trim().split(/\s+/);
  const col = (n: string) => head.indexOf(n);
  const need = ["STN", "LAT", "LON", "YYYY", "MM", "DD", "hh", "mm"];
  if (need.some((n) => col(n) < 0)) return [];
  const out: BuoyObs[] = [];
  for (const line of lines.slice(1)) {
    if (!line.trim() || line.startsWith("#")) continue;
    const f = line.trim().split(/\s+/);
    const num = (n: string) => {
      const i = col(n);
      const v = i < 0 ? "MM" : f[i];
      return v === undefined || v === "MM" || !Number.isFinite(Number(v)) ? null : Number(v);
    };
    const [Y, Mo, D, h, mi] = ["YYYY", "MM", "DD", "hh", "mm"].map((n) => Number(f[col(n)]));
    const t = Date.UTC(Y!, Mo! - 1, D!, h!, mi!);
    const lat = num("LAT");
    const lon = num("LON");
    if (!f[0] || lat === null || lon === null || !Number.isFinite(t)) continue;
    out.push({ id: f[0], lat, lon, time: new Date(t).toISOString(), windDir: num("WDIR"), windMs: num("WSPD"), gustMs: num("GST"), airC: num("ATMP"), seaC: num("WTMP") }); // prettier-ignore
  }
  return out;
}

const COMPASS = [
  "N",
  "NNE",
  "NE",
  "ENE",
  "E",
  "ESE",
  "SE",
  "SSE",
  "S",
  "SSW",
  "SW",
  "WSW",
  "W",
  "WNW",
  "NW",
  "NNW",
];
export const compass = (deg: number) =>
  COMPASS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16]!;
export const toF = (c: number) => Math.round((c * 9) / 5 + 32);
export const toKt = (ms: number) => Math.round(ms * 1.943844);

/** "Sea 68° · air 66° · SE 12 kt, gusts 16" (MapV3's buoy line); parts with no reading left out. */
export function summary(
  o: Pick<BuoyObs, "seaC" | "airC" | "windDir" | "windMs" | "gustMs">,
): string {
  const parts: string[] = [];
  if (o.seaC !== null) parts.push(`sea ${toF(o.seaC)}°`);
  if (o.airC !== null) parts.push(`air ${toF(o.airC)}°`);
  if (o.windMs !== null) {
    const kt = toKt(o.windMs);
    const dir =
      kt === 0 ? "calm" : o.windDir !== null ? `${compass(o.windDir)} ${kt} kt` : `${kt} kt`;
    const gust = o.gustMs !== null && toKt(o.gustMs) > kt ? `, gusts ${toKt(o.gustMs)}` : "";
    parts.push(dir + (kt === 0 ? "" : gust));
  }
  const s = parts.join(" · ");
  return s ? s[0]!.toUpperCase() + s.slice(1) : "";
}

/** GeoJSON points for the map: NOAA stations with a recent reading of sea, air or wind. */
export function buoysGeoJson(obs: BuoyObs[], meta: Map<string, StationMeta>, now: number) {
  const features = [];
  for (const o of obs) {
    const m = meta.get(o.id.toLowerCase());
    if (!m || !isNoaa(m.owner)) continue;
    const age = now - Date.parse(o.time);
    if (age > MAX_AGE_MS || age < -15 * 60_000) continue;
    const text = summary(o);
    if (!text) continue;
    features.push({
      type: "Feature" as const,
      properties: {
        id: o.id,
        name: m.name,
        kind: m.type === "buoy" ? "buoy" : "coast",
        owner: m.owner,
        time: o.time,
        text,
      },
      geometry: { type: "Point" as const, coordinates: [o.lon, o.lat] },
    });
  }
  return { type: "FeatureCollection" as const, features };
}
