import { expect, type Page, test } from "@playwright/test";

import { signUp, uniqueEmail, verify } from "./auth-helpers";

// Pro + API back end (v3 Phase 17 part 2) against the local fake Stripe: plan, keys, the API,
// limits headers and revocation. Parked (owner, 2026-12-07): CI runs with PRO_API_ENABLED off and
// checks that nothing of it is reachable; run with PRO_API_ENABLED=true (web server and tests) to
// test the parked code.
const ORIGIN = { origin: "http://localhost:3000" };
const FAKE_STRIPE = process.env.E2E_FAKE_STRIPE_URL ?? "http://localhost:4466";

async function accountState(page: Page): Promise<{ plan: string; keys: { id: string; revoked_at: string | null }[]; usage: { this_month: number }; csv: { today: number } }> {
  return (await (await page.request.get("/api/account/api-keys")).json()) as never;
} // prettier-ignore

/** Signed-up, verified user who has just bought Pro + API (no trial). */
async function buyPro(page: Page, email: string) {
  await signUp(page, "Pro Customer", email);
  await verify(page, email);
  const res = await page.request.post("/api/billing/checkout", { data: { clickId: `pro-${Date.now()}`, plan: "pro" }, headers: ORIGIN });
  expect(res.status()).toBe(200);
  await page.goto(((await res.json()) as { url: string }).url);
  await expect(page.getByTestId("line-price")).toHaveText("price_e2e_pro");
  await page.getByRole("button", { name: "Subscribe" }).click(); // no trial on Pro
  await expect(page).toHaveURL(/\/account/);
  await expect.poll(async () => (await accountState(page)).plan, { timeout: 20_000 }).toBe("pro");
} // prettier-ignore

test.describe("Pro + API parked (PRO_API_ENABLED off, the default)", () => {
  test.skip(process.env.PRO_API_ENABLED === "true", "Pro + API is switched on here");

  test("no Pro anywhere: API and key routes 404, checkout refuses the plan", async ({ page, request }, info) => {
    expect((await request.get("/api/pro/v1/stations", { headers: { authorization: `Bearer efk_${"a".repeat(40)}` } })).status()).toBe(404);
    expect((await request.get("/api/pro/v1/stations")).status()).toBe(404);
    const email = uniqueEmail(info, "parked");
    await signUp(page, "Parked Pro", email);
    await verify(page, email);
    expect((await page.request.get("/api/account/api-keys")).status()).toBe(404);
    expect((await page.request.post("/api/account/api-keys", { data: { name: "x" }, headers: ORIGIN })).status()).toBe(404);
    expect((await page.request.delete("/api/account/api-keys/abc", { headers: ORIGIN })).status()).toBe(404);
    const checkout = await page.request.post("/api/billing/checkout", { data: { clickId: "parked-pro-1", plan: "pro" }, headers: ORIGIN });
    expect(checkout.status()).toBe(400);
    await page.goto("/pricing");
    await expect(page.getByText(/Pro \+ API|\$49/)).toHaveCount(0);
  }); // prettier-ignore
});

test.describe("Pro + API", () => {
  test.skip(!process.env.E2E_EMAIL_OUTBOX, "needs E2E_EMAIL_OUTBOX");
  test.skip(process.env.PRO_API_ENABLED !== "true", "Pro + API is parked (PRO_API_ENABLED)");

  test("keys: create (shown once), use, count, limit of 3, revoke", async ({ page, request }, info) => {
    const email = uniqueEmail(info, "pro");
    await buyPro(page, email);
    const create = (name: string) => page.request.post("/api/account/api-keys", { data: { name }, headers: ORIGIN });
    const first = await create("laptop");
    expect(first.status()).toBe(201);
    const { key, id, prefix } = (await first.json()) as { key: string; id: string; prefix: string };
    expect(key).toMatch(/^efk_[0-9A-Za-z]{40}$/);
    expect(key.startsWith(prefix)).toBe(true);
    // the key itself is never shown again
    expect(JSON.stringify(await accountState(page))).not.toContain(key);

    const api = (path: string, k: string | null = key) => request.get(`/api/pro/v1/${path}`, { headers: k ? { authorization: `Bearer ${k}` } : {} });
    expect((await api("stations/KDFW/current", null)).status()).toBe(401);
    expect((await api("stations/KDFW/current", `efk_${"x".repeat(40)}`)).status()).toBe(401);
    const cur = await api("stations/KDFW/current");
    expect(cur.status()).toBe(200);
    expect(cur.headers()["cache-control"]).toBe("private, no-store");
    expect(cur.headers()["x-monthly-limit"]).toBe("50000");
    const body = (await cur.json()) as { api_version: string; sources: { name: string }[]; data: { station_id?: string } };
    expect(body.api_version).toBe("v1");
    expect(body.sources[0]!.name).toBe("NOAA Aviation Weather Center");
    const stations = await (await api("stations")).text();
    expect(stations).not.toMatch(/venue|kalshi|polymarket|robinhood/i); // weather data only
    const models = (await (await api("stations/KDFW/models")).json()) as { sources: { credit: string }[] };
    expect(models.sources.map((s) => s.credit).join(" ")).toContain("CC BY 4.0");
    expect((await api("stations/KDFW/metars?hours=168")).status()).toBe(200);
    expect((await api("stations/KDFW/metars?hours=500")).status()).toBe(400);
    expect((await api("stations/KZZZ/current")).status()).toBe(404);
    expect((await api("nope")).status()).toBe(404);
    await expect.poll(async () => (await accountState(page)).usage.this_month).toBeGreaterThanOrEqual(7);

    expect((await create("server")).status()).toBe(201);
    expect((await create("ci")).status()).toBe(201);
    const fourth = await create("one too many");
    expect(fourth.status()).toBe(409);
    expect(await fourth.json()).toEqual({ code: "key_limit_reached" });

    expect((await page.request.delete(`/api/account/api-keys/${id}`)).status()).toBe(403); // no Origin
    expect((await page.request.delete(`/api/account/api-keys/${id}`, { headers: ORIGIN })).status()).toBe(200);
    expect((await api("stations/KDFW/current")).status()).toBe(401); // revoked at once
    const state = await accountState(page);
    expect(state.keys.find((k) => k.id === id)!.revoked_at).not.toBeNull();
    const replacement = await create("replacement");
    expect(replacement.status()).toBe(201); // a free slot again
    // the plan ends → every key stops working (403), without being revoked
    const k2 = ((await replacement.json()) as { key: string }).key;
    const fake = (await (await request.get(`${FAKE_STRIPE}/__by-email?email=${encodeURIComponent(email)}`)).json()) as { subscriptions: { id: string }[] };
    await request.post(`${FAKE_STRIPE}/__subscriptions/${fake.subscriptions[0]!.id}/end`);
    await expect.poll(async () => (await api("stations/KDFW/current", k2)).status(), { timeout: 20_000 }).toBe(403);
  }); // prettier-ignore
});
