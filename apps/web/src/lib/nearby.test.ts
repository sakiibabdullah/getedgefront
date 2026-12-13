import { describe, expect, it } from "vitest";

import {
  arrowRotation,
  chartSummary,
  cloudsText,
  hpaChange,
  lineColor,
  rainTile,
  sortRows,
  upwindTile,
  valueAt,
  visText,
  vsText,
} from "@/lib/nearby";
import type { NearbyResponse, NearbyStation } from "@/lib/premium/types";

const st = (id: string, km: number, f: number | null, extra: Partial<NearbyStation> = {}): NearbyStation =>
  ({
    station_id: id, name: id, is_settlement: km === 0, also_settlement: false, distance_km: km, bearing_deg: 0, compass: "N",
    upwind: false, network: null, five_minute: null, change_30: null, high_so_far: null, low_so_far: null,
    no_recent_reading: f === null, latest: f === null ? null : ({ temp: { f_rounded: f } } as NearbyStation["latest"]), ...extra,
  }) as NearbyStation; // prettier-ignore

describe("sorting", () => {
  const rows = [st("KMIA", 0, 75), st("KOPF", 14, 75), st("KHST", 33, 74, { upwind: true }), st("KFLL", 36, 76), st("KXYZ", 20, null)];
  it("settlement first, then by distance / upwind / warmest", () => {
    expect(sortRows(rows, "distance").map((r) => r.station_id)).toEqual(["KMIA", "KOPF", "KXYZ", "KHST", "KFLL"]);
    expect(sortRows(rows, "upwind").map((r) => r.station_id)).toEqual(["KMIA", "KHST", "KOPF", "KXYZ", "KFLL"]);
    expect(sortRows(rows, "warmest").map((r) => r.station_id)).toEqual(["KMIA", "KFLL", "KOPF", "KHST", "KXYZ"]);
  });
}); // prettier-ignore

describe("texts", () => {
  it("vs the settlement station, arrows, clouds, visibility, pressure", () => {
    expect([vsText(1), vsText(-2), vsText(0), vsText(null)]).toEqual(["+1°", "−2°", "same", "—"]);
    expect(arrowRotation(100)).toBe(280);
    expect(arrowRotation(270)).toBe(90);
    expect(cloudsText({ cover: "BKN", base_ft: 2500 })).toBe("BKN 2,500 ft");
    expect(cloudsText({ cover: "CLR", base_ft: null })).toBe("CLR");
    expect([visText(10), visText(2.5), visText(0.25), visText(null)]).toEqual(["10 mi", "2.5 mi", "0.25 mi", "—"]);
    expect(hpaChange(-0.6)).toEqual({ text: "−0.6", falling: true });
    expect(hpaChange(0.4)).toEqual({ text: "+0.4", falling: false });
    expect(lineColor(["KMIA", "KOPF", "KHWO"], "KMIA", "KMIA")).toBe("#101A1C");
    expect(lineColor(["KMIA", "KOPF", "KHWO"], "KHWO", "KMIA")).toBe("#4B3C8E");
  });
}); // prettier-ignore

const base = (over: Partial<NearbyResponse>): NearbyResponse =>
  ({ generated_at: "", station_id: "KMIA", approved: true, order: { basis: "wind", note: null, wind_from_deg: 100, wind_kt: 12 }, stations: [], notice: null, ...over }) as NearbyResponse; // prettier-ignore
const summary = (o: object) => ({ range_lo: 75, range_hi: 76, range_count: 6, warmest: [], warmest_f: null, warmest_vs_settlement: null, upwind: [], upwind_basis: "wind" as const, precip: [], ...o }); // prettier-ignore

describe("tiles", () => {
  it("upwind: ids, none, calm or variable (no geography)", () => {
    expect(upwindTile(base({ summary: summary({ upwind: ["KHST"] }) }))).toEqual({ value: "KHST", sub: "wind 100° · within ±45° of where the wind comes from" });
    expect(upwindTile(base({ summary: summary({}) }))).toEqual({ value: "none", sub: "wind 100° · no nearby station in the upwind direction" });
    expect(upwindTile(base({ summary: summary({ upwind_basis: "calm" }) })).sub).toBe("wind calm or variable");
    expect(upwindTile(base({ summary: summary({ upwind_basis: "variable" }) })).sub).toBe("wind calm or variable");
    expect(JSON.stringify(upwindTile(base({ summary: summary({}) })))).not.toMatch(/ocean|sea|lake|land/);
  });
  it("rain nearby", () => {
    expect(rainTile(base({ summary: summary({}) }), "America/New_York")).toEqual({ value: "none", sub: "no precipitation in the latest reports" });
    const r = rainTile(base({ summary: summary({ precip: [{ station_id: "KHST", text: "Light rain", since: "2026-12-13T09:12:00Z" }] }) }), "America/New_York");
    expect(r).toEqual({ value: "1 station", sub: "KHST light rain since 4:12 AM" });
  });
}); // prettier-ignore

describe("chart summary", () => {
  it("warmer/cooler than the settlement station, and a change after an event", () => {
    const d = base({
      stations: [st("KMIA", 0, 75), st("KFLL", 36, 76, { vs_settlement: 1 }), st("KFXE", 40, 76, { vs_settlement: 1 }), st("KOPF", 14, 75, { vs_settlement: 0 }),
        st("KHST", 33, 74, { vs_settlement: -1, events: [{ at: "2026-12-13T09:12:00Z", station_ids: ["KHST"], kind: "precip", text: "Light rain began", report_type: "SPECI" }] })],
      series: [{ station_id: "KHST", source: "metar", points: [{ t: "2026-12-13T09:12:00Z", f: 75.2 }, { t: "2026-12-13T09:55:00Z", f: 74.1 }] }],
    });
    expect(chartSummary(d, "America/New_York")).toBe(
      'KFLL and KFXE are 1° warmer than KMIA; KHST is 1° cooler than KMIA; KOPF reads the same as KMIA. KHST dropped 1° after "light rain began" at 4:12 AM.',
    );
    expect(chartSummary(base({ stations: [st("KMIA", 0, 75)] }), "UTC")).toBe("No nearby reading to compare with KMIA now.");
  });
  it("valueAt takes the nearest point within 10 min, never a made-up one", () => {
    const s = { station_id: "X", source: "hfmetar" as const, points: [{ t: "2026-12-13T09:00:00Z", f: 70 }, { t: "2026-12-13T09:05:00Z", f: 71 }] };
    expect(valueAt(s, Date.parse("2026-12-13T09:04:00Z"))).toBe(71);
    expect(valueAt(s, Date.parse("2026-12-13T09:30:00Z"))).toBeNull();
  });
}); // prettier-ignore
