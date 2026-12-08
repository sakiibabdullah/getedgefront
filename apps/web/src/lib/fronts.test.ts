import { describe, expect, it } from "vitest";

import { frontsGeoJson, parseFronts, position, validTime } from "./fronts";

// ASUS02 KWBC of 2026-12-08 (trimmed): a wrapped HIGHS line, a wrapped STNRY line, each kind once
const BULLETIN = `ASUS02 KWBC 080900
CODSUS

CODED SURFACE FRONTAL POSITIONS
NWS WEATHER PREDICTION CENTER COLLEGE PARK MD
520 AM EST TUE DEC 08 2026

VALID 120809Z
HIGHS 1026 3910832 1027 3590906 1038 4041164 1034 4151104 1036 4191224 1035
4451165
LOWS 981 5120646 988 6560755
OCFNT 5140647 5110631 4880583 4370562
WARM 4380563 4320550 4130529
COLD 4380563 4290564 4050577 3720615 3540644 3410678 3340717
STNRY 4460838 4550848 4610855 4690866 4780884 4940919 5170943 5681003 5891067
6081149 6171234
TROF 4031040 4261051
TROF 3681025 3681025
SQLN 3500900 3600910

$$
`;
const NOW = Date.parse("2026-12-08T10:30:00Z");

describe("fronts (v3 Phase 16)", () => {
  it("reads positions to 0.1° and the older whole-degree codes", () => {
    expect(position("3910832")).toEqual([-83.2, 39.1]); // the whole-degree issue: 3983
    expect(position("5440345")).toEqual([-34.5, 54.4]);
    expect(position("4456")).toEqual([-56, 44]);
    expect(position("40116")).toEqual([-116, 40]);
    expect(position("5861790")).toEqual([-179, 58.6]);
    expect(position("5861810")).toEqual([179, 58.6]); // past the date line: east
    for (const bad of ["", "12", "123456", "12a4567", "9990100"])
      expect(position(bad), bad).toBeNull();
  });

  it("dates the analysis in the year nearest now (New Year too)", () => {
    expect(validTime("120809", NOW)).toBe("2026-12-08T09:00:00.000Z");
    expect(validTime("123121", Date.parse("2027-01-01T01:00:00Z"))).toBe(
      "2026-12-31T21:00:00.000Z",
    );
    expect(validTime("010100", Date.parse("2026-12-31T23:00:00Z"))).toBe(
      "2027-01-01T00:00:00.000Z",
    );
    expect(validTime("x", NOW)).toBeNull();
  });

  it("parses highs, lows and fronts, joining wrapped lines; skips unknown and empty ones", () => {
    const f = parseFronts(BULLETIN, NOW)!;
    expect(f.valid).toBe("2026-12-08T09:00:00.000Z");
    expect(f.centres.filter((c) => c.kind === "high")).toHaveLength(6);
    expect(f.centres.at(5)).toEqual({ kind: "high", hPa: 1035, at: [-116.5, 44.5] }); // from the wrapped line
    expect(f.centres.filter((c) => c.kind === "low").map((c) => c.hPa)).toEqual([981, 988]);
    expect(f.fronts.map((x) => x.kind)).toEqual(["occluded", "warm", "cold", "stationary", "trough"]); // the one-point trough and SQLN are left out
    const st = f.fronts.find((x) => x.kind === "stationary")!;
    expect(st.points).toHaveLength(11);
    expect(st.points.at(-1)).toEqual([-123.4, 61.7]);
    expect(parseFronts("no bulletin here", NOW)).toBeNull();
  }); // prettier-ignore

  it("turns into GeoJSON lines and points", () => {
    const g = frontsGeoJson(parseFronts(BULLETIN, NOW)!);
    expect(g.features.filter((x) => x.geometry.type === "LineString")).toHaveLength(5);
    expect(g.features.find((x) => x.properties.kind === "low")).toMatchObject({ properties: { kind: "low", hPa: 981 }, geometry: { type: "Point", coordinates: [-64.6, 51.2] } });
  }); // prettier-ignore
});
