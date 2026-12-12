import { describe, expect, it } from "vitest";

import ref from "./__fixtures__/sun-reference.json";
import { durationText, localDate, sunDay, sunElevation } from "./sun";

const MIN = 60_000;
const TZ: Record<string, string> = { KMIA: "America/New_York", KSEA: "America/Los_Angeles", KDFW: "America/Chicago", KBOS: "America/New_York" }; // prettier-ignore

describe("sun times vs NOAA's calculator and USNO (4 stations × solstice, equinox, DST day)", () => {
  for (const c of ref.cases) {
    const [y, m, d] = c.date.split("-").map(Number) as [number, number, number];
    const s = sunDay(c.lat, c.lon, y, m, d);
    it(`${c.station} ${c.date}`, () => {
      expect(Math.abs(s.sunrise! - Date.parse(c.noaa.sunrise))).toBeLessThanOrEqual(MIN);
      expect(Math.abs(s.sunset! - Date.parse(c.noaa.sunset))).toBeLessThanOrEqual(MIN);
      expect(Math.abs(s.solarNoon - Date.parse(c.noaa.solar_noon))).toBeLessThanOrEqual(MIN);
      expect(Math.abs(s.peakElevation - c.noaa.peak_elevation)).toBeLessThanOrEqual(0.2);
      const at18 = Date.parse(`${c.date}T18:00:00Z`);
      expect(
        Math.abs(sunElevation(c.lat, c.lon, at18) - c.noaa.elevation_at_1800z),
      ).toBeLessThanOrEqual(0.2);
      // civil twilight against USNO (whole minutes, so up to 30 s of rounding)
      expect(Math.abs(s.civilDawn! - Date.parse(c.usno.civil_dawn))).toBeLessThanOrEqual(MIN);
      expect(Math.abs(s.civilDusk! - Date.parse(c.usno.civil_dusk))).toBeLessThanOrEqual(MIN);
      expect(s.civilDawn!).toBeLessThan(s.sunrise!);
      expect(s.sunset!).toBeLessThan(s.civilDusk!);
    });
  }
  it("a western sunset after 00:00 UTC stays on its local day", () => {
    const s = sunDay(47.4447, -122.3144, 2026, 12, 21); // KSEA
    expect(new Date(s.sunset!).toISOString().slice(0, 10)).toBe("2026-12-22"); // UTC date
    expect(localDate(TZ.KSEA!, s.sunset!)).toEqual([2026, 12, 21]); // local date
  });
  it("on the DST start day local clock times move an hour, UTC times don't jump", () => {
    const before = sunDay(25.7906, -80.3164, 2027, 3, 13);
    const after = sunDay(25.7906, -80.3164, 2027, 3, 14);
    expect(Math.abs(after.sunrise! - before.sunrise! - 86_400_000)).toBeLessThan(2 * MIN);
    const clock = (ms: number) => new Intl.DateTimeFormat("en-US", { timeZone: TZ.KMIA, hour: "numeric", minute: "2-digit" }).format(new Date(ms)); // prettier-ignore
    expect(clock(before.sunrise!)).toMatch(/^6:\d\d AM$/); // EST
    expect(clock(after.sunrise!)).toMatch(/^7:\d\d AM$/); // EDT
  });
  it("durations", () => {
    expect(durationText(3 * 3600e3 + 34 * MIN)).toBe("3 h 34 min");
    expect(durationText(42 * MIN)).toBe("42 min");
    expect(durationText(-5)).toBe("0 min");
  });
});
