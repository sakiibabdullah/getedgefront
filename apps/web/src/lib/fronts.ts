/**
 * v3 Phase 16 fronts layer (owner 2026-12-07): the NWS Weather Prediction Center's surface
 * analysis as its "coded surface frontal positions" bulletin (CODSUS). We use the high-resolution
 * issue (ASUS02 KWBC: positions to 0.1°, about 10 km), new every 3 hours. NWS data is public
 * domain; we don't present our drawing as an official NWS product.
 *
 * Format: `VALID MMDDHHZ`, then one line per feature, long lines wrapped onto lines that start with
 * a digit:
 *   HIGHS 1026 3910832 1027 3590906 …   pressure (hPa) then position, repeated
 *   COLD 4380563 4290564 …               a front: its positions in order
 * A position is LLLNNNN: latitude and west longitude in tenths of a degree (3910832 = 39.1°N
 * 83.2°W). The older whole-degree issue uses LLNN / LLNNN (4456 = 44°N 56°W).
 * WPC lists each front so its symbols go on the LEFT of the direction of the points.
 */
export const FRONTS_URL = "https://tgftp.nws.noaa.gov/data/raw/as/asus02.kwbc.cod.sus.txt";
export const FRONTS_SOURCE = "NOAA/NWS Weather Prediction Center surface analysis";

export type FrontKind = "cold" | "warm" | "stationary" | "occluded" | "trough";
export type CentreKind = "high" | "low";

const KINDS: Record<string, FrontKind> = {
  COLD: "cold",
  WARM: "warm",
  STNRY: "stationary",
  OCFNT: "occluded",
  TROF: "trough",
};

export interface Fronts {
  /** the analysis time (ISO), from `VALID MMDDHHZ` */
  valid: string;
  fronts: { kind: FrontKind; points: [number, number][] }[];
  centres: { kind: CentreKind; hPa: number; at: [number, number] }[];
}

/** A coded position → [lon, lat] (west longitudes negative), or null if it isn't one. */
export function position(code: string): [number, number] | null {
  if (!/^\d+$/.test(code)) return null;
  let lat: number, lon: number;
  if (code.length === 7) {
    lat = Number(code.slice(0, 3)) / 10;
    lon = Number(code.slice(3)) / 10;
  } else if (code.length === 4 || code.length === 5) {
    lat = Number(code.slice(0, 2));
    lon = Number(code.slice(2));
  } else return null;
  if (lat > 90 || lon > 360) return null;
  const west = lon > 180 ? 360 - lon : lon; // past the date line: east longitude
  return [lon > 180 ? west : -west, lat];
}

/** The analysis time: `MMDDHH` in the year that puts it nearest to `now` (handles New Year). */
export function validTime(mmddhh: string, now: number): string | null {
  const m = /^(\d{2})(\d{2})(\d{2})$/.exec(mmddhh);
  if (!m) return null;
  const y = new Date(now).getUTCFullYear();
  const at = (year: number) => Date.UTC(year, Number(m[1]) - 1, Number(m[2]), Number(m[3]));
  const best = [y - 1, y, y + 1].map(at).sort((a, b) => Math.abs(a - now) - Math.abs(b - now))[0]!;
  return Number.isFinite(best) ? new Date(best).toISOString() : null;
}

export function parseFronts(text: string, now: number): Fronts | null {
  const lines: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line === "$$") continue;
    if (/^\d/.test(line) && lines.length) lines[lines.length - 1] += ` ${line}`;
    else lines.push(line);
  }
  const v = lines.map((l) => /^VALID (\d{6})Z$/.exec(l)).find(Boolean);
  const valid = v ? validTime(v[1]!, now) : null;
  if (!valid) return null;
  const out: Fronts = { valid, fronts: [], centres: [] };
  for (const line of lines) {
    const [word, ...rest] = line.split(/\s+/);
    if (word === "HIGHS" || word === "LOWS") {
      for (let i = 0; i + 1 < rest.length; i += 2) {
        const hPa = Number(rest[i]);
        const at = position(rest[i + 1]!);
        if (at && hPa > 850 && hPa < 1100) out.centres.push({ kind: word === "HIGHS" ? "high" : "low", hPa, at });
      }
    } else if (word && KINDS[word]) {
      const points = rest.map(position).filter((p): p is [number, number] => p !== null);
      // a front drawn as one point, or the same point twice, has no line to draw
      const distinct = points.filter((p, i) => i === 0 || p[0] !== points[i - 1]![0] || p[1] !== points[i - 1]![1]);
      if (distinct.length >= 2) out.fronts.push({ kind: KINDS[word]!, points: distinct });
    }
  }
  return out;
} // prettier-ignore

/** GeoJSON for the map: one LineString per front, one Point per high or low. */
export function frontsGeoJson(f: Fronts) {
  return {
    type: "FeatureCollection" as const,
    features: [
      ...f.fronts.map((fr) => ({ type: "Feature" as const, properties: { kind: fr.kind }, geometry: { type: "LineString" as const, coordinates: fr.points } })),
      ...f.centres.map((c) => ({ type: "Feature" as const, properties: { kind: c.kind, hPa: c.hPa }, geometry: { type: "Point" as const, coordinates: c.at } })),
    ],
  };
} // prettier-ignore
