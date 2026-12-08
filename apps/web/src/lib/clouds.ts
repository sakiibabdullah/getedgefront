/**
 * v3 Phase 16 clouds layer (owner 2026-12-07): NOAA nowCOAST's GOES East & West longwave infrared
 * imagery (WMS, public NOAA data: Fees NONE, AccessConstraints NONE in its capabilities). Infrared,
 * so it works day and night. A new picture about every 5 minutes, about 8 hours kept.
 */
export const CLOUDS_WMS = "https://nowcoast.noaa.gov/geoserver/satellite/goes_longwave_imagery/ows";
export const CLOUDS_LAYER = "goes_longwave_imagery";
export const CLOUDS_SOURCE = "NOAA nowCOAST · GOES East & West infrared";

/** NOAA's infrared picture is grey: clear ground dark, cloud tops light (colder = lighter).
 * Measured on a December picture: ground 50–120, cloud 150–220. From CLEAR to THICK a pixel fades
 * in to the cloud colour; the faintest tenth of that ramp stays see-through (owner review
 * 2026-12-08: it was winter cold ground showing as haze). Colour: MapV3's cloud grey with a slight
 * blue, so clouds don't read as the base map's terrain grey; opacity raised 20% (0.6 → 0.72). */
export const CLEAR = 125;
export const THICK = 215;
export const FAINT = 0.1;
export const MAX_ALPHA = 0.72;
export const CLOUD_RGB = [0x5f, 0x7a, 0x8a] as const;

/** How much cloud a grey infrared value shows, 0 (clear) to 1 (thick). */
export function cloudAmount(grey: number): number {
  const f = Math.max(0, Math.min(1, (grey - CLEAR) / (THICK - CLEAR)));
  return f < FAINT ? 0 : f;
}

/** RGBA pixels in place: grey infrared → the cloud colour with see-through clear sky. */
export function cloudsToAlpha(px: Uint8ClampedArray): void {
  for (let i = 0; i < px.length; i += 4) {
    const f = px[i + 3] === 0 ? 0 : cloudAmount(px[i]!);
    px[i] = CLOUD_RGB[0];
    px[i + 1] = CLOUD_RGB[1];
    px[i + 2] = CLOUD_RGB[2];
    px[i + 3] = Math.round(f * MAX_ALPHA * 255);
  }
}
