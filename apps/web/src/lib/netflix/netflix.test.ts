import { describe, expect, it } from "vitest";

import { createNetflixClient, NfUnavailable } from "./client";
import { type NfDay, type NfRow, NfShapeError, parseDay } from "./types";
import {
  etDate,
  moveOf,
  moveText,
  nextOfficialChart,
  ordinal,
  previousSaved,
  weekFor,
  weekList,
} from "./week";

const row = (o: Partial<NfRow>): NfRow => ({ rank: 1, title_id: 1, title: "A Title", type: "tv", season: null, rank_yesterday: null, is_new: false, days_in_top10: 1, days_at_1: 0, ...o }); // prettier-ignore
const DAY = {
  date: "2026-12-13",
  captured_at: "2026-12-13T15:00:00Z",
  status: "ok",
  tv: [row({})],
  movie: [row({ type: "movie", title_id: 2 })],
};

function fake(responses: (() => Response | Promise<Response>)[]) {
  const calls: string[] = [];
  const logs: string[] = [];
  let i = 0;
  const f = (async (url: string, init: RequestInit) => {
    calls.push(`${url} ${(init.headers as Record<string, string>)["X-Internal-Token"] ?? "-"}`);
    const r = responses[Math.min(i++, responses.length - 1)]!;
    return r();
  }) as unknown as typeof fetch;
  const c = createNetflixClient({ baseUrl: "http://nf.test:8000", token: "tok", fetch: f, now: () => Date.parse("2026-12-13T20:00:00Z"), log: (_l, msg) => logs.push(msg) });
  return { c, calls, logs };
} // prettier-ignore
const ok = (body: unknown) => () => Response.json(body);

describe("Netflix client", () => {
  it("validates, sends the token, caches", async () => {
    const { c, calls } = fake([ok(DAY)]);
    const d = await c.day("2026-12-13");
    expect(d.tv[0]!.title).toBe("A Title");
    await c.day("2026-12-13");
    expect(calls).toEqual(["http://nf.test:8000/api/v1/day/2026-12-13 tok"]); // cached
  });
  it("rejects a response of the wrong shape", async () => {
    const { c, logs } = fake([ok({ ...DAY, tv: [{ rank: "1", title: "x" }] })]);
    await expect(c.day("2026-12-12")).rejects.toEqual(new NfUnavailable("bad response"));
    expect(logs).toContain("netflix response rejected");
    expect(() => parseDay({ ...DAY, status: "maybe" })).toThrow(NfShapeError);
    expect(() => parseDay({ ...DAY, tv: [{ ...row({}), title_id: -3 }] })).toThrow(NfShapeError);
  });
  it("a timeout gives the unavailable state", async () => {
    const timeout = () => Promise.reject(Object.assign(new Error("t"), { name: "TimeoutError" }));
    const { c, calls, logs } = fake([timeout]);
    await expect(c.days()).rejects.toEqual(new NfUnavailable("timeout"));
    expect(calls).toHaveLength(1); // not retried
    expect(logs).toContain("netflix timeout");
  });
  it("401 is logged and shown as unavailable", async () => {
    const { c, logs } = fake([() => new Response("no", { status: 401 })]);
    await expect(c.latest()).rejects.toEqual(new NfUnavailable("unauthorized"));
    expect(logs).toContain("netflix auth refused (401): check NETFLIX_INTERNAL_TOKEN");
  });
  it("one retry on a network error", async () => {
    const down = () => Promise.reject(new TypeError("fetch failed"));
    const { c, calls } = fake([down, ok({ days: [{ date: "2026-12-13", status: "ok" }], latest: "2026-12-13" })]);
    expect((await c.days()).latest).toBe("2026-12-13");
    expect(calls).toHaveLength(2);
    const { c: c2 } = fake([down]);
    await expect(c2.days()).rejects.toEqual(new NfUnavailable("network"));
  });
  it("health needs no token and never throws", async () => {
    const { c, calls } = fake([() => new Response("", { status: 503 })]);
    expect(await c.health()).toBeNull();
    expect(calls).toEqual(["http://nf.test:8000/healthz -"]);
  });
  it("not configured: unavailable, nothing fetched", async () => {
    const c = createNetflixClient({ baseUrl: undefined, token: undefined, fetch: (() => { throw new Error("no"); }) as unknown as typeof fetch }); // prettier-ignore
    await expect(c.latest()).rejects.toEqual(new NfUnavailable("not configured"));
  });
}); // prettier-ignore

