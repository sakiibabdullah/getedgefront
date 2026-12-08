import { describe, expect, it } from "vitest";

import {
  CLEAR,
  CLOUD_RGB,
  cloudAmount,
  CLOUDS_LAYER,
  CLOUDS_WMS,
  cloudsToAlpha,
  FAINT,
  MAX_ALPHA,
  THICK,
} from "./clouds";
import { wmsViewUrl } from "./radar";

const px = (...greys: [number, number][]) =>
  new Uint8ClampedArray(greys.flatMap(([g, a]) => [g, g, g, a]));

describe("clouds layer (v3 Phase 16)", () => {
  it("clear ground is see-through, thick cloud is the design grey at the top opacity", () => {
    const p = px([60, 255], [CLEAR, 255], [(CLEAR + THICK) / 2, 255], [THICK, 255], [250, 255], [250, 0]);
    cloudsToAlpha(p);
    const alpha = [3, 7, 11, 15, 19, 23].map((i) => p[i]);
    expect(alpha).toEqual([0, 0, Math.round(0.5 * MAX_ALPHA * 255), Math.round(MAX_ALPHA * 255), Math.round(MAX_ALPHA * 255), 0]);
    expect([...p.slice(8, 11)]).toEqual([...CLOUD_RGB]); // every pixel takes the cloud grey
  }); // prettier-ignore

  it("the faintest tenth counts as clear (winter cold-ground haze), the rest keeps its strength", () => {
    const at = (f: number) => CLEAR + f * (THICK - CLEAR);
    expect(cloudAmount(at(FAINT / 2))).toBe(0);
    expect(cloudAmount(at(FAINT + 0.01))).toBeCloseTo(FAINT + 0.01, 5);
    expect(cloudAmount(at(1.5))).toBe(1);
    expect(MAX_ALPHA).toBeCloseTo(0.72, 5); // 0.6 + 20% (owner review)
  }); // prettier-ignore

  it("asks NOAA's GOES infrared layer for the view in Web Mercator", () => {
    const u = new URL(wmsViewUrl(CLOUDS_WMS, CLOUDS_LAYER, [-100, 30, -95, 35], 800, 600, Date.parse("2026-12-07T14:20:00Z")));
    expect(u.origin + u.pathname).toBe(CLOUDS_WMS);
    expect(Object.fromEntries(u.searchParams)).toMatchObject({ layers: "goes_longwave_imagery", srs: "EPSG:3857", transparent: "true", time: "2026-12-07T14:20:00.000Z" });
  }); // prettier-ignore
});
