import { describe, expect, it } from "vitest";

import {
  ALLOWED,
  isAllowed,
  sameStations,
  SUGGESTED,
  VENUES_BY_STATION,
  WATCHLIST_MAX,
} from "./rules";

describe("watchlist rules (v4 Part A)", () => {
  it("12 stations at most", () => {
    expect(WATCHLIST_MAX).toBe(12);
  });
  it("settlement and ingested nearby stations are allowed; anything else is not", () => {
    expect(isAllowed("KDFW")).toBe(true);
    expect(isAllowed("KDTO")).toBe(true); // a reviewed neighbour of KDFW
    for (const bad of ["KZZZ", "kdfw", "KDFWX", "", "DROP TABLE"])
      expect(isAllowed(bad)).toBe(false);
    expect(ALLOWED.filter((s) => s.settlement)).toHaveLength(28);
    expect(new Set(ALLOWED.map((s) => s.id)).size).toBe(ALLOWED.length);
  });
  it("suggestions: the 3 stations with the most venues, ties alphabetical", () => {
    expect(SUGGESTED).toHaveLength(3);
    const n = (id: string) => VENUES_BY_STATION[id]!.length;
    const ranked = Object.keys(VENUES_BY_STATION).sort((a, b) => n(b) - n(a) || a.localeCompare(b));
    expect(SUGGESTED).toEqual(ranked.slice(0, 3));
  });
  it("a new order must list exactly the stations already there", () => {
    expect(sameStations(["KDFW", "KMIA"], ["KMIA", "KDFW"])).toBe(true);
    expect(sameStations(["KDFW", "KMIA"], ["KMIA"])).toBe(false);
    expect(sameStations(["KDFW", "KMIA"], ["KMIA", "KMIA"])).toBe(false);
    expect(sameStations(["KDFW", "KMIA"], ["KMIA", "KAUS"])).toBe(false);
  });
});
