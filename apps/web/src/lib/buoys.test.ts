import { describe, expect, it } from "vitest";

import { buoysGeoJson, compass, isNoaa, parseLatest, parseStations, summary } from "./buoys";

// NDBC latest_obs.txt and activestations.xml of 2026-12-08 (trimmed)
const OBS = `#STN       LAT      LON  YYYY MM DD hh mm WDIR WSPD   GST WVHT  DPD APD MWD   PRES  PTDY  ATMP  WTMP  DEWP  VIS   TIDE
#text      deg      deg   yr mo day hr mn degT  m/s   m/s   m   sec sec degT   hPa   hPa  degC  degC  degC  nmi     ft
41009    28.508  -80.185 2026 12 08 11 40 320   5.0   6.0   MM  MM   MM  MM 1018.0    MM  24.3    MM  23.1   MM     MM
42035    29.235  -94.410 2026 12 08 11 40  10   4.0   5.0   MM  MM   MM  MM 1023.6    MM  12.0  18.2   8.8   MM     MM
AAMC1    37.772 -122.300 2026 12 08 11 30  MM   0.0   0.5   MM  MM   MM  MM 1027.4    MM   9.4  14.0    MM   MM     MM
ACXS1    32.559  -80.454 2026 12 08 10 45 320   1.0    MM   MM  MM   MM  MM 1020.0    MM  11.3    MM   8.6   MM     MM
KPTV2    37.165  -75.988 2026 12 08 11 30  40   2.1   3.1   MM  MM   MM  MM 1025.7    MM   5.5  12.8    MM   MM     MM
OLDB1    30.000  -80.000 2026 12 08 06 00  40   2.1   3.1   MM  MM   MM  MM 1025.7    MM   5.5  12.8    MM   MM     MM
NONE1    30.000  -80.000 2026 12 08 11 30  MM    MM    MM   MM  MM   MM  MM 1025.7    MM    MM    MM    MM   MM     MM
`;
const XML = `<?xml version="1.0" encoding="utf-8"?><stations created="2026-12-08T12:00:05UTC" count="7">
  <station id="41009" lat="28.508" lon="-80.185" elev="0" name="CANAVERAL 20 NM East of Cape Canaveral, FL" owner="NDBC" pgm="NDBC Meteorological/Ocean" type="buoy" met="y"/>
  <station id="42035" lat="29.232" lon="-94.413" elev="0" name="GALVESTON,TX -  22 NM East of Galveston, TX" owner="NDBC" pgm="NDBC Meteorological/Ocean" type="buoy" met="y"/>
  <station id="aamc1" lat="37.772" lon="-122.3" elev="3.5" name="9414750 - Alameda, CA" owner="NOS" pgm="NOS/CO-OPS" type="fixed" met="y"/>
  <station id="acxs1" lat="32.559" lon="-80.454" elev="0" name="Bennett&apos;s Point, ACE Basin Reserve, SC" owner="National Estuarine Research Reserve System" pgm="NERRS" type="fixed" met="y"/>
  <station id="kptv2" lat="37.165" lon="-75.988" elev="2.6" name="8632200 - Kiptopeke, VA" owner="NOS" pgm="NOS/CO-OPS" type="fixed" met="y"/>
  <station id="oldb1" lat="30" lon="-80" name="Old" owner="NDBC" type="fixed"/>
  <station id="none1" lat="30" lon="-80" name="Nothing" owner="NDBC" type="fixed"/>
</stations>`;
const NOW = Date.parse("2026-12-08T12:05:00Z");

describe("buoys & coast (v3 Phase 16)", () => {
  it("reads the station list: name (unescaped), owner, type", () => {
    const m = parseStations(XML);
    expect(m.get("acxs1")).toEqual({ name: "Bennett's Point, ACE Basin Reserve, SC", owner: "National Estuarine Research Reserve System", type: "fixed" });
    expect(m.get("42035")?.type).toBe("buoy");
  }); // prettier-ignore

  it("reads the latest readings by column name; MM is missing", () => {
    const o = parseLatest(OBS);
    expect(o).toHaveLength(7);
    expect(o[1]).toEqual({ id: "42035", lat: 29.235, lon: -94.41, time: "2026-12-08T11:40:00.000Z", windDir: 10, windMs: 4, gustMs: 5, airC: 12, seaC: 18.2 });
    expect(o[2]!.windDir).toBeNull();
    expect(parseLatest("not a table")).toEqual([]);
  }); // prettier-ignore

  it("writes MapV3's line in °F and knots", () => {
    expect(compass(0)).toBe("N");
    expect(compass(10)).toBe("N");
    expect(compass(320)).toBe("NW");
    expect(compass(359)).toBe("N");
    expect(summary({ seaC: 18.2, airC: 12, windDir: 10, windMs: 4, gustMs: 5 })).toBe("Sea 65° · air 54° · N 8 kt, gusts 10");
    expect(summary({ seaC: null, airC: 24.3, windDir: 320, windMs: 5, gustMs: 6 })).toBe("Air 76° · NW 10 kt, gusts 12");
    expect(summary({ seaC: 14, airC: 9.4, windDir: null, windMs: 0, gustMs: 0.5 })).toBe("Sea 57° · air 49° · calm");
    expect(summary({ seaC: null, airC: null, windDir: null, windMs: null, gustMs: null })).toBe("");
  }); // prettier-ignore

  it("NOAA stations only, recent readings only, buoy or coast", () => {
    expect(isNoaa("NOS")).toBe(true);
    expect(isNoaa("NWS WFO Juneau, AK (AJK)")).toBe(true);
    expect(isNoaa("SCRIPPS")).toBe(false);
    const g = buoysGeoJson(parseLatest(OBS), parseStations(XML), NOW);
    expect(g.features.map((f) => f.properties.id)).toEqual(["41009", "42035", "AAMC1", "KPTV2"]); // not the partner, the 6-hour-old or the empty one
    expect(g.features[1]).toEqual({ type: "Feature", properties: { id: "42035", name: "GALVESTON,TX -  22 NM East of Galveston, TX", kind: "buoy", owner: "NDBC", time: "2026-12-08T11:40:00.000Z", text: "Sea 65° · air 54° · N 8 kt, gusts 10" }, geometry: { type: "Point", coordinates: [-94.41, 29.235] } });
    expect(g.features[2]!.properties.kind).toBe("coast");
  }); // prettier-ignore
});
