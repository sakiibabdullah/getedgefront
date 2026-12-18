/**
 * v3 Phase 15 radar loop (owner 2026-12-07): NOAA nowCOAST's CONUS base reflectivity mosaic
 * (WMS, public NOAA data: Fees NONE, AccessConstraints NONE in its capabilities). The browser
 * only talks to our /api/premium/* routes; the server fetches the frames from NOAA.
 *
 * 12 frames over the last 60 minutes: from the newest time NOAA has, one frame every 5 minutes
 * back, each the nearest time NOAA published (it updates about every 4 minutes).
 */
import { USER_AGENT } from "@/lib/brand";

export const RADAR_WMS =
  "https://nowcoast.noaa.gov/geoserver/observations/weather_radar/conus_base_reflectivity_mosaic/ows";
export const RADAR_LAYER = "conus_base_reflectivity_mosaic";
export const RADAR_SOURCE = "NOAA nowCOAST · NEXRAD base reflectivity mosaic";
export const RADAR_UA = USER_AGENT;
export const FRAMES = 12;
export const STEP_MIN = 5;
export const WIDTH = 800;
export const HEIGHT = 420;
/** Half the picture's height on the ground: the 50 km ring fits with room above and below. */
const HALF_HEIGHT_KM = 60;
const KM_PER_DEG_LAT = 111.2;

/** The time values from a WMS GetCapabilities document's `time` dimension, sorted. */
export function parseTimes(xml: string): number[] {
  const m = /<Dimension[^>]*name="time"[^>]*>([^<]*)<\/Dimension>/.exec(xml);
  if (!m) return [];
  return m[1]!
    .split(",")
    .map((s) => Date.parse(s.trim()))
    .filter((t) => Number.isFinite(t))
    .sort((a, b) => a - b);
}

/** 12 frames, oldest first: the newest time, then the nearest available time to each 5-minute
 * step back from it. Steps with no time within 3 minutes are skipped (a gap, not a repeat). */
export function pickFrames(times: number[], now: number, frames = FRAMES, stepMin = STEP_MIN, windowMs = 3 * 3600_000): number[] {
  const usable = times.filter((t) => t <= now && t >= now - windowMs).sort((a, b) => a - b);
  if (!usable.length) return [];
  const newest = usable[usable.length - 1]!;
  const out: number[] = [];
  for (let i = frames - 1; i >= 0; i--) {
    const target = newest - i * stepMin * 60_000;
    let best: number | null = null;
    for (const t of usable) {
      if (best === null || Math.abs(t - target) < Math.abs(best - target)) best = t;
    }
    if (best !== null && Math.abs(best - target) <= 3 * 60_000 && !out.includes(best)) out.push(best);
  }
  return out;
} // prettier-ignore

/** West, south, east, north around a station, wide enough for the 800×420 picture, with the
 * longitude span stretched by 1/cos(lat) so 1 px is the same distance both ways. */
export function bbox(lat: number, lon: number, halfKm = HALF_HEIGHT_KM): { box: [number, number, number, number]; kmPerPx: number } {
  const kmPerPx = (2 * halfKm) / HEIGHT;
  const dLat = halfKm / KM_PER_DEG_LAT;
  const dLon = (kmPerPx * WIDTH) / 2 / (KM_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180));
  const r = (v: number) => Math.round(v * 10_000) / 10_000;
  return { box: [r(lon - dLon), r(lat - dLat), r(lon + dLon), r(lat + dLat)], kmPerPx };
} // prettier-ignore

/** WMS 1.1.1 GetMap (EPSG:4326, lon/lat axis order) for one frame, transparent PNG. */
export function frameUrl(
  box: [number, number, number, number],
  time: number,
  wms = RADAR_WMS,
  layer = RADAR_LAYER,
): string {
  const q = new URLSearchParams({
    service: "WMS",
    version: "1.1.1",
    request: "GetMap",
    layers: layer,
    styles: "",
    srs: "EPSG:4326",
    bbox: box.join(","),
    width: String(WIDTH),
    height: String(HEIGHT),
    format: "image/png",
    transparent: "true",
    time: new Date(time).toISOString(),
  });
  return `${wms}?${q.toString()}`;
}

/** A frame time the browser may ask for: an ISO instant within the last 3 hours (or `maxAgeMs`). */
export function validFrameTime(
  raw: string | null,
  now: number,
  maxAgeMs = 3 * 3600_000,
): number | null {
  if (!raw || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(raw)) return null;
  const t = Date.parse(raw);
  return Number.isFinite(t) && t <= now + 60_000 && t >= now - maxAgeMs ? t : null;
}

// ---------------------------------------------------------------- live map layer (v3 Phase 15)

/** The map's view, from `?bbox=W,S,E,N&w=&h=` (degrees; image size in px), or null if invalid.
 * Limits: inside Web Mercator's latitudes, W < E, S < N, at most 2048 px a side. */
export function parseMapView(q: URLSearchParams): { box: [number, number, number, number]; w: number; h: number } | null {
  const parts = (q.get("bbox") ?? "").split(",").map(Number);
  const w = Number(q.get("w"));
  const h = Number(q.get("h"));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  const [W, S, E, N] = parts as [number, number, number, number];
  if (!(W < E && S < N && W >= -360 && E <= 360 && S >= -85 && N <= 85)) return null;
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 64 || h < 64 || w > 2048 || h > 2048) return null;
  return { box: [W, S, E, N], w, h };
} // prettier-ignore

/** Degrees → Web Mercator metres (EPSG:3857), so the PNG lines up with the map's projection. */
export function toMercator(lon: number, lat: number): [number, number] {
  const R = 6378137;
  const x = (lon * Math.PI * R) / 180;
  const y = R * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  return [Math.round(x * 10) / 10 || 0, Math.round(y * 10) / 10 || 0]; // never -0
}

/** NOAA WMS GetMap for the map's view at one time (EPSG:3857, transparent PNG). */
export function wmsViewUrl(wms: string, layer: string, box: [number, number, number, number], w: number, h: number, time: number): string {
  const [x0, y0] = toMercator(box[0], box[1]);
  const [x1, y1] = toMercator(box[2], box[3]);
  const q = new URLSearchParams({
    service: "WMS", version: "1.1.1", request: "GetMap", layers: layer, styles: "",
    srs: "EPSG:3857", bbox: [x0, y0, x1, y1].join(","), width: String(w), height: String(h),
    format: "image/png", transparent: "true", time: new Date(time).toISOString(),
  });
  return `${wms}?${q.toString()}`;
} // prettier-ignore

/** The radar picture for the map's view at one radar time. */
export function mapViewUrl(
  box: [number, number, number, number],
  w: number,
  h: number,
  time: number,
): string {
  return wmsViewUrl(RADAR_WMS, RADAR_LAYER, box, w, h, time);
}
