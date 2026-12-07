import { describe, expect, it } from "vitest";

import {
  bbox,
  frameUrl,
  mapViewUrl,
  parseMapView,
  parseTimes,
  pickFrames,
  RADAR_WMS,
  toMercator,
  validFrameTime,
} from "./radar";

const CAPS = `<Layer><Dimension name="time" default="2026-12-07T08:11:53Z" units="ISO8601" nearestValue="1">2026-12-07T07:00:13.000Z,2026-12-07T07:04:15.000Z,2026-12-07T07:08:23.000Z</Dimension></Layer>`;

describe("radar", () => {
  it("reads the time dimension", () => {
    expect(parseTimes(CAPS).map((t) => new Date(t).toISOString())).toEqual([
      "2026-12-07T07:00:13.000Z",
      "2026-12-07T07:04:15.000Z",
      "2026-12-07T07:08:23.000Z",
    ]);
    expect(parseTimes("<x/>")).toEqual([]);
  });

  it("picks 12 frames 5 minutes apart over the last hour, nearest published time each", () => {
    const start = Date.parse("2026-12-07T07:00:00Z");
    const times: number[] = [];
    for (let m = 0; m <= 80; m += 4) times.push(start + m * 60_000 + 7_000); // every ~4 min
    const now = start + 82 * 60_000;
    const f = pickFrames(times, now);
    expect(f).toHaveLength(12);
    expect(f[f.length - 1]).toBe(times[times.length - 1]); // the newest
    expect(f[f.length - 1]! - f[0]!).toBeGreaterThanOrEqual(52 * 60_000);
    expect(f[f.length - 1]! - f[0]!).toBeLessThanOrEqual(58 * 60_000);
    expect(new Set(f).size).toBe(12);
    for (let i = 1; i < f.length; i++) expect(f[i]!).toBeGreaterThan(f[i - 1]!);
  });

  it("leaves gaps out instead of repeating a frame", () => {
    const now = Date.parse("2026-12-07T08:00:00Z");
    expect(pickFrames([now - 60_000, now - 40 * 60_000], now)).toHaveLength(2);
    expect(pickFrames([], now)).toEqual([]);
    expect(pickFrames([now - 5 * 3600_000], now)).toEqual([]); // too old
  });

  it("frames the station with 1 px the same distance both ways", () => {
    const { box, kmPerPx } = bbox(32.9, -97.04);
    expect(kmPerPx).toBeCloseTo(120 / 420);
    const [w, s, e, n] = box;
    expect((n + s) / 2).toBeCloseTo(32.9, 3);
    expect((w + e) / 2).toBeCloseTo(-97.04, 3);
    const kmWide = (e - w) * 111.2 * Math.cos((32.9 * Math.PI) / 180);
    expect(kmWide).toBeCloseTo(kmPerPx * 800, 0);
  });

  it("builds a WMS 1.1.1 GetMap with the frame time", () => {
    const u = new URL(frameUrl([-98, 32, -96, 34], Date.parse("2026-12-07T08:11:53Z")));
    expect(u.hostname).toBe("nowcoast.noaa.gov");
    expect(u.searchParams.get("request")).toBe("GetMap");
    expect(u.searchParams.get("bbox")).toBe("-98,32,-96,34");
    expect(u.searchParams.get("time")).toBe("2026-12-07T08:11:53.000Z");
    expect(u.searchParams.get("transparent")).toBe("true");
  });

  it("accepts only recent ISO instants as frame times", () => {
    const now = Date.parse("2026-12-07T08:20:00Z");
    expect(validFrameTime("2026-12-07T08:11:53.000Z", now)).toBe(
      Date.parse("2026-12-07T08:11:53Z"),
    );
    expect(validFrameTime("2026-12-07T08:11:53Z", now)).not.toBeNull();
    expect(validFrameTime("2026-12-06T08:11:53Z", now)).toBeNull(); // a day old
    expect(validFrameTime("2026-12-07T09:30:00Z", now)).toBeNull(); // future
    expect(validFrameTime("now", now)).toBeNull();
    expect(validFrameTime(null, now)).toBeNull();
  });
});

describe("radar on the live map (v3 Phase 15)", () => {
  const q = (s: string) => new URLSearchParams(s);
  it("accepts a sane view only", () => {
    expect(parseMapView(q("bbox=-100,30,-95,35&w=800&h=600"))).toEqual({ box: [-100, 30, -95, 35], w: 800, h: 600 });
    for (const bad of ["bbox=-95,30,-100,35&w=800&h=600", "bbox=-100,30,-95&w=800&h=600", "bbox=-100,30,-95,89&w=800&h=600", "bbox=-100,30,-95,35&w=4000&h=600", "bbox=-100,30,-95,35&w=10&h=600", "bbox=a,b,c,d&w=800&h=600", "bbox=-100,30,-95,35&w=800.5&h=600"]) {
      expect(parseMapView(q(bad)), bad).toBeNull();
    }
  }); // prettier-ignore
  it("asks NOAA for the view in Web Mercator, at the given time", () => {
    expect(toMercator(0, 0)).toEqual([0, 0]);
    const [x, y] = toMercator(-97, 33);
    expect(x).toBeCloseTo(-10797990.6, 0);
    expect(y).toBeCloseTo(3895303.9, 0);
    const u = new URL(mapViewUrl([-100, 30, -95, 35], 800, 600, Date.parse("2026-12-07T14:20:00Z")));
    expect(u.origin + u.pathname).toBe(RADAR_WMS);
    expect(Object.fromEntries(u.searchParams)).toMatchObject({ request: "GetMap", srs: "EPSG:3857", width: "800", height: "600", transparent: "true", time: "2026-12-07T14:20:00.000Z", layers: "conus_base_reflectivity_mosaic" });
    expect(u.searchParams.get("bbox")!.split(",").map(Number)[0]).toBeCloseTo(-11131949.1, 0);
  }); // prettier-ignore
});
