import { describe, expect, it } from "vitest";

import {
  CLEAR,
  CLOUD_RGB,
  cloudAmount,
  CLOUDS_LAYER,
  CLOUDS_WMS,
  cloudsToAlpha,
  EDGE_FADE_PX,
  edgeFade,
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
    expect(alpha).toEqual([0, 0, Math.round(cloudAmount(Math.round((CLEAR + THICK) / 2)) * MAX_ALPHA * 255), Math.round(MAX_ALPHA * 255), Math.round(MAX_ALPHA * 255), 0]);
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

describe("sunAltitude", () => {
  it("matches known sun heights within a degree or two", async () => {
    const { sunAltitude } = await import("./clouds");
    // Equinox noon at Greenwich, on the equator: the sun nearly overhead.
    expect(sunAltitude(0, 0, Date.parse("2026-03-20T12:07:00Z"))).toBeGreaterThan(88);
    // Los Angeles, 2026-12-08: local noon (~19:50Z) about 33° up (90 − 33.9 − 22.8); midnight well below.
    expect(
      Math.abs(sunAltitude(33.94, -118.39, Date.parse("2026-12-08T19:50:00Z")) - 33.3),
    ).toBeLessThan(1.5);
    expect(sunAltitude(33.94, -118.39, Date.parse("2026-12-09T07:50:00Z"))).toBeLessThan(-60);
  });
});

describe("clouds fade out at the edge of NOAA's picture (owner review 2026-12-09)", () => {
  // One column, 120 rows: the top 20 rows empty (north of NOAA's coverage), then thick cloud.
  const W = 1;
  const H = 120;
  const column = () =>
    px(...Array.from({ length: H }, (_, y): [number, number] => (y < 20 ? [0, 0] : [THICK, 255])));
  it("cloud next to the empty rows fades in over EDGE_FADE_PX", () => {
    const p = column();
    cloudsToAlpha(p, W);
    const a = (y: number) => p[y * 4 + 3]!;
    const full = Math.round(MAX_ALPHA * 255);
    expect(a(19)).toBe(0);
    expect(a(20)).toBe(Math.round((1 / EDGE_FADE_PX) * MAX_ALPHA * 255));
    expect(a(20 + EDGE_FADE_PX / 2)).toBe(Math.round(((EDGE_FADE_PX / 2 + 1) / EDGE_FADE_PX) * MAX_ALPHA * 255));
    expect(a(20 + EDGE_FADE_PX)).toBe(full);
    expect(a(H - 1)).toBe(full);
  }); // prettier-ignore
  it("a picture with no empty pixel keeps its full strength; without a width nothing fades", () => {
    const solid = px(...Array.from({ length: 50 }, (): [number, number] => [THICK, 255]));
    expect([...edgeFade(solid, 5)].every((v) => v === 1)).toBe(true);
    const p = column();
    cloudsToAlpha(p);
    expect(p[20 * 4 + 3]).toBe(Math.round(MAX_ALPHA * 255));
  }); // prettier-ignore
});
