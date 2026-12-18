import { expect, type Page, test } from "@playwright/test";

import { signUp, uniqueEmail, verify } from "./auth-helpers";

// CSV downloads (v3 Phase 17, Premium): METAR and 5-minute 7 days, daily summaries 90 days,
// climate history; 50 a day per account; Free gets none. Against the local fake Stripe.

async function startTrial(page: Page, email: string) {
  await signUp(page, "CSV Reader", email);
  await verify(page, email);
  await page.goto("/pricing");
  await page.getByRole("button", { name: "Start 7-day free trial" }).click();
  await page.getByRole("button", { name: "Start trial" }).click();
  await expect(page).toHaveURL(/\/account/);
  await expect
    .poll(async () => {
      await page.goto("/account");
      return page.locator("[data-billing-state]").getAttribute("data-billing-state");
    }, { timeout: 20_000, intervals: [500, 1000, 2000] })
    .toBe("trialing");
} // prettier-ignore

test.describe("CSV downloads", () => {
  test.skip(!process.env.E2E_EMAIL_OUTBOX, "needs E2E_EMAIL_OUTBOX");

  test("Premium downloads each dataset with its sources line; Free gets 403", async ({ page, browser }, info) => {
    await startTrial(page, uniqueEmail(info, "csv"));
    const res = await page.request.get("/api/export/stations/KDFW/metars");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("text/csv");
    expect(res.headers()["cache-control"]).toBe("private, no-store");
    expect(res.headers()["content-disposition"]).toMatch(/^attachment; filename="soraventiq-KDFW-metars-\d{4}-\d{2}-\d{2}\.csv"$/);
    expect(res.headers()["x-downloads-remaining"]).toBe("49");
    const text = await res.text();
    expect(text).toMatch(/^# Soraventiq export: KDFW, METAR and SPECI reports, last 168 hours, newest first\. Generated .+\. Sources: NOAA Aviation Weather Center \(U\.S\. government data, public domain\)\.\r\n/);
    expect(text.split("\r\n")[1]).toMatch(/^observed_at,report_type,temp_c,temp_f,/);
    expect(text.split("\r\n").length).toBeGreaterThan(4);
    for (const d of ["five-minute", "daily-summaries", "climate"]) {
      const r = await page.request.get(`/api/export/stations/KDFW/${d}`);
      expect(r.status(), d).toBe(200);
      expect(await r.text(), d).toMatch(/^# Soraventiq export: KDFW, /);
    }
    expect((await page.request.get("/api/export/stations/KDFW/nope")).status()).toBe(404);
    expect((await page.request.get("/api/export/stations/KZZZ/metars")).status()).toBe(404);
    expect((await page.request.get("/api/export/stations/KDFW/metars?hours=500")).status()).toBe(400);

    const free = await (await browser.newContext()).newPage();
    const email = uniqueEmail(info, "csvfree");
    await signUp(free, "Free Reader", email);
    await verify(free, email);
    expect((await free.request.get("/api/export/stations/KDFW/metars")).status()).toBe(403);
  }); // prettier-ignore

  test("the CSV buttons sit in the section headers for Premium only", async ({ page, browser }, info) => {
    await startTrial(page, uniqueEmail(info, "csvbtn"));
    await page.goto("/station/KDFW/observations"); // station tabs: METAR and 5-minute tables
    const metar = page.getByRole("button", { name: "Download CSV: METAR reports, last 7 days" });
    await metar.scrollIntoViewIfNeeded();
    const [file] = await Promise.all([page.waitForEvent("download"), metar.click()]);
    expect(file.suggestedFilename()).toMatch(/^soraventiq-KDFW-metars-\d{4}-\d{2}-\d{2}\.csv$/);
    await expect(page.getByRole("button", { name: "Download CSV: 5-minute readings, last 7 days" })).toBeVisible();
    await page.goto("/station/KDFW"); // daily summaries stay on the Overview
    await expect(page.getByRole("button", { name: "Download CSV: CLI and DSM daily summaries, last 90 days" })).toBeVisible();
    await page.goto("/station/KDFW/climate");
    await expect(page.getByRole("button", { name: "Download CSV: daily high vs normal, this year" })).toBeVisible();

    const free = await (await browser.newContext()).newPage();
    const email = uniqueEmail(info, "csvbtnfree");
    await signUp(free, "Free Reader", email);
    await verify(free, email);
    await free.goto("/station/KDFW/observations");
    await expect(free.getByRole("heading", { name: "Hourly METAR reports" })).toBeVisible();
    await expect(free.getByRole("button", { name: /^Download CSV/ })).toHaveCount(0);
    await free.goto("/station/KDFW");
    await expect(free.getByRole("heading", { name: "Daily summaries" })).toBeVisible();
    await expect(free.getByRole("button", { name: /^Download CSV/ })).toHaveCount(0);
  }); // prettier-ignore
});
