/**
 * v3 Phase 16 clouds layer (owner 2026-12-07): NOAA nowCOAST's GOES East & West longwave infrared
 * imagery (WMS, public NOAA data: Fees NONE, AccessConstraints NONE in its capabilities). Infrared,
 * so it works day and night. A new picture about every 5 minutes, about 8 hours kept.
 */
export const CLOUDS_WMS = "https://nowcoast.noaa.gov/geoserver/satellite/goes_longwave_imagery/ows";
export const CLOUDS_LAYER = "goes_longwave_imagery";
export const CLOUDS_SOURCE = "NOAA nowCOAST · GOES East & West infrared";

/** NOAA's infrared picture is grey: clear ground dark, cloud tops light (colder = lighter).
 * Below CLEAR the pixel is see-through; from there to THICK it fades in to the design's cloud
 * grey (MapV3: #5E6B70). Measured on a December picture: ground 50–120, cloud 150–220. */
export const CLEAR = 125;
export const THICK = 215;
export const MAX_ALPHA = 0.6;
export const CLOUD_RGB = [0x5e, 0x6b, 0x70] as const;

/** RGBA pixels in place: grey infrared → the cloud grey with see-through clear sky. */
export function cloudsToAlpha(px: Uint8ClampedArray): void {
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3]!;
    const f = a === 0 ? 0 : Math.max(0, Math.min(1, (px[i]! - CLEAR) / (THICK - CLEAR)));
    px[i] = CLOUD_RGB[0];
    px[i + 1] = CLOUD_RGB[1];
    px[i + 2] = CLOUD_RGB[2];
    px[i + 3] = Math.round(f * MAX_ALPHA * 255);
  }
}
