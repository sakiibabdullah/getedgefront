/**
 * v3 Phase 16 clouds layer (owner 2026-12-07): NOAA nowCOAST's GOES East & West longwave infrared
 * imagery (WMS, public NOAA data: Fees NONE, AccessConstraints NONE in its capabilities). Infrared,
 * so it works day and night. A new picture about every 5 minutes, about 8 hours kept.
 */
export const CLOUDS_WMS = "https://nowcoast.noaa.gov/geoserver/satellite/goes_longwave_imagery/ows";
export const CLOUDS_LAYER = "goes_longwave_imagery";
export const CLOUDS_SOURCE = "NOAA nowCOAST · GOES East & West infrared";

/** NOAA's infrared picture is grey: clear ground dark, cloud tops light (colder = lighter).
 * Measured on a December picture: ground 50–120 by day, cloud 150–220. From CLEAR to THICK a pixel
 * fades in to the cloud colour; the faintest tenth of that ramp stays see-through (owner review
 * 2026-12-08: it was winter cold ground showing as haze). Colour: MapV3's cloud grey with a slight
 * blue, so clouds don't read as the base map's terrain grey; opacity raised 20% (0.6 → 0.72).
 * CLEAR 125 → 140 (owner review 2026-12-09): on a December night clear ground across the northern
 * US reads about 120–145, which showed as a grey veil; cloud features keep their shape at 140. */
export const CLEAR = 140;
export const THICK = 215;
export const FAINT = 0.1;
export const MAX_ALPHA = 0.72;
export const CLOUD_RGB = [0x5f, 0x7a, 0x8a] as const;

/** How much cloud a grey infrared value shows, 0 (clear) to 1 (thick). */
export function cloudAmount(grey: number): number {
  const f = Math.max(0, Math.min(1, (grey - CLEAR) / (THICK - CLEAR)));
  return f < FAINT ? 0 : f;
}

/** Pixels over which clouds fade out towards the edge of NOAA's picture (about 50°N, and the
 * edge of the satellites' view), so the layer doesn't stop on a hard line (owner review 2026-12-09). */
export const EDGE_FADE_PX = 48;

/** RGBA pixels in place: grey infrared → the cloud colour with see-through clear sky. With the
 * picture's `width`, clouds also fade out within EDGE_FADE_PX of any pixel NOAA left empty. */
export function cloudsToAlpha(px: Uint8ClampedArray, width = 0): void {
  const fade = width > 0 ? edgeFade(px, width) : null;
  for (let i = 0, k = 0; i < px.length; i += 4, k++) {
    const f = px[i + 3] === 0 ? 0 : cloudAmount(px[i]!) * (fade ? fade[k]! : 1);
    px[i] = CLOUD_RGB[0];
    px[i + 1] = CLOUD_RGB[1];
    px[i + 2] = CLOUD_RGB[2];
    px[i + 3] = Math.round(f * MAX_ALPHA * 255);
  }
}

/** 0 at an empty (no data) pixel, rising to 1 at EDGE_FADE_PX away: the distance to the nearest
 * empty pixel, in two passes (city-block distance). A picture with no empty pixel gets all 1s. */
export function edgeFade(px: Uint8ClampedArray, width: number): Float32Array {
  const n = px.length / 4;
  const h = Math.floor(n / width);
  const big = EDGE_FADE_PX;
  const d = new Float32Array(n);
  for (let k = 0; k < n; k++) d[k] = px[k * 4 + 3] === 0 ? 0 : big;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < width; x++) {
      const k = y * width + x;
      if (x > 0) d[k] = Math.min(d[k]!, d[k - 1]! + 1);
      if (y > 0) d[k] = Math.min(d[k]!, d[k - width]! + 1);
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const k = y * width + x;
      if (x < width - 1) d[k] = Math.min(d[k]!, d[k + 1]! + 1);
      if (y < h - 1) d[k] = Math.min(d[k]!, d[k + width]! + 1);
    }
  }
  for (let k = 0; k < n; k++) d[k] = Math.min(1, d[k]! / big);
  return d;
}

// ---------------------------------------------------------------- station page loop (v3 Phase 16)

/** Visible imagery (daytime only: dark at night), same times as the infrared. */
export const CLOUDS_VIS_WMS =
  "https://nowcoast.noaa.gov/geoserver/satellite/goes_visible_imagery/ows";
export const CLOUDS_VIS_LAYER = "goes_visible_imagery";
export const CLOUDS_VIS_SOURCE = "NOAA nowCOAST · GOES East & West visible";
/** 12 frames, one every 15 minutes: the last 2 h 45 min (clouds move slowly; an hour shows little). */
export const LOOP_FRAMES = 12;
export const LOOP_STEP_MIN = 15;
/** Frames may be up to 4 hours old (the newest may lag NOAA's clock by up to an hour). */
export const LOOP_WINDOW_MS = 4 * 3600_000;
/** Half the picture's height on the ground: 300 km × 570 km around the station. */
export const LOOP_HALF_KM = 150;

export type CloudKind = "ir" | "vis";
export const KIND_LAYER: Record<CloudKind, { wms: string; layer: string; source: string }> = {
  ir: { wms: CLOUDS_WMS, layer: CLOUDS_LAYER, source: CLOUDS_SOURCE },
  vis: { wms: CLOUDS_VIS_WMS, layer: CLOUDS_VIS_LAYER, source: CLOUDS_VIS_SOURCE },
};

/** The sun's height above the horizon (degrees) at a place and time: NOAA's low-precision
 * formulas (good to about a degree), enough to pick the visible picture by day. */
export function sunAltitude(lat: number, lon: number, t: number): number {
  const rad = Math.PI / 180;
  const d = t / 86_400_000 + 2440587.5 - 2451545; // days since J2000
  const g = (357.529 + 0.98560028 * d) * rad;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  const e = (23.439 - 0.00000036 * d) * rad;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
  const ha = (gmst * 15 + lon) * rad - ra;
  return (
    Math.asin(
      Math.sin(lat * rad) * Math.sin(dec) + Math.cos(lat * rad) * Math.cos(dec) * Math.cos(ha),
    ) / rad
  );
}
