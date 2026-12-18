import AxeBuilder from "@axe-core/playwright";
import { expect, type APIRequestContext, type Page, test } from "@playwright/test";

import registry from "../src/generated/stations.json" with { type: "json" };

import {
  blockOpenFreeMap,
  isPhone,
  recordRequests,
  setBilling,
  userIdFor,
  userIn,
  watchlistRows,
  type BillingCase,
} from "./premium-helpers";

// v2 Phase 10: Premium UI, gating, leak tests and the live map. Needs the web server and API on a
// database seeded with `python -m edgefront_core.e2e_seed` (5-minute data with a stale station,
// a QC spike and two stations outside the feed) and DATABASE_URL pointing at it, plus the email
// outbox for sign-up. OpenFreeMap is blocked in every test: the map must work without it.
test.skip(!process.env.E2E_EMAIL_OUTBOX || !process.env.DATABASE_URL, "needs E2E_EMAIL_OUTBOX and DATABASE_URL"); // prettier-ignore

const NOTE = "This station isn't in the 5-minute feed. Values are from the hourly METAR.";
const TOTAL = registry.stations.length;
const IN_FEED = registry.stations.filter((s) => s.fiveMinute !== false).length;

const PREMIUM_ROUTES = [
  "/api/premium/map",
  "/api/premium/stations/KDFW/hf-current",
  "/api/premium/stations/KDFW/hf?hours=6",
  "/api/premium/stations/KDFW/hf?hours=24",
  // v3 Phase 12
  "/api/premium/stations/KDFW/nearby",
  "/api/premium/map/nearby?bbox=-97.6,32.6,-96.6,33.4",
  // v3 Phase 13
  "/api/premium/stations/KDFW/climate",
  "/api/premium/stations/KDFW/climate?range=12m",
  // v3 Phase 14
  "/api/premium/stations/KDFW/forecast/ranges",
  "/api/premium/stations/KDFW/forecast/accuracy",
  "/api/premium/stations/KDFW/forecast/rise",
  "/api/premium/stations/KDFW/forecast/evolution",
  // v3 Phase 15
  "/api/premium/stations/KDFW/precip",
  // v4 Part A: the watchlist (the list, and the station page star's ids)
  "/api/premium/watchlist",
  "/api/premium/watchlist?only=ids",
  // v4 Part C: the History tab (one climate day)
  `/api/premium/stations/KDFW/history?date=${new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10)}`,
  // v4 Part B: sun & sky (METAR cover, NBM hourly sky and temperature, usual-high band)
  "/api/premium/stations/KDFW/sky",
  // station tabs: the Overview's "At a glance" tiles (one call)
  "/api/premium/stations/KDFW/glance",
  "/api/premium/stations/KLAX/glance",
  // v3 Phase 16 page: the satellite loop (frame times, and one infrared frame from 30 minutes ago)
  "/api/premium/stations/KDFW/clouds",
  `/api/premium/stations/KDFW/clouds/frame?t=${new Date(Date.now() - 1_800_000).toISOString().slice(0, 19)}Z&kind=ir`,
  // v3 Phase 16 page: the sea-breeze panel (coastal stations only)
  "/api/premium/stations/KLAX/sea-breeze",
  // v3 Phase 15 live map: the radar layer (newest time, and the picture of a view)
  "/api/premium/map/radar",
  `/api/premium/map/radar/image?bbox=-100,30,-95,35&w=400&h=300&t=${new Date(Date.now() - 600_000).toISOString().slice(0, 19)}Z`,
  // v3 Phase 16 live map: the buoys & coast layer (NDBC latest readings as GeoJSON)
  "/api/premium/map/buoys",
  // the map's station popup: everything one NOAA buoy reported (its own NDBC file)
  "/api/premium/map/buoys/42035",
  // v3 Phase 16 live map: the fronts layer (WPC surface analysis as GeoJSON)
  "/api/premium/map/fronts",
  // v3 Phase 16 live map: the clouds layer (newest time, and the picture of a view)
  "/api/premium/map/clouds",
  `/api/premium/map/clouds/image?bbox=-100,30,-95,35&w=400&h=300&t=${new Date(Date.now() - 600_000).toISOString().slice(0, 19)}Z`,
  // v3 Phase 15 page: the radar loop (frame times, and one frame from 10 minutes ago)
  "/api/premium/stations/KDFW/radar",
  `/api/premium/stations/KDFW/radar/frame?t=${new Date(Date.now() - 600_000).toISOString().slice(0, 19)}Z`,
];

/** Premium routes whose data comes straight from NOAA (nowCOAST, WPC, NDBC), not our API. */
const NOAA_ROUTE = /\/(radar|clouds|fronts|buoys)(\/|\?|$)/;

/** Strings that only appear in 5-minute data (never in the free METAR rendering). */
// ("hfmetar" alone is allowed: the public /status block of the status strip is named so.)
const PREMIUM_MARKERS = [
  '"source":"hfmetar"', "hf_latest", "hf_so_far", "5-MIN", "· reading ",
  // v3 Phase 12: nearby values and the upwind notice
  "change_30", "no_recent_reading", "upwind of", "dropped", "nearby-sketch",
  // v4.1 Nearby detail: decoded reports, events, series, raw METARs of the neighbours
  "nearby-events", "nearby-chart", "Latest report (raw)", "What changed in the last 3 hours", "Light rain began",
  "20012G24KT", '"series"', '"events"', "pressure_change_3h",
]; // prettier-ignore

async function expect403(request: APIRequestContext) {
  for (const r of PREMIUM_ROUTES) {
    const res = await request.get(r);
    expect(res.status(), r).toBe(403);
    expect(res.headers()["cache-control"]).toBe("private, no-store");
    expect(await res.json()).toEqual({ error: "premium_required" });
  }
}

/** The server HTML and the RSC payload of the public pages never contain 5-minute values. */
async function expectNoPremiumInHtml(request: APIRequestContext) {
  // every station tab (owner 2026-12-09), for an inland and a coastal station
  const tabs = ["", "/observations", "/forecasts", "/nearby", "/climate", "/rain", "/satellite"];
  for (const path of [
    "/",
    ...tabs.map((t) => `/station/KDFW${t}`),
    ...tabs.map((t) => `/station/KSEA${t}`),
    "/map",
  ]) {
    for (const headers of [{}, { RSC: "1" }] as Record<string, string>[]) {
      const body = await (await request.get(path, { headers })).text();
      for (const m of PREMIUM_MARKERS) expect(body, `${path} ${JSON.stringify(headers)} has ${m}`).not.toContain(m); // prettier-ignore
    }
  }
}

async function visitPublicPages(page: Page) {
  await page.goto("/station/KDFW");
  await expect(page.getByRole("heading", { name: "Current temperature" })).toBeVisible();
  await toTab(page, "observations");
  await page.getByRole("heading", { name: "Observed conditions" }).scrollIntoViewIfNeeded();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Settlement stations" })).toBeVisible();
  await page.goto("/map");
  await expect(page.getByTestId("map-teaser")).toBeVisible();
  await page.waitForTimeout(1500);
}

/** Station tabs (owner 2026-12-09): open a tab of the station the page is on (no-op if open). */
async function toTab(page: Page, slug: string) {
  const m = /\/station\/(K[A-Z0-9]{3})/.exec(page.url());
  if (!m) throw new Error(`not on a station page: ${page.url()}`);
  if (new URL(page.url()).pathname === `/station/${m[1]}/${slug}`) return;
  await page.goto(`/station/${m[1]}/${slug}`);
}

async function axe(page: Page, label: string) {
  // Sections below the fold use content-visibility:auto (Phase 6 B1): until scrolled to, they are
  // not laid out and axe would measure their text against whatever lies underneath (the footer).
  await page.addStyleTag({ content: ".below-fold { content-visibility: visible !important; }" });
  const res = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  const bad = res.violations.map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target.join(" ")} ${n.html.slice(0, 120)} ${(n.failureSummary ?? "").slice(0, 160)}`).slice(0, 3).join(" | ")}`); // prettier-ignore
  expect(bad, `axe ${label}`).toEqual([]);
}

test.describe("gating and leaks", () => {
  test("signed out: 403 everywhere, no 5-minute values in HTML/RSC, no Premium or map requests", async ({ page, request }) => {
    await expect403(request);
    await expectNoPremiumInHtml(request);
    const urls = recordRequests(page);
    await visitPublicPages(page);
    expect(urls.filter((u) => u.includes("/api/premium/") || u.includes("openfreemap") || u.includes("/vendor/maplibre"))).toEqual([]);
    await page.goto("/station/KDFW/observations");
    const locked = page.getByRole("button", { name: /5-minute · Premium/ });
    await locked.scrollIntoViewIfNeeded();
    await expect(locked).toHaveAttribute("aria-disabled", "true");
    await expect(page.locator("#chart-teaser")).toContainText("5-minute readings catch peaks and dips between hourly reports.");
    await expect(page.locator("#chart-teaser").getByRole("link", { name: "Start 7-day free trial" })).toHaveAttribute("href", "/signin?mode=signup&next=%2Fpricing");
  }); // prettier-ignore

  for (const state of ["free", "expired"] as BillingCase[]) {
    test(`${state}: 403, no Premium requests, METAR cards and the teaser`, async ({
      page,
    }, info) => {
      await userIn(page, info, state);
      await expect403(page.request);
      await expectNoPremiumInHtml(page.request);
      const urls = recordRequests(page);
      await visitPublicPages(page);
      expect(urls.filter((u) => u.includes("/api/premium/") || u.includes("openfreemap") || u.includes("/vendor/maplibre"))).toEqual([]); // prettier-ignore
      await page.goto("/station/KDFW");
      await expect(page.getByTestId("premium-now")).toHaveCount(0);
      await expect(page.getByText("METAR", { exact: true }).first()).toBeVisible();
      if (!isPhone(page)) {
        await expect(page.getByRole("navigation", { name: "Main" }).getByTestId("pro-pill")).toHaveAttribute("data-state", "locked"); // prettier-ignore
      }
    });
  }

  test("Premium: the same HTML as everyone (values only arrive after load)", async ({
    page,
  }, info) => {
    await userIn(page, info, "trialing");
    await expectNoPremiumInHtml(page.request);
    for (const r of PREMIUM_ROUTES) {
      const res = await page.request.get(r);
      // Routes that fetch from NOAA may honestly answer "upstream unavailable" when NOAA is slow
      // or down (a CI run saw tgftp time out); what matters here is that Premium is never refused.
      if (NOAA_ROUTE.test(r) && res.status() === 502) {
        expect(await res.json(), r).toEqual({ error: "upstream_unavailable" });
      } else {
        expect(res.status(), r).toBe(200);
      }
      expect(res.headers()["cache-control"]).toBe("private, no-store");
    }
    expect((await page.request.get("/api/premium/stations/KDFW/hf?hours=5")).status()).toBe(400);
    expect((await page.request.get("/api/premium/stations/KZZZ/hf-current")).status()).toBe(400);
  });
});

