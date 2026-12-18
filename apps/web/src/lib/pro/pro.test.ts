import { describe, expect, it } from "vitest";

import { planOf, type Entitlement } from "@/lib/billing/entitlement";

import { cell, DATASETS, toCsv } from "./csv";
import { proApiEnabled } from "./flag";
import { generateKey, hashKey, KEY_PATTERN, keyFromRequest, keyPrefix } from "./keys";
import { monthStart, monthsBack, secondsToNextDay, secondsToNextMonth, utcDay } from "./limits";
import { ENDPOINTS, envelope, resolve, stripVenues } from "./routes";

describe("API keys (v3 Phase 17 part 2)", () => {
  it("efk_ + 40 base62 characters, all different, hash and prefix", () => {
    const keys = new Set(Array.from({ length: 200 }, () => generateKey()));
    expect(keys.size).toBe(200);
    for (const k of keys) expect(k).toMatch(KEY_PATTERN);
    const k = [...keys][0]!;
    expect(hashKey(k)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashKey(k)).not.toContain(k.slice(4));
    expect(keyPrefix(k)).toBe(k.slice(0, 12));
  });
  it("only `Authorization: Bearer efk_…` is read", () => {
    const k = generateKey();
    const req = (h: Record<string, string>) => new Request("http://x/api/pro/v1/stations", { headers: h });
    expect(keyFromRequest(req({ authorization: `Bearer ${k}` }))).toBe(k);
    expect(keyFromRequest(req({ authorization: `bearer ${k}` }))).toBe(k);
    expect(keyFromRequest(req({ authorization: k }))).toBeNull();
    expect(keyFromRequest(req({ authorization: "Bearer efk_short" }))).toBeNull();
    expect(keyFromRequest(req({ "x-api-key": k }))).toBeNull();
  }); // prettier-ignore
});

describe("limits: UTC days and months", () => {
  const now = new Date("2027-01-31T23:59:30Z");
  it("day, month start, last month, seconds to the next day and month", () => {
    expect(utcDay(now)).toBe("2027-01-31");
    expect(monthStart(now)).toBe("2027-01-01");
    expect(monthsBack(now, 1)).toBe("2026-12-01");
    expect(secondsToNextDay(now)).toBe(30);
    expect(secondsToNextMonth(now)).toBe(30);
    expect(secondsToNextMonth(new Date("2027-02-01T00:00:00Z"))).toBe(28 * 86400);
  });
});

describe("Pro + API routes", () => {
  const q = (s = "") => new URLSearchParams(s);
  it("maps paths to the upstream with validated parameters and defaults", () => {
    expect(resolve(["stations"], q())).toMatchObject({ ok: true, base: "public", upstreamUrl: "/stations" });
    expect(resolve(["stations", "kdfw", "metars"], q("hours=168"))).toMatchObject({ ok: true, base: "internal", upstreamUrl: "/stations/KDFW/metars-history?hours=168" });
    expect(resolve(["stations", "KDFW", "five-minute"], q())).toMatchObject({ upstreamUrl: "/stations/KDFW/hf-history?hours=24" });
    expect(resolve(["stations", "KDFW", "models"], q("var=wind&span=48h&venue=kalshi"))).toMatchObject({ upstreamUrl: "/stations/KDFW/models?var=wind&span=48h" });
    expect(resolve(["stations", "KDFW", "daily-history"], q("days=90"))).toMatchObject({ upstreamUrl: "/stations/KDFW/daily-history?days=90" });
  }); // prettier-ignore
  it("refuses unknown paths, stations and out-of-range values", () => {
    expect(resolve(["nope"], q())).toEqual({ ok: false, status: 404, error: "not_found" });
    expect(resolve(["stations", "KZZZ", "current"], q())).toEqual({ ok: false, status: 404, error: "unknown_station" });
    expect(resolve(["stations", "KDFW", "metars"], q("hours=169"))).toEqual({ ok: false, status: 400, error: "bad_hours" });
    expect(resolve(["stations", "KDFW", "metars"], q("hours=1.5"))).toMatchObject({ status: 400 });
    expect(resolve(["stations", "KDFW", "models"], q("var=snow"))).toEqual({ ok: false, status: 400, error: "bad_var" });
  }); // prettier-ignore
  it("never serves venue or market fields, at any depth", () => {
    const data = { id: "KDFW", venues: [{ venue: "kalshi" }], venues_verified: true, rows: [{ t: 1, polymarket_slug: "x", nested: { kalshi_ticker: "y", ok: 2 } }] };
    expect(stripVenues(data)).toEqual({ id: "KDFW", rows: [{ t: 1, nested: { ok: 2 } }] });
  }); // prettier-ignore
  it("every response names its sources; model data carries the ECMWF CC BY 4.0 credit", () => {
    for (const e of ENDPOINTS) expect(envelope(e, {}).sources.length).toBeGreaterThan(0);
    const models = envelope(ENDPOINTS.find((e) => e.pattern === "stations/:id/models")!, { a: 1 });
    expect(models.api_version).toBe("v1");
    expect(models.sources.map((s) => s.credit).join(" ")).toContain("Creative Commons Attribution 4.0 (CC BY 4.0)");
    const five = envelope(ENDPOINTS.find((e) => e.pattern === "stations/:id/five-minute")!, {});
    expect(five.sources[0]).toMatchObject({ name: "NOAA MADIS" });
    expect(five.sources[0]!.credit).toContain("Not official METAR reports");
  }); // prettier-ignore
});

