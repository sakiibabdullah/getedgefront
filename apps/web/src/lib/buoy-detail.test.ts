import { describe, expect, it } from "vitest";

import { buoyDetail, detailLines, newestTime } from "./buoy-detail";
import { parseRealtime } from "./sea-breeze";

// Real realtime2 lines, trimmed: buoy 42035 (all values) and the NOS gauge BATN6 (no wind).
const BUOY = `#YY  MM DD hh mm WDIR WSPD GST  WVHT   DPD   APD MWD   PRES  ATMP  WTMP  DEWP  VIS PTDY  TIDE
#yr  mo dy hr mn degT m/s  m/s     m   sec   sec degT   hPa  degC  degC  degC  nmi  hPa    ft
2026 12 09 10 50  20  5.0  6.0   1.3     7   5.1 140 1024.7  12.0  18.1   9.6   MM +0.6    MM
2026 12 09 10 40  20  4.0  5.0    MM    MM    MM  MM 1024.6  12.1    MM   9.5   MM   MM    MM
2026 12 08 12 00  30  3.0  4.0    MM    MM    MM  MM 1022.0  15.0  18.6   MM   MM   MM    MM
2026 12 08 09 00  30  3.0  4.0    MM    MM    MM  MM 1022.0  14.0  18.9   MM   MM   MM    MM
`;
const NOS = `#YY  MM DD hh mm WDIR WSPD GST  WVHT   DPD   APD MWD   PRES  ATMP  WTMP  DEWP  VIS PTDY  TIDE
#yr  mo dy hr mn degT m/s  m/s     m   sec   sec degT   hPa  degC  degC  degC  nmi  hPa    ft
2026 12 09 10 30  MM   MM   MM    MM    MM    MM  MM 1022.9   6.3  11.0    MM   MM -1.2  2.35
`;
const now = Date.parse("2026-12-09T11:00:00Z");

describe("buoy detail (map popup)", () => {
  it("takes each value from its newest reading in the last 3 hours", () => {
    const d = buoyDetail("42035", parseRealtime(BUOY), now);
    expect(d.latest.sea_f).toEqual({ value: 65, time: "2026-12-09T10:50:00.000Z" });
    expect(d.latest.wind?.value).toEqual({ dir: 20, kt: 10, gust_kt: 12 });
    expect(d.latest.waves?.value).toEqual({ ft: 4.3, period_s: 7, dir: 140 });
    expect(d.latest.pressure?.value).toEqual({ hpa: 1024.7, change_3h: 0.6 });
    expect(d.latest.vis_nmi).toBeNull();
    expect(newestTime(d)).toBe("2026-12-09T10:50:00.000Z");
    expect(detailLines(d)).toEqual([
      "Sea 65°F · air 54°F · dew point 49°F",
      "Wind NNE 10 kt, gusts 12",
      "Waves 4.3 ft every 7 s from SE",
      "Pressure 1024.7 hPa, up 0.6 in 3 h",
    ]);
  });
  it("24 hours of temperature, one point an hour, nothing older", () => {
    const d = buoyDetail("42035", parseRealtime(BUOY), now);
    expect(d.series.map((r) => r.time)).toEqual([
      "2026-12-08T12:00:00.000Z",
      "2026-12-09T10:40:00.000Z",
    ]);
  });
  it("a NOS gauge: temperatures and water level, no wind line", () => {
    const d = buoyDetail("BATN6", parseRealtime(NOS), now);
    expect(detailLines(d)).toEqual([
      "Sea 52°F · air 43°F",
      "Pressure 1022.9 hPa, down 1.2 in 3 h",
      "Water level +2.4 ft vs mean lower low water",
    ]);
  });
  it("nothing older than 3 hours", () => {
    const d = buoyDetail("BATN6", parseRealtime(NOS), now + 4 * 3600_000);
    expect(detailLines(d)).toEqual([]);
    expect(newestTime(d)).toBeNull();
  });
});