describe("the next official chart (ET)", () => {
  const at = (iso: string) => nextOfficialChart(Date.parse(iso));
  it("Monday, Tuesday 00:00 ET and Sunday", () => {
    expect(at("2026-12-14T15:00:00Z")).toEqual({ tuesday: "2026-12-15", daysLeft: 1, weekStart: "2026-12-07", weekEnd: "2026-12-13" }); // Mon
    expect(at("2026-12-15T04:59:00Z")).toMatchObject({ tuesday: "2026-12-15", daysLeft: 1 }); // Mon 11:59 PM ET
    expect(at("2026-12-15T05:00:00Z")).toEqual({ tuesday: "2026-12-22", daysLeft: 7, weekStart: "2026-12-14", weekEnd: "2026-12-20" }); // Tue 00:00 ET
    expect(at("2026-12-13T20:00:00Z")).toEqual({ tuesday: "2026-12-15", daysLeft: 2, weekStart: "2026-12-07", weekEnd: "2026-12-13" }); // Sun
    expect(etDate(Date.parse("2026-12-15T04:59:00Z"))).toBe("2026-12-14");
  });
  it("the week of 'this week so far'", () => {
    const sun = Date.parse("2026-12-13T20:00:00Z");
    expect(weekFor("2026-12-13", sun)).toEqual({ start: "2026-12-07", end: "2026-12-13", through: "2026-12-13" });
    expect(weekFor("2026-12-10", sun)).toEqual({ start: "2026-12-07", end: "2026-12-13", through: "2026-12-10" });
    const mon = Date.parse("2026-12-14T15:00:00Z"); // last week is the one still to be published
    expect(weekFor("2026-12-14", mon)).toEqual({ start: "2026-12-07", end: "2026-12-13", through: "2026-12-13" });
    expect(weekFor("2026-11-20", sun)).toEqual({ start: "2026-11-16", end: "2026-11-22", through: "2026-11-20" });
  });
}); // prettier-ignore

const day = (date: string, status: NfDay["status"], tv: [number, number][], movie: [number, number][] = []): NfDay => ({
  date, captured_at: `${date}T15:00:00Z`, status,
  tv: tv.map(([id, rank]) => row({ title_id: id, rank, title: `T${id}` })),
  movie: movie.map(([id, rank]) => row({ title_id: id, rank, title: `M${id}`, type: "movie" })),
}); // prettier-ignore

describe("this week so far", () => {
  it("top 3 by days at #1, then average rank; M = captured days only", () => {
    const days = [
      day("2026-12-07", "ok", [[1, 1], [2, 2], [3, 3]], [[9, 1]]),
      day("2026-12-08", "failed", []),
      day("2026-12-09", "ok", [[2, 1], [1, 2], [4, 3]], [[9, 1]]),
      day("2026-12-10", "ok", [[1, 1], [4, 2], [2, 4]], [[9, 2]]),
    ];
    const tv = weekList(days, "tv");
    expect(tv.captured).toBe(3); // the failed day doesn't count
    expect(tv.rows.map((r) => [r.title, r.days_at_1, r.avg_rank])).toEqual([["T1", 2, 1.3], ["T2", 1, 2.3], ["T4", 0, 2.5]]);
  });
  it("a partial day counts only for the list it has", () => {
    const days = [day("2026-12-07", "ok", [[1, 1]], [[9, 1]]), day("2026-12-08", "partial", [[1, 1]], [])];
    expect(weekList(days, "tv").captured).toBe(2);
    expect(weekList(days, "movie").captured).toBe(1);
    expect(weekList(days, "movie").rows[0]).toMatchObject({ title: "M9", days_at_1: 1, days_in: 1 });
  });
}); // prettier-ignore

describe("move", () => {
  it("NEW / = / ▲ / ▼ / —", () => {
    expect(moveText(moveOf({ rank: 3, rank_yesterday: null, is_new: true }))).toBe("NEW");
    expect(moveText(moveOf({ rank: 5, rank_yesterday: 5, is_new: false }))).toBe("=");
    expect(moveText(moveOf({ rank: 2, rank_yesterday: 4, is_new: false }))).toBe("▲2");
    expect(moveText(moveOf({ rank: 6, rank_yesterday: 3, is_new: false }))).toBe("▼3");
    expect(moveText(moveOf({ rank: 6, rank_yesterday: null, is_new: false }))).toBe("—");
  });
  it("ordinals and the previous saved day", () => {
    expect([1, 2, 3, 4, 11, 12, 21, 22].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "21st", "22nd"]);
    const list = [{ date: "2026-12-10", status: "ok" as const }, { date: "2026-12-11", status: "failed" as const }, { date: "2026-12-13", status: "ok" as const }];
    expect(previousSaved(list, "2026-12-13")).toBe("2026-12-11");
    expect(previousSaved(list, "2026-12-10")).toBeNull();
  });
}); // prettier-ignore
