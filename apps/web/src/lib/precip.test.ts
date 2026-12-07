import { describe, expect, it } from "vitest";

import { dayBefore, monthTotal } from "./precip";
import type { Amount, PrecipResponse } from "./premium/types";

const amt = (inches: number | null, trace = false): Amount => ({
  inches,
  trace,
  shown: inches === null ? "missing" : trace ? "T" : inches.toFixed(2),
});

function resp(p: { date: string; through: string | null; ours: Amount; today: Amount; missing?: string[] }): PrecipResponse {
  return {
    climate_date: p.date,
    today_metar: { amount: p.today, reports: 3, with_group: 3, last_at: null, source: "" },
    month_precip: { through: p.through, ours: p.ours, days_counted: 0, days_missing: p.missing ?? [], cli: null, matches: null },
  } as unknown as PrecipResponse;
} // prettier-ignore

describe("month to date", () => {
  it("adds today so far to the CLI finals through yesterday", () => {
    expect(monthTotal(resp({ date: "2026-12-07", through: "2026-12-06", ours: amt(1.22), today: amt(0.12) }))).toBe("1.34 in"); // prettier-ignore
  });
  it("is missing while yesterday's final is not in, or a day is missing", () => {
    expect(monthTotal(resp({ date: "2026-12-07", through: "2026-12-05", ours: amt(1.22), today: amt(0.12) }))).toBeNull(); // prettier-ignore
    expect(monthTotal(resp({ date: "2026-12-07", through: null, ours: amt(0), today: amt(0) }))).toBeNull(); // prettier-ignore
    expect(monthTotal(resp({ date: "2026-12-07", through: "2026-12-06", ours: amt(1.0), today: amt(0), missing: ["2026-12-03"] }))).toBeNull(); // prettier-ignore
    expect(monthTotal(resp({ date: "2026-12-07", through: "2026-12-06", ours: amt(1.0), today: amt(null) }))).toBeNull(); // prettier-ignore
  });
  it("on the 1st is today so far; a trace stays T", () => {
    expect(monthTotal(resp({ date: "2026-12-01", through: "2026-11-30", ours: amt(3.1), today: amt(0.05) }))).toBe("0.05 in"); // prettier-ignore
    expect(monthTotal(resp({ date: "2026-12-07", through: "2026-12-06", ours: amt(0, true), today: amt(0) }))).toBe("T"); // prettier-ignore
  });
  it("steps back across months", () => {
    expect(dayBefore("2026-03-01")).toBe("2026-02-28");
    expect(dayBefore("2027-01-01")).toBe("2026-12-31");
  });
});
