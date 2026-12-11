import { describe, expect, it } from "vitest";

import {
  buildSeaBreeze,
  type CoastalStation,
  fetchOf,
  ownerLabel,
  parseRealtime,
  shareFor,
  waterSectors,
} from "./sea-breeze";

// The first lines of a real realtime2 file (BATN6, The Battery, 2026-12-08), trimmed.
const BATN6 = `#YY  MM DD hh mm WDIR WSPD GST  WVHT   DPD   APD MWD   PRES  ATMP  WTMP  DEWP  VIS PTDY  TIDE
#yr  mo dy hr mn degT m/s  m/s     m   sec   sec degT   hPa  degC  degC  degC  nmi  hPa    ft
2026 12 08 14 30  MM   MM   MM    MM    MM    MM  MM 1022.9   6.3  11.0    MM   MM   MM    MM
2026 12 08 14 24 230  4.0  6.0    MM    MM    MM  MM 1022.8   6.3    MM    MM   MM   MM    MM
2026 12 08 08 00 200  2.0  3.0    MM    MM    MM  MM 1022.8   5.0  10.0    MM   MM   MM    MM
`;

// 36 steps: water from 90° to 180° (E to S), land elsewhere.
const SHARE = Array.from({ length: 36 }, (_, k) => (k >= 9 && k <= 18 ? 80 : k === 8 ? 30 : 0));
const CFG: CoastalStation = {
  kind: "sea",
  lat: 40.7,
  lon: -74,
  water: { id: "BATN6", name: "8518750 - The Battery, NY", owner: "NOS", lat: 40.7, lon: -74.01, km: 10, bearing: 200, why: "" }, // prettier-ignore
  buoy: null,
  water_share: SHARE,
};
const META = { upwind_km: 50, step_deg: 10, coastline: "Natural Earth" };

describe("parseRealtime", () => {
  it("reads rows oldest first, MM as null", () => {
    const rows = parseRealtime(BATN6);
    expect(rows.map((r) => r.time)).toEqual([
      "2026-12-08T08:00:00.000Z",
      "2026-12-08T14:24:00.000Z",
      "2026-12-08T14:30:00.000Z",
    ]);
    expect(rows[2]).toMatchObject({ windDir: null, windMs: null, airC: 6.3, seaC: 11 });
    expect(rows[1]).toMatchObject({ windDir: 230, windMs: 4, gustMs: 6, seaC: null });
  });
  it("returns nothing for a page that isn't a table", () => {
    expect(parseRealtime("<html>not found</html>")).toEqual([]);
  });
});

describe("water share", () => {
  it("looks up the nearest 10° step; calm and variable wind have none", () => {
    expect(shareFor(SHARE, 134, 8)).toBe(80);
    expect(shareFor(SHARE, 84, 8)).toBe(30);
    expect(shareFor(SHARE, 356, 8)).toBe(0);
    expect(shareFor(SHARE, 120, 0)).toBeNull();
    expect(shareFor(SHARE, null, 5)).toBeNull();
  });
  it("labels water, partly and land", () => {
    expect([fetchOf(50), fetchOf(49), fetchOf(25), fetchOf(24), fetchOf(null)]).toEqual(["water", "partly", "partly", "land", null]); // prettier-ignore
  });
  it("names the water directions, wrapping past north", () => {
    expect(waterSectors(SHARE)).toBe("E–S");
    const wrap = SHARE.map((_, k) => (k >= 34 || k <= 2 ? 60 : k === 18 ? 70 : 0));
    expect(waterSectors(wrap)).toBe("S, NNW–NNE");
    expect(waterSectors(SHARE.map(() => 0))).toBe("");
    expect(waterSectors(SHARE.map((_, k) => (k === 22 || k === 23 ? 60 : 0)))).toBe("SW");
  });
});

it("names the owner as NOAA's office", () => {
  expect(["NOS", "NDBC", "NOAA NOS PORTS", "NWS WFO Chicago, IL (LOT)"].map(ownerLabel)).toEqual(["NOAA NOS", "NOAA NDBC", "NOAA NOS PORTS", "NOAA NWS"]); // prettier-ignore
});

describe("buildSeaBreeze", () => {
  const now = Date.parse("2026-12-08T14:40:00Z");
  const wind = [
    { time: "2026-12-07T13:00:00Z", dir: 300, kt: 5, gust: null, tempF: 40 }, // > 24 h ago
    { time: "2026-12-08T12:00:00Z", dir: 300, kt: 6, gust: null, tempF: 44 },
    { time: "2026-12-08T14:35:00Z", dir: 140, kt: 9, gust: 15, tempF: 52 },
  ];
  it("takes each water value from its newest reading in the last 3 hours", () => {
    const r = buildSeaBreeze("KNYC", CFG, META, parseRealtime(BATN6), wind, "METAR", now);
    expect(r.water).toMatchObject({ sea_f: 52, sea_at: "2026-12-08T14:30:00.000Z", air_f: 43, wind_dir: 230, wind_kt: 8, gust_kt: 12, compass: "SSW", measures_sea: true }); // prettier-ignore
    expect(r.now).toMatchObject({ dir: 140, kt: 9, temp_f: 52, share: 80 });
    expect(r.wind.map((x) => x.share)).toEqual([0, 80]);
    expect(r.sources.water).toBe("NOAA National Data Buoy Center, station BATN6 (NOAA NOS)");
  });
  it("shows no water reading older than 3 hours and no stale 'now'", () => {
    const later = now + 4 * 3600_000;
    const r = buildSeaBreeze("KNYC", CFG, META, parseRealtime(BATN6), wind, "METAR", later);
    expect(r.water.sea_f).toBeNull();
    expect(r.water.wind_kt).toBeNull();
    expect(r.now).toBeNull();
  });
});
