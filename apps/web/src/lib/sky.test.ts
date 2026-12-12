import { describe, expect, it } from "vitest";

import type { SkyResponse } from "@/lib/premium/types";
import { climateDay, hourRange, pctAlpha, summary, sunLine, sunNow } from "@/lib/sky";

const MIA = { lat: 25.7881, lon: -80.3169, tz: "America/New_York", off: -300 };

describe("climateDay", () => {
  it("runs local standard midnight to midnight, also in DST", () => {
    const winter = climateDay(Date.parse("2026-12-12T03:00:00Z"), -300); // 10 PM EST Dec 11
    expect(new Date(winter.start).toISOString()).toBe("2026-12-11T05:00:00.000Z");
    expect(winter.ymd).toEqual([2026, 12, 11]);
    const summer = climateDay(Date.parse("2027-07-01T04:30:00Z"), -300); // 12:30 AM EDT = 11:30 PM EST
    expect(summer.ymd).toEqual([2027, 6, 30]);
    expect(summer.end - summer.start).toBe(86_400_000);
  });
});

describe("sun line", () => {
  it("counts the daylight left and says when the sun has set", () => {
    const noon = sunNow(MIA.lat, MIA.lon, Date.parse("2026-12-21T17:00:00Z"), MIA.off);
    expect(noon.phase).toBe("day");
    expect(sunLine(noon, MIA.tz)).toMatch(/^☀ 7:0\d AM – 5:3\d PM · 5 h 3\d min daylight left$/);
    const late = sunNow(MIA.lat, MIA.lon, Date.parse("2026-12-22T01:00:00Z"), MIA.off);
    expect(sunLine(late, MIA.tz)).toMatch(/sun has set$/);
    const early = sunNow(MIA.lat, MIA.lon, Date.parse("2026-12-21T10:00:00Z"), MIA.off);
    expect(early.phase).toBe("before");
    expect(sunLine(early, MIA.tz)).toMatch(/10 h 3\d min of daylight today$/);
  });
});

describe("helpers", () => {
  it("hourRange shares the AM/PM when it can", () => {
    const base = Date.parse("2026-12-11T05:00:00Z");
    expect(hourRange(base + 12 * 3600e3, base + 15 * 3600e3, MIA.tz)).toBe("12–3 PM");
    expect(hourRange(base + 11 * 3600e3, base + 14 * 3600e3, MIA.tz)).toBe("11 AM–2 PM");
  });
  it("pctAlpha follows the design ramp", () => {
    expect(pctAlpha(10)).toBe(0.18);
    expect(pctAlpha(60)).toBe(0.55);
  });
});

const sky: SkyResponse = {
  generated_at: "2026-12-11T18:57:00Z",
  station_id: "KMIA",
  climate_day_start: "2026-12-11T05:00:00Z",
  climate_day_end: "2026-12-12T05:00:00Z",
  sky_now: { cover: "FEW", group: "FEW025", observed_at: "2026-12-11T18:53:00Z", report_type: "METAR" },
  hours: [],
  observed_temps: [
    { observed_at: "2026-12-11T17:53:00Z", temp: { c: 28.9, f_exact: 84.02, f_rounded: 84, f_possible: [84], precision: "tenths_c", source: "metar_tgroup", observed_at: "2026-12-11T17:53:00Z" } },
    { observed_at: "2026-12-11T18:53:00Z", temp: { c: 28.3, f_exact: 82.94, f_rounded: 83, f_possible: [83], precision: "tenths_c", source: "metar_tgroup", observed_at: "2026-12-11T18:53:00Z" } },
  ],
  nbm_rest_of_day: { min_pct: 30, max_pct: 60, peak_at: "2026-12-11T21:00:00Z" },
  nbm_cycle: "2026-12-11T17:00:00Z",
  usual_high: { month: 12, start_minute: 720, end_minute: 900, days: 300, first_year: 2016, last_year: 2025, source: "IEM" },
  source: "",
}; // prettier-ignore

describe("summary", () => {
  const s = sunNow(MIA.lat, MIA.lon, Date.parse("2026-12-11T18:57:00Z"), MIA.off);
  it("free: sun only, no sky words", () => {
    const text = summary("KMIA", s, MIA.tz, null);
    expect(text).toMatch(/daylight left, sunset 5:3\d PM\. Sun times: NOAA solar calculation\.$/);
    expect(text).not.toMatch(/FEW|NBM|METAR|cloud/);
  });
  it("premium: sky now, NBM range, highest METAR, usual high", () => {
    const text = summary("KMIA", s, MIA.tz, sky);
    expect(text).toContain("Sky few clouds at the 1:53 PM METAR (FEW025).");
    expect(text).toContain("NBM shows 30–60% cloud for the rest of the day, most at 4:00 PM.");
    expect(text).toContain("Highest METAR so far 84° at 12:53 PM.");
    expect(text).toContain("KMIA usually reaches its high 12–3 PM in December (2016–2025).");
    expect(text).toMatch(/sky: METAR and NBM\.$/);
  });
});