test.describe("station page, Premium", () => {
  test("5-MIN cards with the B9 lines, METAR comparison, QC exclusion, info button, chart", async ({ page }, info) => {
    await userIn(page, info, "trialing");
    await page.goto("/station/KDFW");
    const now = page.getByTestId("premium-now");
    await expect(now).toBeVisible();
    await expect(now.getByText("5-MIN", { exact: true })).toHaveCount(3);
    await expect(now).toContainText("Premium · 5-minute ASOS data via NOAA MADIS · latest");
    await expect(now).toContainText(/°F unrounded · \d+ °C · reading \d+/);
    await expect(now).toContainText(/Observed \d\d:\d\dZ/);
    await expect(now).toContainText(/Hourly METAR at \d\d:\d\dZ: \d+° \(\d+\.\d\d °F\)/);
    // The seed's METARs are at :53, up to the seed time. Early in KDFW's climate day (midnight
    // standard time, UTC-6; 90 min covers the seed running before the tests) there may be none yet,
    // and the card says so; at any other time there must be one.
    const lstMinutes = (new Date().getUTCHours() * 60 + new Date().getUTCMinutes() - 360 + 1440) % 1440; // prettier-ignore
    await expect(now).toContainText(lstMinutes < 90 ? /Highest hourly METAR: (\d+° \(\d+\.\d\d °F\) at|none yet today)/ : /Highest hourly METAR: \d+° \(\d+\.\d\d °F\) at/); // prettier-ignore
    await expect(now).toContainText("1 reading excluded (QC)");
    await expect(now).toContainText(/Updated \d\d:\d\dZ/);
    const info_ = page.getByRole("button", { name: "About 5-minute data" });
    await info_.click();
    await expect(page.getByRole("note")).toContainText("Not official METAR reports and no METAR quality control.");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("note")).toBeHidden();
    await expect(info_).toBeFocused();
    // chart: 5-minute by default, METAR one click away
    await toTab(page, "observations");
    await page.getByRole("heading", { name: "Observed conditions" }).scrollIntoViewIfNeeded();
    await expect(page.getByRole("button", { name: "5-minute", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText(/\d+ five-minute readings in the last 24 h/)).toBeVisible();
    await expect(page.getByText(/; \d+ hourly METAR reports marked/)).toBeVisible();
    await page.getByRole("button", { name: "Hourly METAR", exact: true }).click();
    await expect(page.getByText(/\d+ reports in the last 24 h/)).toBeVisible();
    await axe(page, "observations premium");
    // the model guidance chart (Forecasts tab) draws the observed line from the 5-minute data
    await toTab(page, "forecasts");
    await expect(page.getByTestId("observed-legend")).toHaveText(/Observed \(5-min\)/, { timeout: 20_000 });
    await axe(page, "forecasts premium");
  }); // prettier-ignore

  test("stale 5-minute data: greyed cards, never METAR numbers inside them", async ({
    page,
  }, info) => {
    await userIn(page, info, "active");
    await page.goto("/station/KSEA");
    const now = page.getByTestId("premium-now");
    await expect(now).toHaveAttribute("data-stale", "true");
    await expect(page.getByText(/5-minute data delayed · last reading .+ ago/)).toBeVisible();
    await expect(now.getByText("5-MIN", { exact: true })).toHaveCount(3);
  });

  test("a station not in the 5-minute feed keeps METAR, with a note, and asks for nothing", async ({ page }, info) => {
    await userIn(page, info, "trialing");
    const urls = recordRequests(page);
    await page.goto("/station/KNYC");
    await expect(page.getByText(NOTE).first()).toBeVisible();
    await expect(page.getByTestId("premium-now")).toHaveCount(0);
    await toTab(page, "observations");
    await page.getByRole("heading", { name: "Observed conditions" }).scrollIntoViewIfNeeded();
    await expect(page.locator("#chart-not-in-feed")).toContainText(NOTE);
    await expect(page.getByRole("button", { name: "Hourly METAR", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "5-minute", exact: true })).toHaveAttribute("aria-disabled", "true");
    await page.waitForTimeout(1500);
    // no 5-minute requests (the Nearby section's /nearby call is expected: neighbours report)
    expect(urls.filter((u) => /\/api\/premium\/stations\/KNYC\/hf/.test(u))).toEqual([]);
  }); // prettier-ignore

  test("free users see the same note on the locked tab of KNYC and KBKF (no trial pitch)", async ({ page }) => {
    for (const id of ["KNYC", "KBKF"]) {
      await page.goto(`/station/${id}`);
      await toTab(page, "observations");
      await page.getByRole("heading", { name: "Observed conditions" }).scrollIntoViewIfNeeded();
      const tab = page.getByRole("button", { name: /5-minute · Premium/ });
      await expect(tab).toHaveAttribute("aria-disabled", "true");
      await expect(tab).toHaveAccessibleDescription(new RegExp(NOTE.replace(/[.']/g, ".")));
      await expect(page.locator("#chart-teaser")).toHaveCount(0);
    }
    await page.goto("/station/KDFW"); // a station in the feed keeps the teaser
    await toTab(page, "observations");
    await page.getByRole("heading", { name: "Observed conditions" }).scrollIntoViewIfNeeded();
    await expect(page.locator("#chart-teaser")).toBeVisible();
  }); // prettier-ignore

  test("coverage copy is counted from the registry, never 'every station'", async ({ page }) => {
    const sentence = `${IN_FEED} of ${TOTAL} stations`;
    for (const path of ["/pricing", "/map", "/sources", "/"]) {
      const html = await (await page.request.get(path)).text();
      expect(html, path).toContain(sentence);
      expect(html, path).not.toMatch(/5-minute[^.<]{0,60}(every settlement station|all 28)/i);
    }
    await page.goto("/pricing");
    await expect(page.getByText(/not in NOAA.s 5-minute feed/)).toBeAttached();
    const meta = await page.locator('meta[name="description"]').getAttribute("content");
    expect(meta).toContain(sentence);
  }); // prettier-ignore

  test("API error: free cards stay, with a retry note", async ({ page }, info) => {
    await userIn(page, info, "trialing");
    await page.route("**/api/premium/stations/*/hf-current", (r) =>
      r.fulfill({ status: 502, body: "{}" }),
    );
    await page.goto("/station/KDFW");
    await expect(page.getByText("Couldn't load Premium data · retrying")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Current temperature" })).toBeVisible();
    await expect(page.getByTestId("premium-now")).toHaveCount(0);
  });

  test("refresh: every interval while visible, paused when hidden, updated in place", async ({ page }, info) => {
    await userIn(page, info, "trialing");
    await page.addInitScript(() => window.localStorage.setItem("ef:poll-ms", "2000"));
    const hits: number[] = [];
    page.on("request", (r) => { if (r.url().includes("/hf-current")) hits.push(Date.now()); });
    await page.goto("/station/KDFW");
    const card = page.getByTestId("premium-now");
    await expect(card).toBeVisible();
    const handle = await card.elementHandle();
    await page.waitForTimeout(5_500);
    expect(hits.length).toBeGreaterThanOrEqual(3); // first load + at least 2 refreshes
    expect(await handle!.evaluate((el) => el.isConnected)).toBe(true); // same element: updated in place
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    const hidden = hits.length;
    await page.waitForTimeout(6_000);
    expect(hits.length).toBe(hidden);
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect.poll(() => hits.length, { timeout: 1_500 }).toBeGreaterThan(hidden); // at once
  }); // prettier-ignore
});

test.describe("billing states", () => {
  test("past_due: Premium plus the banner with the portal button", async ({ page }, info) => {
    await userIn(page, info, "past_due");
    await page.goto("/station/KDFW");
    await expect(page.getByTestId("premium-now")).toBeVisible();
    const banner = page.getByRole("alert").filter({ hasText: "Payment failed. Update your card to keep Premium." });
    await expect(banner).toBeVisible();
    await expect(banner.getByRole("button", { name: "Update card" })).toBeVisible();
    await axe(page, "past_due banner");
  }); // prettier-ignore

  test("cancelled, period not over: Premium plus 'Premium until'", async ({ page }, info) => {
    await userIn(page, info, "canceling");
    await page.goto("/station/KDFW");
    await expect(page.getByTestId("premium-now")).toBeVisible();
    await expect(page.getByTestId("premium-until")).toContainText(/Premium until \w{3} \d+, \d{4}/);
  });

  test("after checkout: 'Activating Premium…' until the mirror says Premium", async ({
    page,
  }, info) => {
    const email = await userIn(page, info, "free");
    await page.goto("/account?checkout=success");
    await expect(page.getByText("Activating Premium…")).toBeVisible();
    await page.waitForTimeout(1_000);
    await expect(page.getByText("Activating Premium…")).toBeVisible(); // nothing granted by the URL
    await setBilling(email, "trialing"); // what the webhook would do
    await expect(page.locator("[data-billing-state]")).toHaveAttribute("data-billing-state", "trialing", { timeout: 15_000 }); // prettier-ignore
  });
});

test.describe("board, Premium", () => {
  test("5-MIN values swapped in; stations outside the feed keep METAR", async ({ page }, info) => {
    await userIn(page, info, "trialing");
    await page.goto("/");
    await expect(page.getByTestId("board-5min").first()).toBeVisible();
    await expect(page.getByText(/5-minute ASOS values \(5-MIN\) where available/)).toBeVisible();
    const nyc = page.getByRole("row").filter({ hasText: "KNYC" });
    await expect(nyc.getByText("5-MIN")).toHaveCount(0);
    await axe(page, "home premium");
  });
});

test.describe("live map", () => {
  test("teaser for signed-out visitors, accessible", async ({ page }) => {
    await page.goto("/map");
    await expect(page.getByTestId("map-teaser")).toBeVisible();
    await expect(page.getByRole("link", { name: "Start 7-day free trial" })).toBeVisible();
    await axe(page, "map teaser");
  });

  test("Premium: outline backup when OpenFreeMap is unreachable, markers, list, panel", async ({ page }, info) => {
    await userIn(page, info, "trialing");
    await blockOpenFreeMap(page);
    await page.goto("/map");
    await expect(page.getByTestId("map-fallback")).toHaveText("Street map unavailable · showing a simple outline", { timeout: 15_000 });
    await expect(page.getByTestId("map-header")).toContainText("5-minute ASOS data for 26 of 28 settlement stations");
    await expect(page.getByTestId("map-list").getByRole("button")).toHaveCount(28);
    await expect(page.getByText("Outline: U.S. Census Bureau cartographic boundaries (public domain)")).toBeAttached();
    // stale and no-5-minute markers
    await expect(page.getByTestId("marker-KSEA")).toHaveAttribute("data-kind", "stale");
    await expect(page.getByTestId("marker-KSEA")).toHaveAttribute("aria-label", /^\d+: KSEA, .+\(delayed\)$/);
    await expect(page.getByTestId("marker-KNYC")).toHaveAttribute("aria-label", /^\d+ METAR: KNYC, /);
    await expect(page.getByTestId("marker-KNYC")).toHaveAttribute("data-kind", "metar");
    // list → panel and marker in sync
    const row = page.getByTestId("row-KDFW");
    await expect(row).toHaveAccessibleDescription(/^KDFW, .+, now \d+ °F \(\d+\.\d °F unrounded\) at .+, (Kalshi|Polymarket|Robinhood)/);
    await row.click();
    await expect(page.getByTestId("map-panel")).toContainText("KDFW");
    await expect(page.getByTestId("map-panel")).toContainText(/°F unrounded · \d+ °C · reading/);
    await expect(page.getByTestId("marker-KDFW")).toHaveAttribute("aria-pressed", "true");
    await expect(row).toHaveAttribute("aria-pressed", "true");
    // metric tabs change the list title
    await page.getByRole("group", { name: "Show" }).getByRole("button", { name: "High so far" }).click();
    await expect(page.getByRole("heading", { name: /Highest so far/ })).toBeVisible();
    await page.getByRole("group", { name: "Venue" }).getByRole("button", { name: "Kalshi" }).click();
    await expect(page.getByTestId("row-KLGA")).toHaveCount(0);
    await axe(page, "map premium");
  }); // prettier-ignore

  test("keyboard: Tab between markers, Enter opens the panel, Esc returns focus", async ({ page }, info) => {
    test.skip(isPhone(page), "phones start zoomed out with clusters (next test)");
    await userIn(page, info, "trialing");
    await blockOpenFreeMap(page);
    await page.goto("/map");
    const dfw = page.getByTestId("marker-KDFW");
    await expect(dfw).toBeVisible({ timeout: 15_000 });
    await dfw.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("map-panel")).toContainText("KDFW");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("map-panel")).toHaveCount(0);
    await expect(dfw).toBeFocused();
    await page.keyboard.press("Tab");
    const next = await page.evaluate(() => document.activeElement?.getAttribute("data-testid"));
    expect(next).toMatch(/^marker-K/);
    // the New York stations overlap at this zoom: both stay reachable
    for (const id of ["KNYC", "KLGA"]) {
      await page.getByTestId(`marker-${id}`).click();
      await expect(page.getByTestId("map-panel")).toContainText(id);
    }
  }); // prettier-ignore

  test("phone: clusters expand on tap, the list and panel work", async ({ page }, info) => {
    test.skip(!isPhone(page), "desktop shows every marker at the start zoom");
    await userIn(page, info, "trialing");
    await blockOpenFreeMap(page);
    await page.goto("/map");
    const cluster = page.getByTestId("map-cluster").first();
    await expect(cluster).toBeVisible({ timeout: 15_000 });
    await expect(cluster).toHaveAttribute("aria-label", /^\d+ stations here: K/);
    const before = await page.getByTestId("map-cluster").count();
    await cluster.click();
    await expect.poll(async () => (await page.locator("[data-testid^=marker-]:visible").count()), { timeout: 5_000 }).toBeGreaterThan(1);
    expect(await page.getByTestId("map-cluster").count()).toBeLessThanOrEqual(before + 2);
    await page.getByTestId("row-KATL").click();
    await expect(page.getByTestId("map-panel")).toContainText("KATL");
  }); // prettier-ignore
});

test.describe("5-minute readings table", () => {
  test("Premium: rows newest first, hour dividers, QC chip, conversion tooltip, ranges, no Raw view", async ({ page }, info) => {
    await userIn(page, info, "trialing");
    await page.goto("/station/KDFW");
    await toTab(page, "observations");
    const sec = page.getByTestId("hf-readings");
    await sec.scrollIntoViewIfNeeded();
    await expect(sec.getByRole("heading", { name: "5-minute readings" })).toBeVisible();
    await expect(sec.getByTestId("hf-latest")).toContainText(/^Latest \d\d:\d\dZ · received \d\d:\d\dZ$/);
    const rows = sec.getByTestId("hf-row");
    await expect.poll(() => rows.count()).toBeGreaterThanOrEqual(20);
    expect(await rows.count()).toBeLessThanOrEqual(25); // 2 hours by default
    await expect(sec.locator("th[scope=rowgroup]").first()).toHaveText(/^\d\dZ · \d{1,2} (AM|PM)$/);
    const chip = sec.locator('[title^="MADIS quality control"]');
    await expect(chip).toHaveCount(1);
    await expect(chip).toHaveAttribute("title", /^MADIS quality control: Q = questioned/);
    const t = rows.first().locator("td").nth(5);
    await expect(t).toHaveAttribute("title", /^Converted from -?\d+ °C → -?\d+\.\d °F, rounds to -?\d+ °F\. The station's own reading was/);
    for (const h of ["Time (UTC)", "Local", "Wind", "Visibility", "Sky", "Temp °F", "Exact °F", "°C", "Dew °F", "Altimeter"]) {
      await expect(sec.getByRole("columnheader", { name: h, exact: true })).toBeVisible();
    }
    await sec.getByRole("button", { name: "Show 6 hours" }).click();
    await expect.poll(() => rows.count()).toBeGreaterThan(60);
    await expect(sec.getByRole("button", { name: "Raw", exact: true })).toHaveCount(0); // owner: no Raw view
    await axe(page, "5-minute table");
  }); // prettier-ignore

  test("stale station: the header says delayed; a gap shows as one muted row", async ({ page }, info) => {
    await userIn(page, info, "trialing");
    await page.goto("/station/KSEA");
    await toTab(page, "observations");
    const sec = page.getByTestId("hf-readings");
    await sec.scrollIntoViewIfNeeded();
    await expect(sec.getByTestId("hf-latest")).toContainText(/ · delayed$/);
    await page.goto("/station/KBOS");
    await toTab(page, "observations");
    const bos = page.getByTestId("hf-readings");
    await bos.scrollIntoViewIfNeeded();
    await bos.getByRole("button", { name: "Show 6 hours" }).click();
    await expect(bos.getByTestId("hf-gap").filter({ hasText: /^No readings \d\d:\d\dZ–\d\d:\d\dZ$/ })).toHaveCount(1);
  }); // prettier-ignore

  test("free and signed out: a locked block with placeholder bars only; KNYC: the note", async ({ page }, info) => {
    await page.goto("/station/KDFW");
    await toTab(page, "observations");
    const sec = page.getByTestId("hf-readings");
    await sec.scrollIntoViewIfNeeded();
    await expect(sec.getByTestId("hf-locked")).toBeVisible();
    await expect(sec.getByTestId("hf-locked")).toHaveText(/^Every 5-minute reading for this station, newest firstStart 7-day free trial$/);
    await expect(sec.getByTestId("hf-row")).toHaveCount(0);
    await page.goto("/station/KNYC");
    await toTab(page, "observations");
    await page.getByTestId("hf-readings").scrollIntoViewIfNeeded();
    await expect(page.getByTestId("hf-not-in-feed")).toHaveText("This station isn't in the 5-minute feed.");
    await expect(page.getByTestId("hf-locked")).toHaveCount(0);
    await userIn(page, info, "trialing");
    await page.goto("/station/KNYC/observations");
    await expect(page.getByTestId("hf-not-in-feed")).toBeAttached();
    await expect(page.getByTestId("hf-row")).toHaveCount(0);
  }); // prettier-ignore
});

test.describe("Map PRO badge in the header and mobile menu", () => {
  // Premium members see it unlocked (open lock, accent colour); everyone else locked. While the
  // session loads it is the same box, invisible: no locked → unlocked flash, no layout shift.
  async function pill(page: Page) {
    if (isPhone(page)) {
      await page.getByRole("button", { name: "Menu", exact: true }).click();
      return page.locator("[id^=mobile-menu]").getByTestId("pro-pill");
    }
    return page.getByRole("navigation", { name: "Main" }).getByTestId("pro-pill");
  }
  async function watchStates(page: Page) {
    // every state the desktop pill ever shows on this load (first paint included)
    await page.addInitScript(() => {
      const seen: string[] = [];
      (window as unknown as { __pill: string[] }).__pill = seen;
      new MutationObserver(() => {
        const el = document.querySelector('header nav[aria-label="Main"] [data-testid=pro-pill]');
        const s = el?.getAttribute("data-state");
        if (s && seen.at(-1) !== s) seen.push(s);
      }).observe(document, { subtree: true, childList: true, attributes: true });
    });
  }

  test("signed out: locked", async ({ page }) => {
    await page.goto("/");
    const p = await pill(page);
    await expect(p).toHaveAttribute("data-state", "locked");
    await expect(p).toBeVisible();
  });

  for (const state of ["free", "trialing", "active", "past_due", "canceling"] as const) {
    const unlocked = state !== "free";
    test(`${state}: ${unlocked ? "unlocked" : "locked"}, without a flash on load`, async ({ page }, info) => {
      await userIn(page, info, state);
      await watchStates(page);
      await page.goto("/sources");
      const p = await pill(page);
      await expect(p).toHaveAttribute("data-state", unlocked ? "unlocked" : "locked");
      await expect(p).toBeVisible();
      if (!isPhone(page)) {
        const seen = await page.evaluate(() => (window as unknown as { __pill: string[] }).__pill);
        expect(seen.filter((s) => s !== "pending")).toEqual([unlocked ? "unlocked" : "locked"]);
      }
    }); // prettier-ignore
  }
});

test.describe("Nearby stations (v3 Phase 12, v4.1 detail)", () => {
  test("Premium: around KDFW, tiles, chart, events, table sorts, rows open with the decoded report", async ({ page }, info) => {
    test.setTimeout(90_000);
    await userIn(page, info, "trialing");
    await page.goto("/station/KDFW");
    await toTab(page, "nearby");
    const sec = page.getByTestId("nearby");
    await expect(sec.getByRole("heading", { name: "Around KDFW right now" })).toBeVisible();
    await expect(sec.getByTestId("nearby-sub")).toContainText(/^\d+ stations within 50 km · KDFW wind \d{3}° 14 kt · updated \d{1,2}:\d{2} [AP]M$/);
    await expect(sec.getByTestId("nearby-notice")).toHaveText(/^KDTO dropped \d+° in \d+ min with the wind turning north \(010° 22 kt gust 31\)\. It is \d+ km upwind of KDFW\.$/);
    await expect(sec.getByTestId("tile-range")).toContainText(/\d+(–\d+)?°\d+ stations · spread \d+°/);
    await expect(sec.getByTestId("tile-upwind")).toContainText("KDTO");
    await expect(sec.getByTestId("tile-rain")).toContainText(/1 station\s*KGPM light rain since \d{1,2}:\d{2} [AP]M/);
    const chart = sec.getByTestId("nearby-chart");
    await expect(chart).toHaveAttribute("role", "img");
    await expect(chart).toHaveAttribute("aria-labelledby", "nearby-sum-KDFW");
    await expect(chart.locator("[data-testid=nearby-line][data-station=KDFW]")).toHaveAttribute("data-source", "hfmetar");
    await expect(sec.getByTestId("nearby-summary")).toContainText(/^Summary: .*(warmer|cooler|the same)/);
    if (!isPhone(page)) {
      // hover: every station at that time (a pointer feature; phones read the summary and the table)
      const box = await chart.boundingBox();
      await page.mouse.move(box!.x + box!.width * 0.8, box!.y + box!.height * 0.5);
      await expect(sec.getByTestId("nearby-tooltip")).toContainText(/KDFW \d+\.\d °F/);
    }
    const events = sec.getByTestId("nearby-events");
    // more than 8 events (midday warming adds some): the rest are behind "Show all"
    const all = events.getByRole("button", { name: /^Show all/ });
    if (await all.count()) await all.click();
    for (const t of ["Light rain began", "Gusts above 20 kt started", "Peak gust 30 kt from 200°", "Clouds lowered to BKN 800 ft"]) await expect(events).toContainText(t);
    await expect(events).toContainText(/Pressure falling, −\d\.\d hPa in 3 h/);
    await expect(events).not.toContainText(/approaching|will |expect/i);
    // the table: settlement first, by distance; upwind first remembered after a reload
    const table = sec.getByTestId("nearby-table");
    const ids = () => table.getByTestId("nearby-row").evaluateAll((els) => els.map((e) => e.getAttribute("data-station")));
    expect((await ids()).slice(0, 2)).toEqual(["KDFW", "KDAL"]);
    await table.getByTestId("sort-upwind").click();
    expect((await ids()).slice(0, 2)).toEqual(["KDFW", "KDTO"]);
    await page.reload();
    await expect(page.getByTestId("sort-upwind")).toHaveAttribute("aria-pressed", "true");
    expect((await ids()).slice(0, 2)).toEqual(["KDFW", "KDTO"]);
    await page.getByTestId("sort-warmest").click();
    await expect(page.getByTestId("sort-warmest")).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId("sort-distance").click();
    const row = (sid: string) => page.locator(`[data-testid=nearby-row][data-station=${sid}]`);
    await expect(row("KDTO")).toContainText("UPWIND");
    await expect(row("KDTO")).toContainText("010° 22 kt gust 31");
    await expect(row("KADS")).toContainText("no recent reading");
    for (const r of await page.getByTestId("nearby-row").all()) expect(await r.innerText()).not.toMatch(/\d+G\d+|\d{3}\d{2}G?\d* kt/);
    // open KGPM with the keyboard; one row open at a time
    const gpm = row("KGPM").getByRole("button").first();
    await gpm.focus();
    await page.keyboard.press("Enter");
    await expect(gpm).toHaveAttribute("aria-expanded", "true");
    const det = row("KGPM").getByTestId("nearby-detail");
    await expect(det.getByTestId("detail-tiles")).toContainText(/Exact temp\s*\d+\.\d+ °F\s*from METAR T group/);
    await expect(det.getByTestId("detail-tiles")).toContainText(/Rain last hour\s*0\.02 in/);
    await expect(det.getByTestId("detail-tiles")).toContainText(/Pressure\s*1015\.5 hPa\s*SLP · 3 h change −\d\.\d/);
    await expect(det.getByTestId("detail-tiles")).toContainText(/Peak wind\s*30 kt from 200°\s*at \d{1,2}:\d{2} [AP]M/);
    await expect(det.getByTestId("detail-tiles")).toContainText(/Clouds\s*BKN 800 ft\s*lowest ceiling/);
    await expect(det.getByTestId("detail-raw")).toContainText(/METAR KGPM \d{6}Z AUTO 20012G24KT 4SM -RA BR BKN008/);
    await expect(det).toContainText("Light rain began (SPECI)");
    await expect(det.getByRole("link", { name: /Open KGPM station page/ })).toHaveCount(0); // no page for KGPM
    if (!isPhone(page)) await expect(row("KGPM")).toContainText("Light rain");
    const dal = row("KDAL").getByRole("button").first();
    await dal.focus();
    await page.keyboard.press(" ");
    await expect(dal).toHaveAttribute("aria-expanded", "true");
    await expect(gpm).toHaveAttribute("aria-expanded", "false");
    await expect(row("KDAL").getByRole("link", { name: "Open KDAL station page →" })).toHaveAttribute("href", "/station/KDAL");
    await page.keyboard.press(" ");
    await expect(dal).toHaveAttribute("aria-expanded", "false");
    await gpm.click();
    await axe(page, "nearby stations");
  }); // prettier-ignore

  for (const state of ["signed-out", "free", "expired"] as const) {
    test(`${state}: names and distances only, the lock, no readings, events, series or raw METARs`, async ({ page, request }, info) => {
      if (state !== "signed-out") await userIn(page, info, state);
      const api = state === "signed-out" ? request : page.request;
      const urls = recordRequests(page);
      await page.goto("/station/KDFW");
      await toTab(page, "nearby");
      const sec = page.getByTestId("tab-nearby-free").getByTestId("nearby");
      await expect(sec.getByTestId("nearby-locked")).toBeVisible();
      await expect(sec.locator("[data-testid=nearby-row][data-station=KDTO]")).toContainText(/KDTO[\s\S]*\d+ km [NESW]+/);
      await expect(sec.locator("[data-testid=nearby-row][data-station=KDTO]")).not.toContainText("°");
      await expect(page.getByTestId("tab-nearby-locked").getByTestId("tab-lock")).toContainText("See what's happening around KDFW");
      await expect(page.getByTestId("tab-nearby-locked").getByTestId("tab-lock")).toContainText("Free: station names and distances only.");
      for (const t of ["nearby-events", "nearby-chart", "nearby-notice", "nearby-table"]) await expect(page.getByTestId(t)).toHaveCount(0);
      expect(urls.filter((u) => u.includes("/api/premium/"))).toEqual([]);
      for (const headers of [{}, { RSC: "1" }] as Record<string, string>[]) {
        const html = await (await api.get("/station/KDFW/nearby", { headers })).text();
        for (const m of ["nearby-events", "Latest report (raw)", "20012G24KT", "Light rain began", "pressure_change_3h", '"series"']) expect(html, m).not.toContain(m);
      }
      await expect403(page.request);
    }); // prettier-ignore
  }
});

test.describe("venue view (v3 Phase 12 D)", () => {
  const box = (page: Page) => page.getByTestId("settlement-box");
  const opt = (page: Page, name: string) =>
    page
      .getByTestId("venue-view")
      .getByRole("radio", { name: new RegExp(`^${name.replace(/[()]/g, (c) => `\\${c}`)}`) });

  test("New York (KNYC): Kalshi by default, Polymarket (intl) points to KLGA, choice remembered", async ({ page }) => {
    await page.goto("/station/KNYC");
    const view = page.getByTestId("venue-view");
    await view.scrollIntoViewIfNeeded();
    await expect(opt(page, "Kalshi")).toBeChecked();
    await expect(box(page).getByTestId("venue-station")).toHaveText("Station: KNYC");
    await expect(box(page).getByTestId("our-reading")).toContainText("Our reading so far today");
    await expect(box(page)).toContainText("METAR only. 5-minute peaks are Premium.");
    await expect(opt(page, "Polymarket (intl)")).toBeDisabled();
    await expect(view.getByRole("link", { name: "Polymarket (intl): go to KLGA" })).toHaveAttribute("href", "/station/KLGA");
    await page.getByTestId("venue-view").locator("label", { hasText: /^Polymarket US$/ }).click();
    await expect(box(page).getByTestId("our-reading")).toContainText("Our reading so far today");
    await page.reload();
    await page.getByTestId("venue-view").scrollIntoViewIfNeeded();
    await expect(opt(page, "Polymarket US")).toBeChecked();
    await expect(page.locator("body")).not.toContainText(/will settle at|settles on|rules ↗/i);
    await axe(page, "venue view");
  }); // prettier-ignore

  test("Chicago (KORD): Polymarket (intl) shows the station and our reading, no rule", async ({ page }) => {
    await page.goto("/station/KORD");
    await page.getByTestId("venue-view").scrollIntoViewIfNeeded();
    await expect(opt(page, "Kalshi")).toBeDisabled();
    await expect(page.getByTestId("venue-view").getByRole("link", { name: "Kalshi: go to KMDW" })).toBeVisible();
    await expect(opt(page, "Polymarket (intl)")).toBeChecked();
    await expect(box(page).getByTestId("venue-station")).toHaveText("Station: KORD");
    await expect(box(page).getByTestId("our-reading")).toContainText("Our reading so far today");
    await expect(box(page)).not.toContainText(/rule|settles/i);
  }); // prettier-ignore

  test("Dallas: Robinhood ≈ on KDAL shows the station and our reading, no rule", async ({ page }) => {
    await page.goto("/station/KDAL");
    await page.getByTestId("venue-view").scrollIntoViewIfNeeded();
    await expect(opt(page, "Kalshi")).toBeDisabled();
    await page.getByTestId("venue-view").locator("label", { hasText: /^Robinhood ≈$/ }).click();
    await expect(box(page).getByTestId("venue-station")).toHaveText("Station: KDAL");
    await expect(box(page).getByTestId("robinhood-note")).toHaveText("Nearest station to Robinhood's point · not its data source");
    await expect(box(page).getByTestId("our-reading")).toContainText("Our reading so far today");
    await expect(box(page)).not.toContainText(/RTMA|rule|settles on/i);
  }); // prettier-ignore

  test("Denver (KBKF): every venue uses another station", async ({ page }) => {
    await page.goto("/station/KBKF");
    await page.getByTestId("venue-view").scrollIntoViewIfNeeded();
    await expect(box(page)).toContainText("None of the venues we list uses KBKF");
    await expect(opt(page, "Kalshi")).toBeDisabled();
  }); // prettier-ignore

  test("Premium (KDFW): our reading includes the 5-minute peaks", async ({ page }, info) => {
    await userIn(page, info, "trialing");
    await page.goto("/station/KDFW");
    await page.getByTestId("venue-view").scrollIntoViewIfNeeded();
    await expect(opt(page, "Kalshi")).toBeChecked();
    await expect(box(page)).toContainText("Highest/lowest of the METAR and 5-minute readings.");
    await expect(box(page).getByTestId("our-high")).toContainText(/\d+ °F/);
    await expect(box(page).getByTestId("our-reading")).toContainText("Low:");
  }); // prettier-ignore
});

test.describe("live map, nearby stations (v3 Phase 12 F)", () => {
  const jump = (page: Page, lon: number, lat: number, zoom: number) =>
    page.getByTestId("map-canvas").evaluate((el, a) => {
      const m = (el as HTMLElement & { __efMap: { jumpTo(o: object): void } }).__efMap;
      m.jumpTo({ center: [a.lon, a.lat], zoom: a.zoom });
    }, { lon, lat, zoom }); // prettier-ignore

  test("30-min change tab, Layers menu, popup and list rows, markers by zoom", async ({ page }, info) => {
    await userIn(page, info, "trialing");
    await blockOpenFreeMap(page);
    const urls = recordRequests(page);
    await page.goto("/map");
    await expect(page.getByTestId("map-list").getByRole("button")).toHaveCount(28, { timeout: 15_000 });
    // 30-min change: legend and list order
    await page.getByRole("group", { name: "Show" }).getByRole("button", { name: "30-min change" }).click();
    await expect(page.getByTestId("map-legend")).toHaveAttribute("data-metric", "change");
    await expect(page.getByTestId("map-legend")).toContainText("°F in 30 min");
    await expect(page.getByRole("heading", { name: /30-min change, largest first/ })).toBeVisible();
    await expect(page.getByTestId("row-KDFW")).toHaveAccessibleDescription(/30-min change (no change|(up|down) \d+ °F)/);
    // Layers: Nearby on, the rest "Coming soon", keyboard and Esc
    const layers = page.getByRole("button", { name: /Layers/ });
    await layers.focus();
    await page.keyboard.press("Enter");
    const menu = page.getByTestId("map-layers");
    await expect(menu.getByRole("switch", { name: "Nearby stations" })).toBeChecked();
    await expect(menu.getByRole("switch", { name: "Radar (rain)" })).not.toBeChecked();
    await expect(menu.getByRole("switch", { name: "Clouds (satellite)" })).not.toBeChecked();
    await expect(menu.getByRole("switch", { name: "Fronts" })).not.toBeChecked();
    await expect(menu.getByRole("switch", { name: "Buoys & coast" })).not.toBeChecked();
    await expect(menu.getByText("Coming soon")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(layers).toBeFocused();
    // zoomed out: no neighbour data asked for
    expect(urls.filter((u) => u.includes("/map/nearby"))).toEqual([]);
    // select KDFW: popup rows upwind first + notice; neighbours indented in the list
    await page.getByTestId("row-KDFW").click();
    const panel = page.getByTestId("map-panel");
    await expect(panel.getByTestId("panel-nearby")).toContainText("Nearby · upwind first");
    await expect(panel.getByTestId("panel-nearby").locator(":scope > span").nth(1)).toContainText("KDTO");
    await expect(panel.getByTestId("panel-notice")).toContainText(/^KDTO dropped \d+° in \d+ min/);
    await expect(page.getByTestId("map-list-nearby").getByTestId("nearby-KDTO")).toBeVisible();
    // zoom ≥ 8: the selected station's neighbours as dots, still no data call
    await jump(page, -97.04, 32.9, 8.2);
    await expect(page.getByTestId("map-canvas")).toHaveAttribute("data-nearby", "dots");
    await expect(page.getByTestId("nearby-marker-KDTO")).toHaveAttribute("data-kind", "dot");
    expect(urls.filter((u) => u.includes("/map/nearby"))).toEqual([]);
    // zoom ≥ 9.5: values for every neighbour in view, loaded by bbox
    await jump(page, -97.2, 33.2, 9.7);
    await expect(page.getByTestId("map-canvas")).toHaveAttribute("data-nearby", "values");
    await expect(page.getByTestId("nearby-marker-KDTO")).toHaveAttribute("data-kind", "value");
    await expect(page.getByTestId("nearby-marker-KDTO")).toHaveText(/^(−|\+)?\d+°$|^—$/);
    await expect.poll(() => urls.filter((u) => /\/api\/premium\/map\/nearby\?bbox=-?\d/.test(u)).length).toBeGreaterThan(0);
    // zoom ≥ 11: with the station id
    await jump(page, -97.2, 33.2, 11.2);
    await expect(page.getByTestId("nearby-marker-KDTO")).toHaveText(/^KDTO /);
    // Nearby off: gone
    await layers.click();
    await page.getByTestId("map-layers").getByRole("switch", { name: "Nearby stations" }).uncheck();
    await expect(page.getByTestId("nearby-marker-KDTO")).toHaveCount(0);
    await axe(page, "map nearby");
  }); // prettier-ignore

  test("radar layer: one NOAA picture of the view, captioned, off again", async ({ page }, info) => {
    await userIn(page, info, "trialing");
    await blockOpenFreeMap(page);
    const urls = recordRequests(page);
    await page.goto("/map");
    await expect(page.getByTestId("map-list").getByRole("button")).toHaveCount(28, { timeout: 15_000 });
    const layers = page.getByRole("button", { name: /Layers/ });
    await layers.click();
    await page.getByTestId("map-layers").getByRole("switch", { name: "Radar (rain)" }).check();
    await expect(layers).toContainText("2 on");
    await expect(page.getByTestId("map-canvas")).toHaveAttribute("data-radar", "on");
    const caption = page.getByTestId("radar-caption");
    await expect(caption).toContainText("Radar (rain): a picture of rain, not an official measurement · NOAA nowCOAST");
    // NOAA reachable: the picture loads and the caption shows its time; otherwise it says so
    await expect(caption).toHaveAttribute("data-state", /^(ok|error)$/, { timeout: 20_000 });
    if ((await caption.getAttribute("data-state")) === "ok") await expect(caption).toContainText(/ · \d{2}:\d{2}Z$/);
    await expect.poll(() => urls.map((u) => decodeURIComponent(u)).filter((u) => /\/api\/premium\/map\/radar\/image\?bbox=-?[\d.]+,-?[\d.]+,-?[\d.]+,-?[\d.]+&w=\d+&h=\d+&t=\d{4}-/.test(u)).length).toBeGreaterThan(0);
    // moving the map asks for the new view once it stops
    const before = urls.filter((u) => u.includes("/map/radar/image")).length;
    await jump(page, -97.04, 32.9, 6);
    await expect.poll(() => urls.filter((u) => u.includes("/map/radar/image")).length).toBeGreaterThan(before);
    await page.getByTestId("map-layers").getByRole("switch", { name: "Radar (rain)" }).uncheck();
    await expect(caption).toHaveCount(0);
    await expect(page.getByTestId("map-canvas")).toHaveAttribute("data-radar", "off");
    await axe(page, "map radar");
  }); // prettier-ignore

  test("clouds layer: one NOAA satellite picture of the view, under the radar, captioned, off again", async ({ page }, info) => {
    await userIn(page, info, "trialing");
    await blockOpenFreeMap(page);
    const urls = recordRequests(page);
    await page.goto("/map");
    await expect(page.getByTestId("map-list").getByRole("button")).toHaveCount(28, { timeout: 15_000 });
    // the map's own state: markers placed and base layers drawn (never blanked by the menu or a layer)
    const mapState = () => page.getByTestId("map-canvas").evaluate((el) => {
      const m = (el as HTMLElement & { __efMap: { isStyleLoaded(): boolean; getStyle(): { layers: { id: string }[] } } }).__efMap;
      return { markers: el.querySelectorAll(".maplibregl-marker").length, base: m.getStyle().layers.filter((l) => !l.id.startsWith("ef-")).length };
    });
    await expect(page.getByTestId("map-loading")).toHaveCount(0, { timeout: 20_000 }); // a placeholder, never an empty box, until then
    const loaded = await mapState();
    expect(loaded.markers).toBeGreaterThan(0);
    expect(loaded.base).toBeGreaterThan(0);
    const layers = page.getByRole("button", { name: /Layers/ });
    await layers.click();
    expect(await mapState()).toEqual(loaded);
    // every row of the menu on one line
    for (const row of await page.getByTestId("map-layers").locator("label").all()) expect((await row.boundingBox())!.height).toBeLessThanOrEqual(40);
    await page.getByTestId("map-layers").getByRole("switch", { name: "Clouds (satellite)" }).check();
    expect(await mapState()).toEqual(loaded);
    await expect(layers).toContainText("2 on");
    await expect(page.getByTestId("map-canvas")).toHaveAttribute("data-clouds", "on");
    const caption = page.getByTestId("clouds-caption");
    await expect(caption).toContainText("Clouds (satellite): a satellite picture of cloud tops (infrared), not an official measurement · NOAA nowCOAST, GOES East & West");
    await expect(caption).toHaveAttribute("data-state", /^(ok|error)$/, { timeout: 20_000 });
    if ((await caption.getAttribute("data-state")) === "ok") await expect(caption).toContainText(/ · \d{2}:\d{2}Z$/);
    await expect.poll(() => urls.map((u) => decodeURIComponent(u)).filter((u) => /\/api\/premium\/map\/clouds\/image\?bbox=-?[\d.]+,-?[\d.]+,-?[\d.]+,-?[\d.]+&w=\d+&h=\d+&t=\d{4}-/.test(u)).length).toBeGreaterThan(0);
    // both pictures on: clouds sit under the radar
    await page.getByTestId("map-layers").getByRole("switch", { name: "Radar (rain)" }).check();
    await expect(layers).toContainText("3 on");
    if ((await caption.getAttribute("data-state")) === "ok") {
      await expect(page.getByTestId("radar-caption")).toHaveAttribute("data-state", /^(ok|error)$/, { timeout: 20_000 });
      const order = await page.getByTestId("map-canvas").evaluate((el) => {
        const m = (el as HTMLElement & { __efMap: { getStyle(): { layers: { id: string }[] } } }).__efMap;
        return m.getStyle().layers.map((l) => l.id).filter((id) => id.startsWith("ef-"));
      });
      if (order.includes("ef-radar-layer")) expect(order.indexOf("ef-clouds-layer")).toBeLessThan(order.indexOf("ef-radar-layer"));
    }
    // both captions, one line each, under the map
    const captions = page.getByTestId("layer-captions");
    await expect(captions.getByTestId("radar-caption")).toBeVisible();
    await expect(captions.getByTestId("clouds-caption")).toBeVisible();
    if (info.project.name === "desktop-1440") for (const c of ["radar-caption", "clouds-caption"]) expect((await captions.getByTestId(c).boundingBox())!.height).toBeLessThanOrEqual(20);
    expect((await mapState()).markers).toBe(loaded.markers);
    await page.getByTestId("map-layers").getByRole("switch", { name: "Clouds (satellite)" }).uncheck();
    await expect(caption).toHaveCount(0);
    expect(await mapState()).toEqual(loaded);
    await expect(page.getByTestId("map-canvas")).toHaveAttribute("data-clouds", "off");
    await axe(page, "map clouds");
  }); // prettier-ignore

  test("fronts layer: WPC's analysis as lines, symbols, H and L, over the radar, captioned, off again", async ({ page }, info) => {
    await userIn(page, info, "trialing");
    await blockOpenFreeMap(page);
    await page.goto("/map");
    await expect(page.getByTestId("map-list").getByRole("button")).toHaveCount(28, { timeout: 15_000 });
    await expect(page.getByTestId("map-loading")).toHaveCount(0, { timeout: 20_000 });
    const layers = page.getByRole("button", { name: /Layers/ });
    await layers.click();
    await page.getByTestId("map-layers").getByRole("switch", { name: "Fronts" }).check();
    await expect(layers).toContainText("2 on");
    await expect(page.getByTestId("map-canvas")).toHaveAttribute("data-fronts", "on");
    const caption = page.getByTestId("fronts-caption");
    await expect(caption).toContainText("Fronts: the latest surface analysis (every 3 hours), not a forecast · NOAA/NWS Weather Prediction Center");
    // NOAA reachable: the analysis is drawn and the caption shows its time; otherwise it says so
    await expect(caption).toHaveAttribute("data-state", /^(ok|error)$/, { timeout: 20_000 });
    const efLayers = () => page.getByTestId("map-canvas").evaluate((el) => {
      const m = (el as HTMLElement & { __efMap: { getStyle(): { layers: { id: string }[] } } }).__efMap;
      return m.getStyle().layers.map((l) => l.id).filter((id) => id.startsWith("ef-"));
    });
    if ((await caption.getAttribute("data-state")) === "ok") {
      await expect(caption).toContainText(/ · analysis \d{2}:\d{2}Z$/);
      await expect(page.getByTestId("fronts-legend")).toContainText("cold");
      await expect(page.getByTestId("fronts-legend")).toContainText("pressure in hPa");
      expect(await efLayers()).toEqual(expect.arrayContaining(["ef-fronts-line", "ef-fronts-teeth", "ef-fronts-centres"]));
      const body = await (await page.request.get("/api/premium/map/fronts")).json();
      expect(body.source).toBe("NOAA/NWS Weather Prediction Center surface analysis");
      expect(body.geojson.features.some((f: { geometry: { type: string } }) => f.geometry.type === "LineString")).toBe(true);
      // with the radar on: the radar under the fronts
      await page.getByTestId("map-layers").getByRole("switch", { name: "Radar (rain)" }).check();
      await expect(page.getByTestId("radar-caption")).toHaveAttribute("data-state", /^(ok|error)$/, { timeout: 20_000 });
      const order = await efLayers();
      if (order.includes("ef-radar-layer")) expect(order.indexOf("ef-radar-layer")).toBeLessThan(order.indexOf("ef-fronts-line"));
      await page.getByTestId("map-layers").getByRole("switch", { name: "Radar (rain)" }).uncheck();
    }
    await page.getByTestId("map-layers").getByRole("switch", { name: "Fronts" }).uncheck();
    await expect(caption).toHaveCount(0);
    await expect(page.getByTestId("map-canvas")).toHaveAttribute("data-fronts", "off");
    expect((await efLayers()).filter((id) => id.startsWith("ef-fronts"))).toEqual([]);
    await axe(page, "map fronts");
  }); // prettier-ignore

  test("buoys & coast layer: NOAA stations as triangles, a tap shows the reading, captioned, off again", async ({ page }, info) => {
    await userIn(page, info, "trialing");
    await blockOpenFreeMap(page);
    await page.goto("/map");
    await expect(page.getByTestId("map-list").getByRole("button")).toHaveCount(28, { timeout: 15_000 });
    await expect(page.getByTestId("map-loading")).toHaveCount(0, { timeout: 20_000 });
    const layers = page.getByRole("button", { name: /Layers/ });
    await layers.click();
    await page.getByTestId("map-layers").getByRole("switch", { name: "Buoys & coast" }).check();
    await expect(layers).toContainText("2 on");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("map-canvas")).toHaveAttribute("data-buoys", "on");
    const caption = page.getByTestId("buoys-caption");
    await expect(caption).toContainText("Buoys & coast: latest readings from NOAA buoys and coastal stations, tap a triangle for sea, air and wind · NOAA National Data Buoy Center, incl. NOS/CO-OPS");
    await expect(caption).toHaveAttribute("data-state", /^(ok|error)$/, { timeout: 20_000 });
    if ((await caption.getAttribute("data-state")) === "ok") {
      await expect(caption).toContainText(/ · \d+ stations, latest \d{2}:\d{2}Z$/);
      const body = await (await page.request.get("/api/premium/map/buoys")).json();
      expect(body.source).toBe("NOAA National Data Buoy Center (incl. NOS/CO-OPS coastal stations)");
      expect(body.geojson.features.length).toBeGreaterThan(0);
      for (const f of body.geojson.features.slice(0, 20)) expect(f.properties).toEqual({ id: expect.any(String), name: expect.any(String), kind: expect.stringMatching(/^(buoy|coast)$/), owner: expect.any(String), time: expect.any(String), text: expect.stringMatching(/^(Sea|Air|[NESW]{1,3} |Calm|\d)/) });
      // a triangle the map drew: click it, the station's reading opens
      const drawn = () => page.getByTestId("map-canvas").evaluate((el) => {
        const m = (el as HTMLElement & { __efMap: { queryRenderedFeatures(o: object): { geometry: { coordinates: [number, number] }; properties: { id: string } }[]; project(c: [number, number]): { x: number; y: number } } }).__efMap;
        const f = m.queryRenderedFeatures({ layers: ["ef-buoys-icons"] })[0];
        return f ? { ...m.project(f.geometry.coordinates), id: f.properties.id } : null;
      });
      await expect.poll(drawn, { timeout: 10_000 }).not.toBeNull();
      const at = await drawn();
      await page.getByTestId("map-canvas").locator("canvas").click({ position: { x: at!.x, y: at!.y } });
      const popup = page.getByTestId("buoy-popup");
      await expect(popup).toContainText(`${at!.id} · `);
      await expect(popup).toContainText(/\d{2}:\d{2}Z · NOAA /);
      // then everything the station reported, from its own file (if NOAA answers)
      const detail = await page.request.get(`/api/premium/map/buoys/${at!.id}`);
      if (detail.ok()) {
        const d = await detail.json();
        expect(Object.keys(d.latest).sort()).toEqual(["air_f", "dew_f", "pressure", "sea_f", "vis_nmi", "water_level_ft", "waves", "wind"]);
        if (Object.values(d.latest).some(Boolean)) {
          await expect(popup).toHaveAttribute("data-detail", "on", { timeout: 15_000 });
          await expect(page.getByTestId("buoy-detail")).toContainText(/^(Sea|Air|Dew|Wind|Waves|Pressure|Visibility|Water level)/);
          await expect(popup).toContainText(/Latest \d{2}:\d{2}Z · NOAA .*· values from the last 3 h/);
        }
      } else {
        expect(detail.status()).toBe(502);
      }
      expect((await page.request.get("/api/premium/map/buoys/ZZZZ9")).status()).toBe(404);
      expect((await page.request.get("/api/premium/map/buoys/a%20b")).status()).toBe(400);
    }
    await layers.click();
    await page.getByTestId("map-layers").getByRole("switch", { name: "Buoys & coast" }).uncheck();
    await expect(caption).toHaveCount(0);
    await expect(page.getByTestId("buoy-popup")).toHaveCount(0);
    await expect(page.getByTestId("map-canvas")).toHaveAttribute("data-buoys", "off");
    await axe(page, "map buoys");
  }); // prettier-ignore

  test("phone: the tab rows scroll sideways on one line; how to read the map is closed", async ({ page }, info) => {
    await userIn(page, info, "trialing");
    await blockOpenFreeMap(page);
    await page.goto("/map");
    await expect(page.getByTestId("map-list").getByRole("button")).toHaveCount(28, { timeout: 15_000 });
    for (const name of ["Show", "Venue"]) {
      const group = page.getByRole("group", { name, exact: true });
      const buttons = await group.getByRole("button").all();
      const tops = await Promise.all(buttons.map(async (b) => Math.round((await b.boundingBox())!.y)));
      expect(new Set(tops).size, name).toBe(1); // one row
    }
    const how = page.getByTestId("map-how-to-read");
    if (info.project.name === "phone-375") {
      await expect(how).not.toHaveAttribute("open");
      await expect(how.getByText(/^Marker colour = /)).toBeHidden();
      await how.getByText("How to read the map").click();
      await expect(how.getByText(/^Marker colour = /)).toBeVisible();
      // the last tab can be scrolled to
      await page.getByRole("group", { name: "Show", exact: true }).getByRole("button", { name: "30-min change" }).click();
      await expect(page.getByTestId("map-legend")).toHaveAttribute("data-metric", "change");
    } else {
      await expect(how).toBeHidden();
      await expect(page.getByText(/^Marker colour = /).filter({ visible: true })).toHaveCount(1);
    }
  }); // prettier-ignore
});

test.describe("climate strip and release schedule (v3 Phase 13, free)", () => {
  test("KDFW: normals, tied record years, today excluded, source line, schedule", async ({ page }) => {
    await page.goto("/station/KDFW");
    const clim = page.getByTestId("climate-today");
    await clim.scrollIntoViewIfNeeded();
    await expect(clim.getByRole("heading", { name: /^Today vs climate · [A-Z][a-z]{2} \d{1,2}$/ })).toBeVisible();
    await expect(clim.getByTestId("climate-normal-high")).toHaveText(/Normal high\s*60° \(RCC-ACIS 1991–2020\)/);
    await expect(clim.getByTestId("climate-normal-low")).toHaveText(/Normal low\s*41° \(RCC-ACIS 1991–2020\)/);
    await expect(clim.getByTestId("climate-record-high")).toContainText("84° (1998, 2017)");
    await expect(clim.getByTestId("climate-record-low")).toContainText("22° (2006)");
    await expect(clim.getByTestId("climate-source")).toContainText(/Records: NOAA RCC-ACIS; normals as labelled · records since \d{4} \(NWS threaded record\)/);
    await expect(clim.getByTestId("climate-source")).toContainText("Today does not count toward a record here.");
    const sched = page.getByTestId("release-schedule");
    await expect(sched.getByTestId("release-cli_intraday")).toContainText("CLI · intraday");
    await expect(sched.getByTestId("release-cli_intraday")).toContainText(/(Next expected|Usually) 4:3\d PM CST/);
    await expect(sched).toContainText("Not an NWS schedule.");
    await expect(page.locator("body")).not.toContainText(/will settle|likely to/i);
    await axe(page, "climate strip");
  }); // prettier-ignore

  test("a station without climate data says so; no release rows", async ({ page }) => {
    await page.goto("/station/KNYC");
    const clim = page.getByTestId("climate-today");
    await clim.scrollIntoViewIfNeeded();
    await expect(clim.getByTestId("climate-none")).toBeVisible();
    await expect(page.getByTestId("release-schedule")).toContainText("No DSM or CLI reports received for this station yet.");
  }); // prettier-ignore
});

test.describe("Climate page (v3 Phase 13)", () => {
  for (const state of ["signed-out", "free"] as const) {
    test(`${state}: the free card, the locked teaser, no Premium requests`, async ({ page }, info) => {
      if (state === "free") await userIn(page, info, "free");
      const urls = recordRequests(page);
      await page.goto("/station/KDFW/climate");
      await expect(page.getByRole("heading", { level: 2, name: "Climate" })).toBeVisible();
      await expect(page.getByTestId("climate-free-normal")).toContainText("60°");
      await expect(page.getByTestId("climate-free-record-high")).toContainText("84° (1998, 2017)");
      await expect(page.getByTestId("climate-free-ytd")).toContainText(/(warmer|colder) than normal|at the normal high/);
      await expect(page.getByTestId("tab-climate-locked").getByTestId("tab-lock")).toContainText("Climate charts are Premium");
      await expect(page.getByTestId("climate-glance")).toHaveCount(0);
      expect(urls.filter((u) => u.includes("/api/premium/"))).toEqual([]);
      await axe(page, `climate ${state}`);
    }); // prettier-ignore
  }

  test("Premium: every chart with its summary or table; the range switch; the station link", async ({ page }, info) => {
    await userIn(page, info, "trialing");
    const urls = recordRequests(page);
    await page.goto("/station/KDFW");
    await page.getByTestId("climate-charts-link").click();
    await expect(page).toHaveURL(/\/station\/KDFW\/climate$/);
    const glance = page.getByTestId("climate-glance");
    await expect(glance).toBeVisible({ timeout: 15_000 });
    await expect(glance.locator("#glance-sum")).toContainText(/^Summary: \d{4} has run .+ days were warmer than normal for both the high and the low/);
    await expect(page.getByTestId("climate-howoften").locator("#hist-sum")).toContainText("History only, not a forecast.");
    // threshold control: starts at max(high so far, normal high); − / + by 2 °F, keyboard too
    const thr = page.getByTestId("climate-threshold");
    const start = Number((await thr.innerText()).match(/^(\d+)°/)![1]);
    const sum = page.getByTestId("climate-howoften-summary");
    await expect(sum).toContainText(new RegExp(`^Highs of ${start}° or more: \\d+ of \\d+ days \\(\\d+%\\)\\.`));
    await page.getByRole("button", { name: "Raise the threshold by 2 °F" }).focus();
    await page.keyboard.press("Enter");
    await expect(thr).toHaveText(`${start + 2}° or more`);
    await expect(sum).toContainText(`Highs of ${start + 2}° or more:`);
    await page.getByRole("button", { name: "Lower the threshold by 2 °F" }).click();
    await page.getByRole("button", { name: "Lower the threshold by 2 °F" }).click();
    await expect(thr).toHaveText(`${start - 2}° or more`);
    await page.getByRole("button", { name: `Back to ${start}°` }).click();
    await expect(thr).toHaveText(`${start}° or more`);
    await expect(page.getByTestId("climate-warmest").locator("tbody tr")).toHaveCount(10);
    await page.getByTestId("climate-months").getByText("Show as a table").click();
    await expect(page.getByTestId("climate-months").getByRole("table")).toContainText(/Normal/);
    const cells = page.getByTestId("climate-calendar").getByRole("listitem");
    expect(await cells.count()).toBeGreaterThanOrEqual(28);
    await expect(page.getByTestId("climate-calendar").getByRole("listitem", { name: /: high \d+°, [+−]?\d+° vs normal$/ }).first()).toBeVisible();
    await expect(page.getByTestId("climate-charts-source")).toContainText("records use the NWS threaded city record");
    await expect(page.locator("body")).not.toContainText(/will (reach|hit|settle)|likely to|expected to (reach|hit)/i);
    await axe(page, "climate premium");
    await page.getByRole("group", { name: "Range" }).getByRole("button", { name: "Last 12 months" }).click();
    await expect(page.getByRole("group", { name: "Range" }).getByRole("button", { name: "Last 12 months" })).toHaveAttribute("aria-pressed", "true");
    await expect(glance.locator("#glance-sum")).toContainText(/^Summary: The last 12 months have run/);
    expect(urls.some((u) => u.includes("/api/premium/stations/KDFW/climate?range=12m"))).toBe(true);
  }); // prettier-ignore

  test("unknown station: 404", async ({ page }) => {
    const res = await page.goto("/station/KZZZ/climate");
    expect(res?.status()).toBe(404);
  });
});

test.describe("Forecasts, rain and snow on the station page (v3 Phase 14/15)", () => {
  for (const state of ["signed-out", "free"] as const) {
    test(`${state}: locked teasers, the rain-market station, no Premium requests`, async ({ page }, info) => {
      if (state === "free") await userIn(page, info, "free");
      const urls = recordRequests(page);
      await page.goto("/station/KDFW");
      await toTab(page, "forecasts");
      // station tabs: Forecasts is a Premium tab; free and signed out get its locked box only
      await expect(page.getByTestId("tab-forecasts-locked").getByTestId("tab-lock")).toContainText("Forecast tools are Premium");
      await expect(page.getByTestId("tab-forecasts-locked")).toContainText("NBM ranges, how much higher it can get today, NWS forecast changes and model accuracy.");
      await expect(page.getByTestId("forecast-sections")).toHaveCount(0);
      await expect(page.getByTestId("fc-ranges")).toHaveCount(0);
      // Rain & snow: the free parts (rain-market station, trace note), then the locked box
      await toTab(page, "rain");
      await expect(page.getByTestId("rain-market")).toContainText("Kalshi uses KDFW (Dallas/Fort Worth)");
      await expect(page.getByTestId("rain-market")).not.toContainText("our reading");
      await expect(page.getByTestId("rain-trace-note")).toContainText('counts as 0.00 in in totals');
      await expect(page.getByTestId("tab-rain-locked").getByTestId("tab-lock")).toContainText("Rain tracking is Premium");
      await expect(page.getByTestId("rain-cards")).toHaveCount(0);
      await expect(page.getByTestId("radar")).toHaveCount(0);
      expect(urls.filter((u) => u.includes("/api/premium/"))).toEqual([]);
      await axe(page, `forecast and rain ${state}`);
    }); // prettier-ignore
  }

  test("Premium: the four forecast cards and the rain cards, each with its text, and the radar", async ({ page }, info) => {
    await userIn(page, info, "trialing");
    const urls = recordRequests(page);
    await page.goto("/station/KDFW/forecasts");
    const ranges = page.getByTestId("fc-ranges");
    await ranges.scrollIntoViewIfNeeded();
    await expect(page.getByTestId("fc-ranges-note")).toContainText("not the midnight-to-midnight climate-day high");
    await ranges.getByRole("button", { name: "Daily low" }).click();
    await expect(ranges.getByRole("button", { name: "Daily low" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("fc-ranges-note")).toContainText("overnight 12-hour minimum");
    await expect(page.getByTestId("fc-rise-sofar")).toContainText("High so far");
    await expect(page.getByTestId("fc-rise-summary")).toContainText(/^Now \d{1,2}:\d{2} [AP]M CST \(black line\)\./);
    await expect(page.getByTestId("fc-evolution-summary")).toContainText(/^Summary: /);
    const acc = page.getByTestId("fc-accuracy");
    await expect(acc.getByRole("button", { name: "Daily high, next day" })).toHaveAttribute("aria-pressed", "true");
    await acc.getByRole("button", { name: "90 days" }).click();
    await expect(page.getByTestId("fc-accuracy-note")).toContainText("Past accuracy doesn't predict the next forecast.");
    await toTab(page, "rain");
    await page.getByTestId("rain-section").scrollIntoViewIfNeeded();
    await expect(page.getByTestId("rain-today")).toContainText("Sum of hourly METAR groups");
    await expect(page.getByTestId("rain-normal")).toBeVisible();
    await expect(page.getByTestId("rain-market")).toContainText(/our reading: .* today/);
    await expect(page.getByTestId("rain-days-summary")).toContainText("days with measurable rain or snow so far");
    await expect(page.getByTestId("rain-days").getByRole("table", { includeHidden: true })).toHaveCount(1);
    await expect(page.getByTestId("rain-snow-table")).toContainText("to date");
    // the radar comes from NOAA: the loop, or a plain note when NOAA can't be reached
    const radar = page.getByTestId("radar");
    await expect(radar).toContainText("a picture of rain, not an official measurement");
    await expect(radar.getByTestId("radar-loop").or(radar.getByText(/radar picture|no radar frames/i))).toBeVisible({ timeout: 15_000 });
    if (await radar.getByTestId("radar-loop").count()) {
      await expect(radar.getByTestId("radar-play")).toHaveText("Play"); // no autoplay
      await expect(radar.getByRole("group", { name: "Radar frame" }).getByRole("button").last()).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByTestId("radar-time")).toContainText("latest");
    }
    for (const part of ["forecast/ranges", "forecast/rise", "forecast/evolution", "forecast/accuracy", "precip", "radar"]) {
      expect(urls.some((u) => u.includes(`/api/premium/stations/KDFW/${part}`)), part).toBe(true);
    }
    await expect(page.locator("body")).not.toContainText(/will (reach|hit|settle)|likely to|expected to (reach|hit)|you should/i);
    await axe(page, "forecast and rain premium");
  }); // prettier-ignore

  test("Chicago: Kalshi's rain market is on KORD, so KMDW points there", async ({ page }) => {
    await page.goto("/station/KMDW/rain"); // a free part of the Rain & snow tab
    const m = page.getByTestId("rain-market");
    await m.scrollIntoViewIfNeeded();
    await expect(m).toContainText("Kalshi's Chicago rain market uses KORD (O'Hare)");
    await expect(m.getByRole("link", { name: "KORD" })).toHaveAttribute("href", "/station/KORD");
  });
});

test.describe("sea-breeze panel (v3 Phase 16)", () => {
  test("signed out: the Satellite & sea tab's locked box on coastal stations only, no Premium requests", async ({ page }) => {
    const urls = recordRequests(page);
    await page.goto("/station/KLAX/satellite");
    await expect(page.getByTestId("tab-satellite-locked").getByRole("heading", { level: 2, name: "Satellite & sea" })).toBeVisible();
    await expect(page.getByTestId("tab-satellite-locked").getByTestId("tab-lock")).toContainText("Satellite & sea are Premium");
    await expect(page.getByTestId("tab-satellite-locked")).toContainText("Satellite cloud loop and the sea-breeze panel.");
    await expect(page.getByTestId("sea-breeze-cards")).toHaveCount(0);
    expect(urls.filter((u) => u.includes("/api/premium/"))).toEqual([]);
    await axe(page, "sea breeze signed-out");
    await page.goto("/station/KMDW/satellite");
    await expect(page.getByTestId("tab-satellite-locked").getByTestId("tab-lock")).toContainText("Satellite & lake are Premium");
    await page.goto("/station/KDFW/satellite");
    await expect(page.getByTestId("tab-satellite-locked").getByTestId("tab-lock")).toContainText("Satellite is Premium");
    expect((await page.request.get("/api/premium/stations/KDFW/sea-breeze")).status()).toBe(404);
  }); // prettier-ignore

  test("Premium: wind at the station, the water station's readings, the rose and 24 hours of wind, each with its source", async ({ page }, info) => {
    await userIn(page, info, "trialing");
    await page.goto("/station/KLAX");
    await toTab(page, "satellite");
    const sb = page.getByTestId("sea-breeze");
    await sb.scrollIntoViewIfNeeded();
    await expect(page.getByTestId("sea-breeze-cards")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("sb-wind")).toContainText("Wind at KLAX");
    // the seeded 5-minute data: wind from the south, 8 kt (S = 180°: water on the Santa Monica Bay side)
    await expect(page.getByTestId("sb-wind")).toContainText(/S 8 kt[\s\S]*Off the water · \d+% of the 50 km upwind is water/);
    await expect(page.getByTestId("sb-sea")).toContainText("Sea temperature");
    await expect(page.getByTestId("sb-sea")).toContainText(/Santa Monica Pier(: no reading in the last 3 hours| · 12\.9 km NW · )/);
    await expect(page.getByTestId("sb-diff")).toContainText("Air minus sea");
    await expect(page.getByTestId("sb-water-wind")).toContainText("Wind at the water");
    await expect(page.getByTestId("sb-rose-summary")).toContainText("Mostly water when the wind is from S–W.");
    await expect(page.getByTestId("sb-rose-arrow")).toBeAttached();
    await expect(page.getByTestId("sb-chart-summary")).toContainText(/Off the water in \d+ of \d+ readings/);
    await expect(page.getByTestId("sb-source")).toContainText("NOAA National Data Buoy Center, station ICAC1 (NOAA NOS), Santa Monica Pier, 12.9 km NW of KLAX");
    await expect(page.getByTestId("sb-source")).toContainText("Wind at KLAX: 5-minute ASOS data (FAA ASOS via NOAA MADIS).");
    await expect(page.getByTestId("sb-source")).toContainText("it tells where the air came from, not whether a sea breeze has formed.");
    const body = await (await page.request.get("/api/premium/stations/KLAX/sea-breeze")).json();
    expect(body).toMatchObject({ station_id: "KLAX", kind: "sea", upwind_km: 50, step_deg: 10, water: { id: "ICAC1" } });
    expect(body.water_share).toHaveLength(36);
    expect(body.wind.length).toBeGreaterThan(100);
    await axe(page, "sea breeze premium");
  }); // prettier-ignore
});

test.describe("readings at the water, Satellite & sea tab (owner 2026-12-11)", () => {
  test("Premium: the water station and the offshore buoy, every value with its time and source", async ({ page }, info) => {
    await userIn(page, info, "trialing");
    await page.goto("/station/KLAX/satellite");
    const sec = page.getByTestId("water-readings");
    await sec.scrollIntoViewIfNeeded();
    await expect(sec.getByRole("heading", { level: 2, name: "Readings at the water" })).toBeVisible();
    const pier = page.getByTestId("water-card-ICAC1");
    const buoy = page.getByTestId("water-card-46025");
    await expect(pier).toContainText("SEA-BREEZE WATER STATION");
    await expect(pier).toContainText("Santa Monica Pier");
    await expect(pier).toContainText(/ICAC1 · 13 km NW of KLAX · NOAA NOS/);
    await expect(buoy).toContainText("OFFSHORE BUOY");
    await expect(buoy).toContainText(/46025 · 66 km [A-Z]+ of KLAX · NOAA NDBC/);
    // NOAA reachable: the readings, newest time and source; otherwise the card says so
    for (const card of [pier, buoy]) {
      await expect(card.getByTestId("water-card-lines").or(card.getByTestId("water-card-none")).or(card.getByText(/unavailable|couldn/i))).toBeVisible({ timeout: 20_000 });
      if (await card.getByTestId("water-card-lines").count()) {
        await expect(card.getByTestId("water-card-lines")).toContainText(/^(Sea|Air|Dew|Wind|Waves|Pressure|Visibility|Water level)/);
        await expect(card).toContainText(/Latest \d{1,2}:\d{2} [AP]M · NOAA (NOS via NOAA NDBC|NDBC)/);
      }
    }
    await expect(page.getByTestId("water-readings-source")).toContainText("Each value is the station's newest in the last 3 hours");
    await expect(page.getByTestId("water-readings-no-buoy")).toHaveCount(0);
    await axe(page, "water readings");
    // Boston: the offshore buoy is also the sea-breeze station, one card
    await page.goto("/station/KBOS/satellite");
    await expect(page.getByTestId("water-card-44013")).toContainText("OFFSHORE BUOY · SEA-BREEZE STATION");
    await expect(page.locator('section[data-testid^="water-card-"]')).toHaveCount(1);
    // Miami: no NOAA offshore buoy reporting, said so with the date checked
    await page.goto("/station/KMIA/satellite");
    await expect(page.getByTestId("water-readings-no-buoy")).toContainText(/No NOAA offshore buoy within 150 km .* Checked \d{4}-\d{2}-\d{2}\./);
    // Chicago: on the lake; inland: no section
    await page.goto("/station/KORD/satellite");
    await expect(page.getByTestId("water-readings").getByRole("heading", { level: 2, name: "Readings on the lake" })).toBeVisible();
    await page.goto("/station/KDFW/satellite");
    await expect(page.getByTestId("cloud-source")).toBeVisible();
    await expect(page.getByTestId("water-readings")).toHaveCount(0);
  }); // prettier-ignore

  test("free and signed out: no readings and no request", async ({ page }) => {
    const urls = recordRequests(page);
    await page.goto("/station/KLAX/satellite");
    await expect(page.getByTestId("tab-satellite-locked")).toBeVisible();
    await expect(page.getByTestId("water-readings")).toHaveCount(0);
    expect(urls.filter((u) => u.includes("/api/premium/"))).toEqual([]);
  }); // prettier-ignore
});

test.describe("satellite loop (v3 Phase 16)", () => {
  test("signed out: the Satellite tab's locked box, no Premium requests", async ({ page }) => {
    const urls = recordRequests(page);
    await page.goto("/station/KDFW/satellite");
    await expect(page.getByTestId("tab-satellite-locked").getByRole("heading", { level: 2, name: "Satellite" })).toBeVisible();
    await expect(page.getByTestId("tab-satellite-locked").getByTestId("tab-lock")).toContainText("Satellite is Premium");
    await expect(page.getByTestId("cloud-loop")).toHaveCount(0);
    expect(urls.filter((u) => u.includes("/api/premium/"))).toEqual([]);
    await axe(page, "satellite signed-out");
  }); // prettier-ignore

  test("Premium: 12 frames 15 minutes apart, infrared and visible, play/pause, captioned", async ({ page }, info) => {
    await userIn(page, info, "trialing");
    await page.goto("/station/KDFW");
    await toTab(page, "satellite");
    const sat = page.getByTestId("satellite");
    await sat.scrollIntoViewIfNeeded();
    await expect(page.getByTestId("cloud-source")).toContainText("Satellite: NOAA nowCOAST, GOES East & West infrared and visible imagery");
    await expect(page.getByTestId("cloud-source")).toContainText("a picture of clouds, not an official observation");
    const body = await (await page.request.get("/api/premium/stations/KDFW/clouds")).json();
    if (!body.frames) return; // NOAA unreachable: the route answered 502 and the page says so
    expect(body.frames.length).toBeGreaterThanOrEqual(10);
    expect(body.frames.length).toBeLessThanOrEqual(12);
    expect(body.sun).toHaveLength(body.frames.length);
    const steps = body.frames.slice(1).map((t: string, i: number) => (Date.parse(t) - Date.parse(body.frames[i])) / 60_000);
    for (const m of steps) expect(m % 15 === 0 || Math.abs(m - 15) <= 3).toBe(true);
    const loop = page.getByTestId("cloud-loop");
    await expect(loop).toBeVisible();
    // the page starts on visible by day and on infrared at night
    await expect(loop).toHaveAttribute("data-kind", body.sun.at(-1) >= 10 ? "vis" : "ir");
    await expect(page.getByTestId("cloud-time")).toContainText("· latest");
    await expect(loop.getByRole("group", { name: "Satellite frame" }).getByRole("button")).toHaveCount(body.frames.length);
    await loop.getByRole("button", { name: "Infrared (day and night)" }).click();
    await expect(loop).toHaveAttribute("data-kind", "ir");
    await expect(page.getByTestId("cloud-summary")).toContainText(/infrared shows cloud over \d+% of the area within 50 km of KDFW/, { timeout: 20_000 });
    await loop.getByRole("button", { name: "Visible (daytime)" }).click();
    await expect(loop).toHaveAttribute("data-kind", "vis");
    await page.getByTestId("cloud-play").click();
    await expect(page.getByTestId("cloud-play")).toHaveText("Pause");
    await expect(page.getByTestId("cloud-summary")).toContainText("Playing");
    await page.getByTestId("cloud-play").click();
    await loop.getByRole("button", { name: /^Frame / }).first().click();
    await expect(page.getByTestId("cloud-time")).not.toContainText("latest");
    const png = await page.request.get(`/api/premium/stations/KDFW/clouds/frame?t=${encodeURIComponent(body.frames[0])}&kind=ir`);
    if (png.ok()) expect(png.headers()["content-type"]).toBe("image/png");
    expect((await page.request.get(`/api/premium/stations/KDFW/clouds/frame?t=${encodeURIComponent(body.frames[0])}&kind=xx`)).status()).toBe(400);
    await axe(page, "satellite premium");
  }); // prettier-ignore
});

// ---------------------------------------------------------------- station tabs (owner 2026-12-09)

const TABS = [
  { slug: "", name: "Overview", premium: false, lock: null },
  { slug: "/observations", name: "Observations", premium: false, lock: null },
  { slug: "/forecasts", name: "Forecasts", premium: true, lock: "Forecast tools are Premium" },
  { slug: "/nearby", name: "Nearby", premium: true, lock: "See what's happening around KLAX" },
  { slug: "/climate", name: "Climate", premium: true, lock: "Climate charts are Premium" },
  { slug: "/rain", name: "Rain & snow", premium: true, lock: "Rain tracking is Premium" },
  {
    slug: "/satellite",
    name: "Satellite & sea",
    premium: true,
    lock: "Satellite & sea are Premium",
  },
  { slug: "/history", name: "History", premium: true, lock: "Replay any past day" },
] as const;

test.describe("station tabs (owner 2026-12-09)", () => {
  for (const state of ["signed-out", "free", "expired", "trialing"] as const) {
    test(`${state}: every tab, its title, canonical, tab bar, content or lock`, async ({ page }, info) => {
      test.setTimeout(120_000);
      const premium = state === "trialing";
      if (state !== "signed-out") await userIn(page, info, state);
      const urls = recordRequests(page);
      for (const t of TABS) {
        await page.goto(`/station/KLAX${t.slug}`);
        const label = t.name;
        await expect(page).toHaveTitle(t.slug ? `KLAX ${label} | Soraventiq` : /^KLAX Los Angeles Intl — live METAR/);
        await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `https://soraventiq.com/station/KLAX${t.slug}`);
        await expect(page.getByRole("heading", { level: 1, name: "KLAX" })).toBeVisible();
        const nav = page.getByRole("navigation", { name: "Station sections" });
        await expect(nav.getByRole("link")).toHaveCount(8);
        await expect(nav.getByRole("link", { name: new RegExp(`^${label.replace("&", "\\&")}`) })).toHaveAttribute("aria-current", "page");
        await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
        // PREMIUM tags: free and signed-out only
        await expect(nav.getByText("PREMIUM", { exact: true })).toHaveCount(premium ? 0 : 6);
        if (t.lock) {
          const key = t.slug.slice(1);
          if (premium) await expect(page.getByTestId(`tab-${key}-locked`)).toHaveCount(0);
          else {
            await expect(page.getByTestId(`tab-${key}-locked`).getByTestId("tab-lock")).toContainText(t.lock);
            // the shared trial button: "Start 7-day free trial", or a subscribe link once the trial is used
            await expect(page.getByTestId(`tab-${key}-locked`).getByTestId("tab-lock").locator("a, button").first()).toBeVisible();
            if (state !== "expired") await expect(page.getByTestId(`tab-${key}-locked`).getByTestId("tab-lock")).toContainText("Start 7-day free trial");
          }
        }
      }
      // free and signed-out: not one Premium request on any tab
      if (!premium) expect(urls.filter((u) => u.includes("/api/premium/"))).toEqual([]);
      else expect(urls.some((u) => u.includes("/api/premium/stations/KLAX/glance"))).toBe(true);
    }); // prettier-ignore
  }

  test("free parts stay free on Rain & snow, Nearby and Climate (no values), and on the Overview", async ({ page }) => {
    const urls = recordRequests(page);
    await page.goto("/station/KDFW");
    await expect(page.getByTestId("overview-rain-market")).toContainText("Rain markets: Kalshi uses KDFW (Dallas/Fort Worth)");
    await expect(page.getByTestId("premium-tabs-upsell")).toContainText("Premium adds 6 more tabs for this station");
    await page.goto("/station/KDFW/rain");
    const rain = page.getByTestId("tab-rain-free");
    await expect(rain.getByTestId("rain-market")).toContainText("Kalshi uses KDFW (Dallas/Fort Worth)");
    await expect(rain.getByTestId("rain-market")).not.toContainText("our reading");
    await expect(rain.getByTestId("rain-trace-note")).toContainText("counts as 0.00 in in totals");
    await page.goto("/station/KDFW/nearby");
    const near = page.getByTestId("tab-nearby-free");
    await expect(near.getByTestId("nearby")).toContainText("km");
    await expect(near.getByTestId("nearby")).not.toContainText(/\d+°/); // names and distances only
    await page.goto("/station/KDFW/climate");
    const clim = page.getByTestId("tab-climate-free");
    await expect(clim.getByTestId("climate-free-normal")).toBeVisible();
    await expect(clim.getByTestId("climate-free-record-high")).toBeVisible();
    await expect(page.getByTestId("tab-climate-locked").getByTestId("tab-lock")).toContainText("Climate charts are Premium");
    expect(urls.filter((u) => u.includes("/api/premium/"))).toEqual([]);
    await axe(page, "climate tab free");
  }); // prettier-ignore

  test("Overview, Premium: At a glance, four tiles to the tabs, one Premium call", async ({ page }, info) => {
    await userIn(page, info, "trialing");
    const urls = recordRequests(page);
    await page.goto("/station/KLAX");
    const g = page.getByTestId("at-a-glance");
    await expect(g.getByRole("heading", { name: "At a glance" })).toBeVisible();
    await expect(page.getByTestId("premium-tabs-upsell")).toHaveCount(0);
    for (const [id, href] of [["glance-nearby", "nearby"], ["glance-forecast", "forecasts"], ["glance-rain", "rain"], ["glance-sky", "satellite"]]) {
      await expect(page.getByTestId(id)).toHaveAttribute("href", `/station/KLAX/${href}`);
    }
    await expect(page.getByTestId("glance-rain")).toContainText(/(\d\.\d\d in|T|M) today/);
    await expect(page.getByTestId("glance-sky")).toContainText(/Sea (\d+°F|—) · /);
    const body = await (await page.request.get("/api/premium/stations/KLAX/glance")).json();
    expect(Object.keys(body).sort()).toEqual(["forecast", "nearby", "rain", "sky", "station_id"]);
    expect(body.sky?.kind ?? "coastal").toBe("coastal");
    expect(urls.filter((u) => /\/api\/premium\/stations\/KLAX\/(nearby|precip|forecast|sea-breeze)/.test(u))).toEqual([]); // the tiles' sources stay on the server
    await page.getByTestId("glance-rain").click();
    await expect(page).toHaveURL(/\/station\/KLAX\/rain$/);
    await axe(page, "rain tab premium");
  }); // prettier-ignore

  test("addresses: unknown tab and station 404, lower case redirects with the tab, inland and lake names", async ({ page, request }) => {
    expect((await request.get("/station/KLAX/radar")).status()).toBe(404);
    expect((await request.get("/station/KZZZ/rain")).status()).toBe(404);
    const r = await request.get("/station/klax/forecasts", { maxRedirects: 0 });
    expect(r.status()).toBe(308);
    expect(r.headers()["location"]).toMatch(/\/station\/KLAX\/forecasts$/);
    await page.goto("/station/KDFW/satellite");
    await expect(page).toHaveTitle("KDFW Satellite | Soraventiq");
    await expect(page.getByRole("navigation", { name: "Station sections" }).getByRole("link", { name: /^Satellite( PREMIUM)?$/ })).toHaveAttribute("aria-current", "page");
    await page.goto("/station/KORD/satellite");
    await expect(page).toHaveTitle("KORD Satellite & lake | Soraventiq");
    const sm = await (await request.get("/sitemap.xml")).text();
    expect(sm.match(/\/station\/K[A-Z0-9]{3}</g)?.length).toBe(28);
    expect(sm).not.toMatch(/\/station\/K[A-Z0-9]{3}\/(observations|forecasts|nearby|climate|rain|satellite)/);
  }); // prettier-ignore

  test("old anchors forward to their tab", async ({ page }) => {
    for (const [hash, slug] of [["nearby", "nearby"], ["rain", "rain"], ["forecasts", "forecasts"], ["sea-breeze", "satellite"], ["climate", "climate"]]) {
      await page.goto(`/station/KMIA#${hash}`);
      await expect(page).toHaveURL(new RegExp(`/station/KMIA/${slug}$`));
    }
    await page.goto("/station/KMIA#main");
    await expect(page).toHaveURL(/\/station\/KMIA#main$/); // not a section: stays
  }); // prettier-ignore

  test("keyboard and screen reader: real links in a named nav, Enter opens a tab, the back button returns", async ({ page }) => {
    await page.goto("/station/KDFW");
    const nav = page.getByRole("navigation", { name: "Station sections" });
    const forecasts = nav.getByRole("link", { name: /^Forecasts/ });
    await forecasts.focus();
    await expect(forecasts).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(nav.getByRole("link", { name: /^Nearby/ })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/station\/KDFW\/nearby$/);
    await expect(nav.getByRole("link", { name: /^Nearby/ })).toHaveAttribute("aria-current", "page");
    await page.goBack();
    await expect(page).toHaveURL(/\/station\/KDFW$/);
    await expect(nav.getByRole("link", { name: "Overview" })).toHaveAttribute("aria-current", "page");
    await axe(page, "overview signed out");
  }); // prettier-ignore

  test("polling: only the open tab polls; switching tabs and hiding the page stop it", async ({ page }, info) => {
    await userIn(page, info, "trialing");
    await page.addInitScript(() => window.localStorage.setItem("ef:poll-ms", "2000")); // the shortest the hook allows
    const hits: Record<string, number> = { nearby: 0, precip: 0 };
    page.on("request", (r) => {
      if (/\/api\/premium\/stations\/KDFW\/nearby$/.test(r.url())) hits.nearby!++;
      if (/\/api\/premium\/stations\/KDFW\/precip$/.test(r.url())) hits.precip!++;
    });
    await page.goto("/station/KDFW/nearby");
    await expect.poll(() => hits.nearby, { timeout: 10_000 }).toBeGreaterThanOrEqual(3);
    expect(hits.precip).toBe(0); // other tabs' data is never asked for
    await page.getByRole("navigation", { name: "Station sections" }).getByRole("link", { name: /^Rain/ }).click();
    await expect(page).toHaveURL(/\/rain$/);
    await expect.poll(() => hits.precip, { timeout: 8_000 }).toBeGreaterThanOrEqual(1);
    const nearbyAtSwitch = hits.nearby;
    await page.waitForTimeout(4_000);
    expect(hits.nearby).toBe(nearbyAtSwitch); // the old tab stopped
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    const precipHidden = hits.precip;
    await page.waitForTimeout(4_000);
    expect(hits.precip).toBe(precipHidden); // hidden: no polling
  }); // prettier-ignore

  test("no blank space under the footer: hidden tables don't stretch the page (owner 2026-12-11)", async ({ page }, info) => {
    await userIn(page, info, "trialing");
    for (const [path, ready] of [["/station/KLAX/satellite", "sb-chart-summary"], ["/station/KDFW/rain", "rain-days-summary"]] as const) {
      await page.goto(path);
      await expect(page.getByTestId(ready)).toBeVisible({ timeout: 20_000 });
      const { scroll, footer } = await page.evaluate(() => ({
        scroll: document.documentElement.scrollHeight,
        footer: Math.ceil(document.querySelector("footer")!.getBoundingClientRect().bottom + window.scrollY),
      }));
      expect(scroll, path).toBeLessThanOrEqual(footer + 2);
    }
  }); // prettier-ignore

  test("sticky: on desktop the station band sticks, on phones only the tab bar", async ({ page }) => {
    await page.goto("/station/KDFW/observations");
    await page.evaluate(() => window.scrollTo(0, 1500));
    await page.waitForTimeout(300);
    const bar = await page.getByTestId("station-tabs-bar").boundingBox();
    expect(Math.round(bar!.y)).toBeLessThanOrEqual(isPhone(page) ? 0 : 120);
    const head = page.getByTestId("station-head");
    if (isPhone(page)) await expect(head).not.toBeInViewport();
    else await expect(head).toBeInViewport();
  }); // prettier-ignore
});

// ---------------------------------------------------------------- v4 Part A: watchlist

const ORIGIN = { Origin: "http://localhost:3000" };

test.describe("watchlist (v4 Part A)", () => {
  for (const state of ["signed-out", "free"] as const) {
    test(`${state}: the lock, a locked star, 403 on every route, no Premium request or data`, async ({ page, request }, info) => {
      if (state === "free") await userIn(page, info, "free");
      const api = state === "free" ? page.request : request;
      const urls = recordRequests(page);
      await page.goto("/watchlist");
      await expect(page.getByRole("heading", { level: 1, name: "My watchlist" })).toBeVisible();
      await expect(page.getByTestId("watchlist-locked")).toContainText("Your own live board of stations");
      await expect(page.getByTestId("watchlist-locked")).toContainText("Pick up to 12 stations and see now, high, low, 30-minute change, NBM range and rain on one screen. Saved to your account.");
      if (!isPhone(page)) await expect(page.getByRole("navigation", { name: "Main" }).getByTestId("watchlist-pill")).toHaveAttribute("data-state", "locked");
      await page.goto("/station/KDFW/rain");
      await expect(page.getByTestId("watch-star")).toHaveAttribute("data-state", "locked");
      await expect(page.getByTestId("watch-star")).toHaveAttribute("href", "/pricing");
      expect(urls.filter((u) => u.includes("/api/premium/"))).toEqual([]);
      for (const [method, path, data] of [
        ["GET", "/api/premium/watchlist", undefined], ["GET", "/api/premium/watchlist?only=ids", undefined],
        ["POST", "/api/premium/watchlist", { station_id: "KDFW" }], ["DELETE", "/api/premium/watchlist/KDFW", undefined],
        ["PATCH", "/api/premium/watchlist/order", { ids: ["KDFW"] }],
      ] as const) {
        const r = await api.fetch(path, { method, headers: ORIGIN, data });
        expect(r.status(), `${method} ${path}`).toBe(403);
        expect(r.headers()["cache-control"]).toBe("private, no-store");
      }
      for (const headers of [{}, { RSC: "1" }] as Record<string, string>[]) {
        const html = await (await api.get("/watchlist", { headers })).text();
        for (const m of ["NBM most likely", "Rain today", "watch-card-", "UPWIND"]) expect(html, m).not.toContain(m);
      }
      await axe(page, `watchlist star ${state}`);
    }); // prettier-ignore
  }

  test("Premium: empty board, add, cards, badge, table, reorder, remove, limit of 12, the star", async ({ page }, info) => {
    test.setTimeout(120_000);
    const email = await userIn(page, info, "trialing");
    await page.goto("/watchlist");
    const empty = page.getByTestId("watchlist-empty");
    await expect(empty).toContainText("Star stations to build your board");
    await expect(empty.getByRole("button")).toHaveCount(3);
    await expect(empty.getByRole("button").first()).toContainText("KLAX");
    await axe(page, "watchlist empty");
    // add: a suggestion, then by search (keyboard)
    await empty.getByRole("button", { name: /KMIA/ }).click();
    await expect(page.getByTestId("watch-card-KMIA")).toBeVisible();
    const add = page.getByTestId("watchlist-add");
    await add.fill("KDF");
    await expect(page.getByRole("option", { name: /KDFW/ })).toContainText("Kalshi");
    await add.press("Enter");
    await expect(page.getByTestId("watch-card-KDFW")).toBeVisible();
    await expect(page.getByTestId("watchlist-count")).toContainText("2 of 12 stations · live, updates every 60 s");
    // the API: duplicate 409, unknown 400, a nearby station 201
    const post = (sid: string) => page.request.post("/api/premium/watchlist", { headers: ORIGIN, data: { station_id: sid } });
    expect((await post("KDFW")).status()).toBe(409);
    expect((await post("KZZZ")).status()).toBe(400);
    expect((await post("KDTO")).status()).toBe(201);
    await page.reload();
    // the KDFW card: every field, the Phase 12 upwind notice (seed: KDTO dropped with the wind turning north)
    const dfw = page.getByTestId("watch-card-KDFW");
    await expect(dfw.getByRole("link", { name: "KDFW" })).toHaveAttribute("href", "/station/KDFW");
    await expect(dfw.getByTestId("upwind-badge")).toHaveText("UPWIND DROP");
    await expect(dfw.getByTestId("upwind-badge")).toHaveAttribute("title", /^KDTO dropped \d+° in \d+ min/);
    await expect(dfw).toContainText(/\d+°F/);
    await expect(dfw).toContainText("High");
    await expect(dfw).toContainText("30 min");
    await expect(dfw).toContainText(/NBM most likely: (\d+–\d+° · \d+%|\d+° or (below|above) · \d+%|—)/);
    await expect(dfw).toContainText(/Rain today: (\d\.\d\d in|T \(trace\)|M|—)/);
    await expect(dfw).toContainText(/Kalshi.* · (delayed · )?updated /);
    const dto = page.getByTestId("watch-card-KDTO");
    await expect(dto.getByRole("link")).toHaveCount(0); // a nearby station has no station page
    await expect(dto).toContainText("Nearby station");
    await expect(dto).toContainText("NBM most likely: —");
    await axe(page, "watchlist cards");
    // table view, remembered
    await page.getByRole("group", { name: "View" }).getByRole("button", { name: "Table" }).click();
    await page.reload();
    await expect(page.getByTestId("watchlist-table")).toBeVisible();
    // phones: the table scrolls sideways inside its box; the page itself never gets wider
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
    const rows = page.getByTestId("watchlist-table").locator("tbody tr");
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toHaveAttribute("data-testid", "watch-row-KMIA");
    await page.getByRole("button", { name: "Move KDFW up" }).click();
    await expect(rows.nth(0)).toHaveAttribute("data-testid", "watch-row-KDFW");
    await expect(page.getByRole("button", { name: "Move KDFW up" })).toBeDisabled();
    await page.getByRole("button", { name: "Remove KDTO" }).click();
    await expect(rows).toHaveCount(2);
    await axe(page, "watchlist table");
    // reorder must list exactly the stations there
    const patch = (ids: string[]) => page.request.patch("/api/premium/watchlist/order", { headers: ORIGIN, data: { ids } });
    expect((await patch(["KMIA"])).status()).toBe(400);
    expect((await patch(["KMIA", "KDFW"])).status()).toBe(200);
    expect((await page.request.delete("/api/premium/watchlist/KAUS", { headers: ORIGIN })).status()).toBe(404);
    // a write from another site is refused
    expect((await page.request.post("/api/premium/watchlist", { headers: { Origin: "https://evil.example" }, data: { station_id: "KAUS" } })).status()).toBe(403);
    // limit of 12: ten more fill it, the thirteenth is refused
    for (const sid of ["KATL", "KAUS", "KBOS", "KBNA", "KCLT", "KDAL", "KDCA", "KDEN", "KDTW", "KHOU"]) expect((await post(sid)).status(), sid).toBe(201);
    expect((await post("KJAX")).status()).toBe(422);
    await page.reload();
    await expect(page.getByTestId("watchlist-count")).toContainText("12 of 12 stations");
    await page.getByRole("group", { name: "View" }).getByRole("button", { name: "Cards" }).click();
    await expect(page.getByTestId("watchlist-add-card")).toHaveCount(0);
    await expect(page.getByTestId("watchlist-add")).toBeDisabled();
    // the station page star: full on a station not listed, a toggle on one that is
    await page.goto("/station/KJAX");
    await expect(page.getByTestId("watch-star")).toHaveAttribute("data-state", "full");
    await expect(page.getByTestId("watch-star")).toHaveText("Watchlist full (12)");
    await expect(page.getByTestId("watch-star")).toHaveAttribute("href", "/watchlist");
    await page.goto("/station/KAUS/forecasts");
    const star = page.getByTestId("watch-star");
    await expect(star).toHaveAttribute("aria-pressed", "true");
    await expect(star).toHaveText("On your watchlist");
    await star.click();
    await expect(star).toHaveAttribute("aria-pressed", "false");
    await expect(star).toHaveText("Add to watchlist");
    await star.click();
    await expect(star).toHaveAttribute("aria-pressed", "true");
    // deleting the account takes its watchlist with it
    const uid = await userIdFor(email);
    expect(await watchlistRows(uid)).toBe(12);
    await page.goto("/account");
    await page.getByRole("button", { name: "Delete account" }).click();
    await page.getByRole("button", { name: "Delete my account permanently" }).click();
    await expect(page).toHaveURL(/\/\?account=deleted/);
    expect(await watchlistRows(uid)).toBe(0);
  }); // prettier-ignore

  test("polls every interval while visible, pauses when hidden", async ({ page }, info) => {
    await userIn(page, info, "trialing");
    await page.addInitScript(() => window.localStorage.setItem("ef:poll-ms", "2000"));
    expect((await page.request.post("/api/premium/watchlist", { headers: ORIGIN, data: { station_id: "KDFW" } })).status()).toBe(201);
    let hits = 0;
    page.on("request", (r) => { if (/\/api\/premium\/watchlist$/.test(r.url())) hits++; });
    await page.goto("/watchlist");
    await expect(page.getByTestId("watch-card-KDFW")).toBeVisible();
    await expect.poll(() => hits, { timeout: 10_000 }).toBeGreaterThanOrEqual(3);
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    const hidden = hits;
    await page.waitForTimeout(4_500);
    expect(hits).toBe(hidden);
  }); // prettier-ignore
});

test("watchlist: the + tile opens the full station list, no typing needed", async ({ page }, info) => {
  await userIn(page, info, "trialing");
  await page.goto("/watchlist");
  await page.getByTestId("watchlist-empty").getByRole("button").first().click(); // one suggested station
  await page.getByTestId("watchlist-add-card").click();
  const list = page.getByTestId("watchlist-options");
  await expect(list).toBeVisible();
  expect(await list.getByRole("option").count()).toBe(registry.stations.length); // every settlement station
  await expect(list.getByRole("option").first()).toBeVisible();
  const pick = list.getByRole("option", { name: /^KPHL/ });
  await pick.scrollIntoViewIfNeeded();
  await pick.click();
  await expect(page.getByTestId("watch-card-KPHL")).toBeVisible();
  await expect(list).toHaveCount(0);
  await page.getByTestId("watchlist-add").fill("Phila");
  await expect(page.getByRole("option", { name: /^KPHL/ })).toContainText("on your list");
}); // prettier-ignore

// ---------------------------------------------------------------- v4 Part B: sun & sky

/** Only in the Premium sky response or its rendering (the free card has sun times only). */
const SKY_MARKERS = ["sky_now", "nbm_sky_pct", "usual_high", "usual time of high", "sky-row", "temp-lines", "NBM shows", "Highest METAR so far", "sun-line-sky"]; // prettier-ignore

test.describe("sun & sky (v4 Part B)", () => {
  for (const state of ["signed-out", "free"] as const) {
    test(`${state}: sun times and the lock, no sky data anywhere, 403`, async ({ page, request }, info) => {
      if (state === "free") await userIn(page, info, "free");
      const api = state === "free" ? page.request : request;
      const urls = recordRequests(page);
      await page.goto("/station/KDFW");
      const card = page.getByTestId("sun-sky");
      await expect(card.getByRole("heading", { name: "Sun & sky today · KDFW" })).toBeVisible();
      await expect(card.getByTestId("daylight-left")).toContainText(/Daylight (left|today)/);
      await expect(card.getByTestId("sun-height")).toContainText(/peak today \d+° at \d{1,2}:\d{2} [AP]M/);
      await expect(card.getByTestId("sky-now")).toContainText("Locked");
      await expect(card.getByTestId("clouds-rest")).toContainText("Locked");
      await expect(card.getByTestId("sun-lock")).toContainText("Hour-by-hour sky and temperature are Premium");
      await expect(card.getByTestId("sun-summary")).toHaveText(/^Summary: .* Sun times: NOAA solar calculation\.$/);
      await expect(card.getByTestId("sky-row")).toHaveCount(0);
      await expect(page.getByTestId("sun-line")).toHaveText(/^☀ \d{1,2}:\d{2} [AP]M – \d{1,2}:\d{2} [AP]M · /);
      await expect(page.getByTestId("sun-line-sky")).toHaveCount(0);
      const chart = card.getByTestId("sun-chart");
      await expect(chart).toHaveAttribute("role", "img");
      await expect(chart).toHaveAttribute("aria-labelledby", "sun-sum-KDFW");
      await page.goto("/station/KDFW/rain"); // the header line on another tab
      await expect(page.getByTestId("sun-line")).toBeVisible();
      expect(urls.filter((u) => u.includes("/api/premium/"))).toEqual([]);
      const r = await api.get("/api/premium/stations/KDFW/sky");
      expect(r.status()).toBe(403);
      expect(r.headers()["cache-control"]).toBe("private, no-store");
      for (const path of ["/station/KDFW", "/station/KDFW/rain"]) {
        for (const headers of [{}, { RSC: "1" }] as Record<string, string>[]) {
          const html = await (await api.get(path, { headers })).text();
          for (const m of SKY_MARKERS) expect(html, `${path} ${m}`).not.toContain(m);
        }
      }
      await page.goto("/station/KDFW");
      await expect(page.getByTestId("sun-lock")).toBeVisible();
      await axe(page, `sun & sky ${state}`);
    }); // prettier-ignore
  }

  test("Premium: tiles, 24-hour sky row (METAR past, NBM future), temperatures, usual high, header sky", async ({ page }, info) => {
    await userIn(page, info, "trialing");
    await page.goto("/station/KDFW");
    const card = page.getByTestId("sun-sky");
    await expect(card.getByTestId("sky-now")).toContainText(/(Clear|Few clouds|Scattered clouds|Broken clouds|Overcast)/);
    await expect(card.getByTestId("sky-now")).toContainText(/METAR \d{1,2}:53 [AP]M · (CLR|FEW\d{3}|SCT\d{3}|BKN\d{3}|OVC\d{3})/);
    await expect(card.getByTestId("clouds-rest")).toContainText(/\d+–\d+%|\d+%/);
    await expect(card.getByTestId("clouds-rest")).toContainText(/NBM \d{2}:00Z forecast, peak \d{1,2}:00 [AP]M/);
    await expect(card.getByTestId("sun-lock")).toHaveCount(0);
    const cells = card.getByTestId("sky-cell");
    await expect(cells).toHaveCount(24);
    const kinds = await cells.evaluateAll((els) => els.map((e) => e.getAttribute("data-kind")));
    const firstNbm = kinds.indexOf("nbm");
    expect(kinds.slice(0, firstNbm === -1 ? 24 : firstNbm).every((k) => k === "metar")).toBe(true);
    if (firstNbm !== -1) expect(kinds.slice(firstNbm).every((k) => k === "nbm")).toBe(true);
    // past hours: a METAR cover or "—" (no report), never a percentage
    const pastText = await cells.evaluateAll((els) => els.filter((e) => e.getAttribute("data-kind") === "metar").map((e) => e.querySelector("text")!.textContent));
    for (const x of pastText) expect(x).toMatch(/^(CLR|FEW|SCT|BKN|OVC|VV|—)$/);
    await expect(card.getByTestId("temp-observed").first()).toBeAttached();
    await expect(card.getByTestId("usual-high")).toContainText("usual time of high");
    const summary = card.getByTestId("sun-summary");
    await expect(summary).toContainText(/Sky (clear|few clouds|scattered clouds|broken clouds|overcast) at the \d{1,2}:53 [AP]M METAR/);
    await expect(summary).toContainText("KDFW usually reaches its high 1–4 PM in");
    await expect(summary).toContainText("Sun times: NOAA solar calculation; sky: METAR and NBM.");
    await expect(page.getByTestId("sun-line")).toHaveText(/^☀ .* · (CLR|FEW|SCT|BKN|OVC|VV)$/);
    const r = await page.request.get("/api/premium/stations/KDFW/sky");
    expect(r.status()).toBe(200);
    expect(r.headers()["cache-control"]).toBe("private, no-store");
    expect((await page.request.get("/api/premium/stations/KZZZ/sky")).status()).toBe(400);
    await axe(page, "sun & sky premium");
  }); // prettier-ignore
});

// ---------------------------------------------------------------- v4 Part C: history

/** Yesterday's climate date at KDFW (CST, UTC−6): the History tab's default day. */
const dfwDay = (back: number) =>
  new Date(Date.now() - 6 * 3_600_000 - back * 86_400_000).toISOString().slice(0, 10);
/** Only in the Premium day or its rendering. */
const HISTORY_MARKERS = ["history-tiles", "Highest 5-minute", "What the forecasts said", "CLIMATE REPORT (e2e seed", "highest_five_minute", "history-csv"]; // prettier-ignore

test.describe("history tab (v4 Part C)", () => {
  for (const state of ["signed-out", "free"] as const) {
    test(`${state}: the date, the CLI high and low, the lock; no Premium data, 403`, async ({ page, request }, info) => {
      if (state === "free") await userIn(page, info, "free");
      const api = state === "free" ? page.request : request;
      const urls = recordRequests(page);
      await page.goto("/station/KDFW/history");
      const free = page.getByTestId("tab-history-free");
      await expect(free.getByTestId("history-picker")).toBeVisible();
      await expect(free.getByTestId("history-free-day")).toContainText(/^\w+day, \w+ \d{1,2}, \d{4} · final/);
      await expect(free.getByTestId("history-free-cli")).toHaveText(/^CLI high \d+° · low \d+°$/);
      await expect(page.getByTestId("tab-history-locked").getByTestId("tab-lock")).toContainText("Replay any past day");
      await free.getByRole("link", { name: "Previous day" }).click();
      await expect(page).toHaveURL(new RegExp(`/station/KDFW/history\\?date=${dfwDay(2)}$`));
      await expect(free.getByTestId("history-free-day")).toContainText("no CLI received");
      expect(urls.filter((u) => u.includes("/api/premium/"))).toEqual([]);
      const day = dfwDay(1);
      for (const path of [`/api/premium/stations/KDFW/history?date=${day}`, `/api/premium/history/KDFW/${day}.csv`]) {
        const r = await api.get(path);
        expect(r.status(), path).toBe(403);
        expect(r.headers()["cache-control"]).toContain("private, no-store");
      }
      const freeJson = await (await api.get(`/api/stations/KDFW/history-free?date=${day}`)).text();
      expect(freeJson).not.toContain("CLIMATE REPORT");
      for (const headers of [{}, { RSC: "1" }] as Record<string, string>[]) {
        const html = await (await api.get(`/station/KDFW/history?date=${day}`, { headers })).text();
        for (const m of HISTORY_MARKERS) expect(html, m).not.toContain(m);
      }
      await axe(page, `history ${state}`);
    }); // prettier-ignore
  }

  test("Premium: yesterday by default, tiles, comparison, chart and table, forecasts, reports, CSV", async ({ page }, info) => {
    test.setTimeout(90_000);
    await userIn(page, info, "trialing");
    await page.goto("/station/KDFW/history?date=2099-01-01"); // a future date falls back to yesterday
    const h = page.getByTestId("history");
    await expect(h.getByTestId("history-picker").locator('[aria-current="date"]')).toBeVisible();
    await expect(h.getByTestId("history-subtitle")).toContainText("Climate day midnight to midnight CST · final · the CLI high beat the highest hourly METAR by 1°");
    await expect(h.getByTestId("tile-cli-high")).toContainText(/\d+°.*final, issued/);
    await expect(h.getByTestId("tile-metar-high")).toContainText(/\d+°\d{1,2}:53 [AP]M · \d+\.\d+ °F/);
    await expect(h.getByTestId("tile-five-high")).toContainText(/\d+°\d{1,2}:\d{2} [AP]M · \d+(\.\d)? °C → \d+\.\d+ °F/);
    const chart = h.getByTestId("history-chart");
    await expect(chart.getByRole("img")).toHaveAttribute("aria-labelledby", "day-sum-KDFW");
    expect(await chart.getByTestId("history-metar-dot").count()).toBeGreaterThan(0);
    await expect(chart.getByTestId("history-five-line").first()).toBeAttached();
    await expect(chart.getByTestId("history-cli-line")).toContainText("CLI high");
    await expect(h.getByTestId("history-summary")).toContainText("The final CLI reported");
    await chart.getByRole("button", { name: "Wind" }).click();
    await expect(chart.getByRole("button", { name: "Wind" })).toHaveAttribute("aria-pressed", "true");
    await h.getByTestId("history-table-toggle").click();
    const table = h.getByTestId("history-table");
    await expect(table.getByRole("row").nth(1)).toBeVisible();
    await expect(table).toContainText("5-minute");
    await expect(table).toContainText("METAR");
    const fc = h.getByTestId("history-forecasts");
    await expect(fc).toContainText("NWS forecast");
    await expect(fc).toContainText("+1°"); // NWS said CLI high + 1 (seed)
    await expect(fc).toContainText("NBM most likely");
    const reports = h.getByTestId("history-reports");
    await expect(reports).toContainText("CLI · final");
    await expect(reports).toContainText("CLI · intraday");
    await expect(reports).toContainText(/METAR · \d+ routine \+ \d+ SPECI/);
    await expect(h.getByTestId("history-retention")).toContainText("5-minute readings for 7 days; the forecast archive for 120 days");
    const csv = await page.request.get(`/api/premium/history/KDFW/${dfwDay(1)}.csv`);
    expect(csv.status()).toBe(200);
    expect(csv.headers()["content-type"]).toContain("text/csv");
    expect(csv.headers()["cache-control"]).toContain("private, no-store");
    const text = await csv.text();
    expect(text.split("\r\n")[0]).toBe("time_utc,time_local,source,temp_c,temp_f,dewpoint_f,wind_dir,wind_kt,gust_kt,raw");
    expect(text).toMatch(/\r\n\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00Z,\d{4}-\d{2}-\d{2} \d{2}:\d{2} C[SD]T,(METAR|5-minute),/);
    expect((await page.request.get("/api/premium/history/KDFW/2099-01-01.csv")).status()).toBe(400);
    expect((await page.request.get("/api/premium/stations/KDFW/history?date=bad")).status()).toBe(400);
    // a day older than the 5-minute window: METARs stay, the 5-minute parts say why
    await page.goto(`/station/KDFW/history?date=${dfwDay(9)}`);
    await expect(page.getByTestId("tile-five-high")).toContainText("5-minute readings are kept 7 days; this day is older.");
    await expect(page.getByTestId("history-forecasts")).toContainText("No archived forecast for this day.");
    await axe(page, "history premium");
  }); // prettier-ignore
});

// ---------------------------------------------------------------- Other services · Netflix Top 10

const NF = "/api/premium/services/netflix";
const etDay = (back: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(
    new Date(Date.now() - back * 86_400_000),
  );
const NF_ROUTES = [
  `${NF}/day`,
  `${NF}/day?date=${etDay(1)}`,
  `${NF}/days`,
  `${NF}/title/101`,
  `${NF}/week`,
];
/** Never in any output: the internal address, the token, the fake's address. */
const NF_SECRETS = [
  "railway.internal",
  "ci-only-netflix-token",
  "localhost:4477",
  "NETFLIX_INTERNAL_TOKEN",
  "NETFLIX_API_URL",
];

test.describe("Other services · Netflix Top 10", () => {
  for (const state of ["signed-out", "free"] as const) {
    test(`${state}: the menu links to /pricing, the page is locked, no titles or ranks anywhere, 403`, async ({ page, request }, info) => {
      if (state === "free") await userIn(page, info, "free");
      const api = state === "free" ? page.request : request;
      const urls = recordRequests(page);
      await page.goto("/");
      if (isPhone(page)) {
        await page.getByRole("button", { name: "Menu", exact: true }).click();
        const sec = page.getByTestId("mobile-services");
        await expect(sec).toContainText("Other services");
        await expect(sec.getByRole("link", { name: /Netflix Top 10 · US daily/ })).toHaveAttribute("href", "/pricing");
      } else {
        const btn = page.getByTestId("services-button");
        await expect(btn).toHaveAttribute("aria-haspopup", "true");
        await expect(btn.getByTestId("services-pill")).toHaveAttribute("data-state", "locked");
        await btn.focus();
        await page.keyboard.press("ArrowDown");
        await expect(btn).toHaveAttribute("aria-expanded", "true");
        const item = page.getByTestId("service-netflix-top10");
        await expect(item).toBeFocused();
        await expect(item).toHaveAttribute("href", "/pricing");
        await expect(page.getByTestId("services-menu")).toContainText("More services coming");
        await page.keyboard.press("Escape");
        await expect(btn).toHaveAttribute("aria-expanded", "false");
        await expect(btn).toBeFocused();
      }
      await page.goto("/services/netflix-top10");
      await expect(page).toHaveTitle("Netflix Top 10 · US daily | Soraventiq");
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
      await expect(page.getByRole("heading", { level: 1, name: "Netflix Top 10 · US daily" })).toBeVisible();
      await expect(page.getByTestId("netflix-locked")).toContainText("Daily Netflix Top 10 tracking");
      await expect(page.getByTestId("netflix-picker").getByRole("button", { name: "Previous day" })).toBeDisabled();
      await expect(page.getByTestId("netflix-disclaimer")).toHaveText(/^Soraventiq is not affiliated with, endorsed or sponsored by Netflix\./);
      expect(urls.filter((u) => u.includes("/api/premium/"))).toEqual([]);
      for (const r of NF_ROUTES) {
        const res = await api.get(r);
        expect(res.status(), r).toBe(403);
        expect(res.headers()["cache-control"]).toContain("private, no-store");
      }
      for (const headers of [{}, { RSC: "1" }] as Record<string, string>[]) {
        const html = await (await api.get("/services/netflix-top10", { headers })).text();
        for (const m of ["E2E Show", "E2E Film", "netflix-row", "days_at_1", ...NF_SECRETS]) expect(html, m).not.toContain(m);
      }
      await axe(page, `netflix ${state}`);
    }); // prettier-ignore
  }

  test("Premium: the menu, tiles, both lists, a title opened, failed and partial days, the week, no secrets", async ({ page }, info) => {
    test.setTimeout(90_000);
    await userIn(page, info, "trialing");
    const offsite: string[] = [];
    page.on("request", (r) => {
      if (!r.url().startsWith("http://localhost:3000")) offsite.push(r.url());
    });
    await page.goto("/");
    if (isPhone(page)) {
      await page.getByRole("button", { name: "Menu", exact: true }).click();
      await page.getByTestId("mobile-services").getByRole("link", { name: /Netflix Top 10/ }).click();
    } else {
      await page.getByTestId("services-button").click();
      await expect(page.getByTestId("services-pill")).toHaveCount(0); // Premium: no lock
      await page.getByTestId("service-netflix-top10").click();
    }
    await expect(page).toHaveURL(/\/services\/netflix-top10$/);
    const tiles = page.getByTestId("netflix-tiles");
    await expect(tiles.getByTestId("tile-captured")).toContainText(/\d{1,2}:\d{2} [AP]M ET/);
    await expect(tiles.getByTestId("tile-tv1")).toContainText(/E2E Show \d+/);
    await expect(tiles.getByTestId("tile-tv1")).toContainText(/\d+(st|nd|rd|th) day at #1/);
    await expect(tiles.getByTestId("tile-movie1")).toContainText(/E2E Film \d+/);
    await expect(tiles.getByTestId("tile-official")).toContainText(/Tuesday, \w+ \d+/);
    await expect(tiles.getByTestId("tile-official")).toContainText(/\d days? · covers Mon \w+ \d+ – Sun \w+ \d+/);
    const tv = page.getByTestId("netflix-tv");
    await expect(tv.getByTestId("netflix-row")).toHaveCount(10);
    await expect(page.getByTestId("netflix-movie").getByTestId("netflix-row")).toHaveCount(10);
    for (const t of await tv.getByTestId("netflix-row").allInnerTexts()) expect(t).toMatch(/(NEW|=|▲\d+|▼\d+|—)/);
    // open one title, then another: one open at a time
    const first = tv.getByTestId("netflix-row").first().getByRole("button");
    await first.click();
    await expect(first).toHaveAttribute("aria-expanded", "true");
    await expect(tv.getByTestId("netflix-title-summary").first()).toHaveText(/^Best rank #\d+ · \d+ days? in the Top 10 · \d+ days? at #1 · first seen \w+ \d+$/);
    await expect(tv.getByTestId("netflix-title-detail").locator("svg[role=img]")).toHaveAttribute("aria-label", /Daily rank of E2E Show \d+, last 7 saved days: .*not in the Top 10/);
    const second = tv.getByTestId("netflix-row").nth(1).getByRole("button");
    await second.click();
    await expect(first).toHaveAttribute("aria-expanded", "false");
    await expect(second).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByTestId("netflix-week")).toContainText(/(\d of \d days at #1|0 days at #1)/);
    await expect(page.getByTestId("netflix-week")).toContainText(/avg rank \d\.\d/);
    await expect(page.getByTestId("netflix-legend")).toContainText("A missed capture day shows \"Not captured\", never a guess.");
    // a failed day and a partial day
    await page.goto(`/services/netflix-top10?date=${etDay(3)}`);
    await expect(page.getByTestId("tile-captured")).toContainText("Not captured");
    await expect(page.getByTestId("netflix-tv")).toContainText("Not captured on this day.");
    await page.goto(`/services/netflix-top10?date=${etDay(5)}`);
    await expect(page.getByTestId("netflix-tv").getByTestId("netflix-row")).toHaveCount(10);
    await expect(page.getByTestId("netflix-movie")).toContainText("Not captured.");
    await expect(page.getByTestId("tile-captured")).toContainText("status partial");
    // nothing secret in HTML, RSC or any Premium response; the browser only talks to us
    for (const headers of [{}, { RSC: "1" }] as Record<string, string>[]) {
      const html = await (await page.request.get("/services/netflix-top10", { headers })).text();
      for (const m of NF_SECRETS) expect(html, m).not.toContain(m);
    }
    for (const r of NF_ROUTES) {
      const res = await page.request.get(r);
      expect(res.status(), r).toBe(200);
      expect(res.headers()["cache-control"]).toContain("private, no-store");
      const text = await res.text();
      for (const m of [...NF_SECRETS, "http://", "https://", ".jpg", ".png", "image"]) expect(text, `${r} ${m}`).not.toContain(m);
    }
    for (const bad of [`${NF}/day?date=2026-02-30`, `${NF}/day?date=2099-01-01`, `${NF}/title/0`, `${NF}/title/abc`, `${NF}/week?date=x`]) {
      expect((await page.request.get(bad)).status(), bad).toBe(400);
    }
    expect(offsite.filter((u) => !u.startsWith("data:"))).toEqual([]);
    await axe(page, "netflix premium");
  }); // prettier-ignore

  test("Premium: netflix-web down → temporarily unavailable with the last capture, no crash", async ({ page }, info) => {
    await userIn(page, info, "trialing");
    await page.request.get("http://localhost:4477/__down?on=1");
    try {
      await page.goto(`/services/netflix-top10?date=${etDay(15)}`); // older than the 10 saved days: no other test (or week view) loads it, so it is never cached
      await expect(page.getByTestId("netflix-unavailable")).toHaveText(/^Netflix data is temporarily unavailable\. Last successful capture: \w{3}, \w{3} \d+, \d{1,2}:\d{2} [AP]M ET\.$/);
      await expect(page.getByTestId("netflix-disclaimer")).toBeVisible();
    } finally {
      await page.request.get("http://localhost:4477/__down?on=0");
    }
  }); // prettier-ignore
});
