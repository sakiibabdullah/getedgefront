import { describe, expect, it } from "vitest";

import {
  addDays,
  climateToday,
  comparison,
  cToFWhole,
  csvCell,
  dayTitle,
  nbmText,
  nbmVsCli,
  recentDays,
  toDayCsv,
  validDay,
  vsCli,
  windowText,
} from "@/lib/history";
import type { HistoryResponse } from "@/lib/premium/types";
import type { DailySummaryRow } from "@/lib/types";

describe("days", () => {
  it("climate today is the LST date", () => {
    expect(climateToday(Date.parse("2026-12-12T05:30:00Z"), -360)).toBe("2026-12-11"); // 11:30 PM CST
    expect(climateToday(Date.parse("2027-07-01T05:30:00Z"), -360)).toBe("2027-06-30"); // 12:30 AM CDT
  });
  it("valid days: real dates up to today", () => {
    expect(validDay("2026-12-08", "2026-12-12")).toBe("2026-12-08");
    expect(validDay("2026-12-13", "2026-12-12")).toBeNull();
    expect(validDay("2026-02-30", "2026-12-12")).toBeNull();
    expect(validDay("12/08/2026", "2026-12-12")).toBeNull();
    expect(validDay(null, "2026-12-12")).toBeNull();
  });
  it("recent days and labels", () => {
    expect(recentDays("2026-12-09")).toEqual(["2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09"]);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(dayTitle("2026-12-08")).toBe("Tuesday, December 8, 2026");
  });
  it("the window in clock time, also in DST", () => {
    expect(windowText("2026-12-08T06:00:00Z", "America/Chicago")).toBe("midnight to midnight CST");
    expect(windowText("2027-07-01T06:00:00Z", "America/Chicago")).toBe("1 AM to 1 AM CDT (midnight to midnight CST)");
  });
}); // prettier-ignore

const cli = (max: number | null) => ({ max_f: max }) as DailySummaryRow;
const brief = (f: number) => ({ temp: { f_rounded: f } }) as HistoryResponse["highest_metar"];

describe("comparisons", () => {
  it("CLI vs the highest hourly METAR (design wording)", () => {
    expect(comparison({ cli: cli(84), highest_metar: brief(83) })).toBe("the CLI high beat the highest hourly METAR by 1°");
    expect(comparison({ cli: cli(84), highest_metar: brief(84) })).toBe("the CLI high matched the highest hourly METAR");
    expect(comparison({ cli: cli(82), highest_metar: brief(84) })).toBe("the highest hourly METAR was 2° above the CLI high");
    expect(comparison({ cli: cli(null), highest_metar: brief(84) })).toBeNull();
  });
  it("forecasts vs the CLI high", () => {
    expect(vsCli(85, 84)).toBe("+1°");
    expect(vsCli(84, 84)).toBe("0°");
    expect(vsCli(83, 84)).toBe("−1°");
    expect(vsCli(83, null)).toBe("—");
    const n = { lo: 84, hi: 85, percent: 31, cycle_time: "", caveat: "" };
    expect(nbmText(n)).toBe("84–85° (31%)");
    expect(nbmVsCli(n, 84)).toBe("in range ✓");
    expect(nbmVsCli(n, 87)).toBe("CLI 2° above");
    expect(nbmText({ ...n, lo: null })).toBe("85° or below (31%)");
  });
}); // prettier-ignore

describe("csv", () => {
  it("NWS rounding of °C to °F in integer maths", () => {
    expect(cToFWhole(29)).toBe(84); // 84.2
    expect(cToFWhole(-17.5)).toBe(1); // 0.5 rounds up
    expect(cToFWhole(null)).toBeNull();
  });
  it("cells and the file", () => {
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvCell(-3)).toBe("-3");
    const h = {
      tz: "America/Chicago",
      metars: [{ observed_at: "2026-12-08T20:53:00Z", report_type: "METAR", superseded: false, temp_c: 28.4, temp: { f_rounded: 83, f_exact: 83.12, precision: "tenths_c" }, dewpt_f: 60, wind_dir_deg: 180, wind_kt: 8, gust_kt: null, raw_text: "METAR KDFW 082053Z 18008KT" }],
      readings: [{ observed_at: "2026-12-08T20:40:00Z", temp: { f_rounded: 84, f_exact: 84.2, precision: "whole_c" }, temp_c: 29, qc_failed: false, dewpt_c: 15, wind_dir_deg: 170, wind_kt: 9, gust_kt: 15, raw_message: null }],
    } as unknown as HistoryResponse;
    expect(toDayCsv(h)).toBe(
      "time_utc,time_local,source,temp_c,temp_f,dewpoint_f,wind_dir,wind_kt,gust_kt,raw\r\n" +
        "2026-12-08T20:40:00Z,2026-12-08 14:40 CST,5-minute,29,84,59,170,9,15,\r\n" +
        "2026-12-08T20:53:00Z,2026-12-08 14:53 CST,METAR,28.4,83,60,180,8,,METAR KDFW 082053Z 18008KT\r\n",
    );
  });
}); // prettier-ignore
