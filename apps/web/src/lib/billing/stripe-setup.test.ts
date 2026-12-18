// scripts/stripe-setup.mjs against a local fake of the few Stripe endpoints it uses: it renames the
// test products, never touches prices or the account, and refuses live mode and other accounts.
import { execFile } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it } from "vitest";

const SANDBOX = "acct_1UgN0XRut6weuqju";
let server: Server | null = null;
afterEach(() => void server?.close());

type Obj = Record<string, unknown>;
const list = (data: Obj[]) => ({ object: "list", data, has_more: false });

async function fakeStripe(account = SANDBOX) {
  const writes: { path: string; body: string }[] = [];
  const product: Obj = {
    id: "prod_1",
    object: "product",
    name: "EdgeFront Premium",
    description: "old",
    tax_code: "txcd_10000000",
    metadata: { edgefront_key: "edgefront_premium" },
  };
  const price = (id: string, unit_amount: number, interval: string): Obj => ({
    id,
    object: "price",
    currency: "usd",
    unit_amount,
    recurring: { interval },
    tax_behavior: "exclusive",
  });
  const portal: Obj = {
    id: "bpc_1",
    metadata: { edgefront_key: "portal" },
    business_profile: { headline: "EdgeFront: manage your subscription" },
  };
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const url = new URL(req.url!, "http://localhost");
      if (req.method !== "GET") writes.push({ path: url.pathname, body: decodeURIComponent(body) });
      const params = new URLSearchParams(body);
      const reply = (o: Obj) => res.setHeader("content-type", "application/json").end(JSON.stringify(o)); // prettier-ignore
      if (url.pathname === "/v1/account")
        return reply({ id: account, object: "account", settings: {}, business_profile: {} });
      if (url.pathname === "/v1/products") return reply(list([product]));
      if (url.pathname === "/v1/products/prod_1") {
        for (const k of ["name", "description"]) if (params.has(k)) product[k] = params.get(k);
        return reply(product);
      }
      if (url.pathname === "/v1/prices")
        return reply(
          list([
            url.search.includes("annual")
              ? price("price_year", 20000, "year")
              : price("price_month", 2000, "month"),
          ]),
        );
      if (url.pathname === "/v1/billing_portal/configurations") return reply(list([portal]));
      if (url.pathname === "/v1/billing_portal/configurations/bpc_1") return reply(portal);
      if (url.pathname === "/v1/payment_method_configurations") return reply(list([]));
      res.statusCode = 404;
      reply({ error: { message: `not faked: ${url.pathname}` } });
    });
  });
  await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, writes, product };
}

const run = (key: string, fake: string, ...args: string[]) =>
  new Promise<{ code: number; out: string }>((resolve) =>
    execFile(
      process.execPath,
      ["scripts/stripe-setup.mjs", ...args],
      { env: { ...process.env, STRIPE_SECRET_KEY: key, E2E_FAKE_STRIPE_URL: fake } },
      (err, stdout, stderr) => resolve({ code: err ? Number(err.code) : 0, out: stdout + stderr }),
    ),
  );

describe("stripe-setup.mjs", () => {
  it("renames the product and the portal; prices and the account are never written", async () => {
    const f = await fakeStripe();
    const r = await run("sk_test_dummy", f.url);
    expect(r.out).toContain("name: EdgeFront Premium → Soraventiq Premium");
    expect(r.code).toBe(0);
    expect(f.product.name).toBe("Soraventiq Premium");
    expect(new Set(f.writes.map((w) => w.path))).toEqual(
      new Set(["/v1/products/prod_1", "/v1/billing_portal/configurations/bpc_1"]),
    );
    expect(r.out).toContain("STRIPE_PRICE_ID=price_month");
    expect(r.out).toContain("STRIPE_PRICE_ID_ANNUAL=price_year");
  }, 30_000);

  it("refuses live mode and any other account, without writing anything", async () => {
    const f = await fakeStripe("acct_other");
    for (const [key, ...args] of [
      ["sk_live_dummy"],
      ["rk_live_dummy"],
      ["sk_test_dummy", "--live"],
      ["sk_test_dummy"], // a test key, but for another account
    ] as [string, ...string[]][]) {
      const r = await run(key, f.url, ...args);
      expect([key, r.code]).toEqual([key, 2]);
      expect(r.out).toContain("Nothing was changed");
    }
    expect(f.writes).toEqual([]);
  }, 30_000);
});