describe("CSV downloads", () => {
  it("escapes quotes, commas, new lines and spreadsheet formulas", () => {
    expect(cell(null)).toBe("");
    expect(cell(-3)).toBe("-3"); // numbers stay numbers
    expect(cell('a "b", c')).toBe('"a ""b"", c"');
    expect(cell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(cell("-RA")).toBe("'-RA");
    expect(cell("line\nbreak")).toBe('"line\nbreak"');
  });
  it("one # line (station, data, time, sources), a header row, CRLF rows", () => {
    const csv = toCsv(DATASETS.metars!, { reports: [{ observed_at: "2027-01-01T00:53:00Z", report_type: "METAR", temp_c: -1.1, temp_f: 30, raw_text: "KDFW 010053Z 18012KT 10SM CLR M01/M07 A3007" }] }, { stationId: "KDFW", params: new URLSearchParams("hours=168"), generatedAt: new Date("2027-01-01T01:00:00Z") });
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe("# Soraventiq export: KDFW, METAR and SPECI reports, last 168 hours, newest first. Generated 2027-01-01T01:00:00.000Z. Sources: NOAA Aviation Weather Center (U.S. government data, public domain).");
    expect(lines[1]!.split(",").slice(0, 4)).toEqual(["observed_at", "report_type", "temp_c", "temp_f"]);
    expect(lines[2]).toMatch(/^2027-01-01T00:53:00Z,METAR,-1.1,30,/);
    expect(lines[2]).toMatch(/,KDFW 010053Z 18012KT 10SM CLR M01\/M07 A3007$/);
    expect(lines.at(-1)).toBe("");
  }); // prettier-ignore
  it("daily summaries write a trace as T", () => {
    const csv = toCsv(DATASETS["daily-summaries"]!, { rows: [{ covers: { date: "2027-01-01", kind: "final" }, product: "CLI", status: "ok", precip_in: 0, precip_trace: true }] }, { stationId: "KDFW", params: new URLSearchParams("days=90"), generatedAt: new Date() });
    expect(csv.split("\r\n")[2]).toMatch(/^2027-01-01,CLI,ok,final,,,,,T,/);
  }); // prettier-ignore
});

describe("plan: Pro + API by product or price", () => {
  const ent = (priceId: string, productId?: string | null): Entitlement => ({
    tier: "premium", state: "active", premiumUntil: null,
    subscription: { id: "s", status: "active", priceId, productId, currentPeriodEnd: null, cancelAtPeriodEnd: false, cancelAt: null, trialEnd: null, canceledAt: null, endedAt: null, latestInvoiceStatus: null },
  }); // prettier-ignore
  const pro = { priceId: "price_pro", productId: "prod_pro" };
  it("Pro price or any price of the Pro product → pro; else premium; free stays free", () => {
    expect(planOf(ent("price_pro"), pro)).toBe("pro");
    expect(planOf(ent("price_old_pro", "prod_pro"), pro)).toBe("pro");
    expect(planOf(ent("price_monthly", "prod_premium"), pro)).toBe("premium");
    expect(planOf(ent("price_monthly", null), { priceId: null, productId: null })).toBe("premium");
    expect(
      planOf({ tier: "free", state: "free", subscription: null, premiumUntil: null }, pro),
    ).toBe("free");
  });
});

describe("Pro + API is parked by default (owner, 2026-12-07)", () => {
  it("on only with PRO_API_ENABLED=true", () => {
    expect(proApiEnabled({})).toBe(false);
    expect(proApiEnabled({ PRO_API_ENABLED: "1" })).toBe(false);
    expect(proApiEnabled({ PRO_API_ENABLED: "true" })).toBe(true);
  });
});
