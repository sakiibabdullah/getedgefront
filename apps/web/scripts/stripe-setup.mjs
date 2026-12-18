// Creates or verifies the Stripe setup (v2 Phase 8; rebrand 2026-12-18). Safe to run again: it
// finds what already exists and only creates or updates what's missing or named differently.
//
//   STRIPE_SECRET_KEY=sk_test_... node scripts/stripe-setup.mjs [options]
//   options: [--webhook-url https://soraventiq.com/api/stripe/webhook]
//            [--site https://soraventiq.com] [--tax-code txcd_10000000] [--with-pro]
//
// TEST MODE ONLY (owner, 2026-12-18): it refuses a live key, and any account but the sandbox the
// site uses. It never changes the account's business details or statement descriptor: they are
// shared with the live application, so they are only read and reported.
//
// Creates or checks: products (renamed to the current brand) + prices (Premium $20 USD monthly and
// $200 USD yearly; Pro + API $49 USD monthly; tax-exclusive; existing prices are never changed),
// Customer Portal configuration, webhook endpoint, the Managed Payments payment-method
// configurations (cards, Apple Pay, Google Pay and Link only), and reports the public details.
// Prints only IDs and settings, never a secret: the webhook signing secret is revealed in the
// Dashboard (Developers → Webhooks → the endpoint → Signing secret → Reveal).
import { readFileSync } from "node:fs";

import Stripe from "stripe";

import { BRAND_NAME, SITE_URL } from "../src/lib/brand.ts";

const API_VERSION = "2026-11-18.endive"; // same as src/lib/billing/stripe.ts
/** The sandbox the site's test mode uses. An ID, not a secret. */
const TEST_ACCOUNT = "acct_1UgN0XRut6weuqju";
// Internal keys (metadata and price lookup keys): never renamed, existing objects are found by them.
const PRODUCT_KEY = "edgefront_premium";
const LOOKUP_KEY = "edgefront_premium_monthly_usd";
const AMOUNT = 2000; // $20.00 a month; change the price in Stripe, not here (see the doc)
const LOOKUP_KEY_ANNUAL = "edgefront_premium_annual_usd";
const AMOUNT_ANNUAL = 20000; // $200.00 a year (owner Q43, v3 Phase 17)
const PRO_PRODUCT_KEY = "edgefront_pro_api";
const LOOKUP_KEY_PRO = "edgefront_pro_api_monthly_usd";
const AMOUNT_PRO = 4900; // $49.00 a month, no trial, monthly only (owner, v3 Phase 17 part 2)
const EVENTS = [
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.trial_will_end",
  "invoice.paid",
  "invoice.payment_failed",
]; // same list as src/lib/billing/stripe-mapping.ts (WEBHOOK_EVENTS)

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const key = process.env.STRIPE_SECRET_KEY ?? "";
// Pro + API is parked (owner, 2026-12-07): its product, price and portal entry are only set up
// with --with-pro (and the site only offers it with PRO_API_ENABLED=true).
const WITH_PRO = process.argv.includes("--with-pro");
if (process.argv.includes("--live") || /^(sk|rk)_live_/.test(key)) {
  console.error("Refused: this script never runs in live mode. Nothing was changed.");
  process.exit(2);
}
if (!/^(sk|rk)_test_/.test(key)) {
  console.error("Set STRIPE_SECRET_KEY to a TEST key (sk_test_… or rk_test_…).");
  process.exit(2);
}
const site = (arg("site") ?? SITE_URL).replace(/\/+$/, "");
const webhookUrl = arg("webhook-url");
// Tests only: a local fake (src/lib/billing/stripe-setup.test.ts). Never anything but localhost.
const fake = process.env.E2E_FAKE_STRIPE_URL ? new URL(process.env.E2E_FAKE_STRIPE_URL) : null;
if (fake && !["localhost", "127.0.0.1"].includes(fake.hostname)) {
  console.error("E2E_FAKE_STRIPE_URL is for local tests only");
  process.exit(2);
}
const stripe = new Stripe(key, {
  apiVersion: API_VERSION,
  appInfo: { name: `${BRAND_NAME} setup` },
  ...(fake ? { host: fake.hostname, port: Number(fake.port), protocol: "http" } : {}),
});
const acct = await stripe.accounts.retrieve();
if (acct.id !== TEST_ACCOUNT) {
  console.error(
    `Refused: this key belongs to ${acct.id}, not the sandbox the site uses (${TEST_ACCOUNT}). Nothing was changed.`,
  );
  process.exit(2);
}
console.log(`Stripe TEST mode, account ${acct.id}`);
const out = [];
/** Every change made by this run, printed at the end (the checklist for live mode later). */
const changes = [];
const changed = (what, from, to) => changes.push(`${what}: ${from || "(not set)"} → ${to}`);

// 1. Product, with a tax code eligible for Managed Payments (Stripe as merchant of record
// requires one on every product). Default: "General – electronically supplied services";
// your accountant may prefer a SaaS code (txcd_10103000 personal use / txcd_10103001 business).
const TAX_CODE = arg("tax-code") ?? "txcd_10000000";
// Counted from the registry like the site (v2 Phase 10 fixes): Checkout shows this text.
const reg = JSON.parse(
  readFileSync(new URL("../src/generated/stations.json", import.meta.url), "utf8"),
);
const outside = reg.stations.filter((s) => s.fiveMinute === false).map((s) => s.id);
const PRODUCT_DESCRIPTION = `5-minute ASOS data for ${reg.stations.length - outside.length} of ${reg.stations.length} settlement stations${outside.length ? ` (not ${outside.join(" or ")})` : ""} and a live map of all ${reg.stations.length}.`;
const products = await stripe.products.list({ limit: 100, active: true });
async function ensureProduct({ key, name, description }) {
  let found = products.data.find((p) => p.metadata?.edgefront_key === key);
  if (found) {
    const code = typeof found.tax_code === "string" ? found.tax_code : found.tax_code?.id;
    if (found.name !== name) {
      changed(`product ${found.id} name`, found.name, name);
      found = await stripe.products.update(found.id, { name });
    }
    if (code !== TAX_CODE) {
      changed(`product ${found.id} tax code`, code, TAX_CODE);
      found = await stripe.products.update(found.id, { tax_code: TAX_CODE });
      console.log(`✓ product ${found.id} "${found.name}" exists; tax code set to ${TAX_CODE}`);
    } else console.log(`✓ product ${found.id} "${found.name}" exists (tax code ${code})`);
    if (found.description !== description) {
      changed(`product ${found.id} description`, found.description, description);
      found = await stripe.products.update(found.id, { description });
      console.log(`✓ product description updated: ${description}`);
    }
    return found;
  }
  const created = await stripe.products.create({
    name,
    description,
    tax_code: TAX_CODE,
    metadata: { edgefront_key: key },
  });
  changed(`product ${created.id}`, null, `created "${name}"`);
  console.log(`+ created product ${created.id} "${name}" (tax code ${TAX_CODE})`);
  return created;
}
const product = await ensureProduct({
  key: PRODUCT_KEY,
  name: `${BRAND_NAME} Premium`,
  description: PRODUCT_DESCRIPTION,
});
// v3 Phase 17 part 2 (parked; --with-pro): its own product, so the portal can switch between them.
const proProduct = WITH_PRO
  ? await ensureProduct({
      key: PRO_PRODUCT_KEY,
      name: `${BRAND_NAME} Pro + API`,
      description: `Everything in Premium, plus a read-only JSON API: up to 3 keys, 60 requests a minute and 50,000 a month.`,
    })
  : null;

// 2. Prices (found by lookup key; the amounts shown on the site are read from them): Premium
// monthly ($20) and, from v3 Phase 17, annual ($200/yr).
async function ensurePrice({ lookupKey, amount, interval, nickname, product }) {
  const found = await stripe.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 });
  let price = found.data[0];
  if (price) {
    // Prices can't be edited in Stripe; a wrong one is reported, never silently replaced.
    const ok =
      price.currency === "usd" &&
      price.recurring?.interval === interval &&
      price.unit_amount === amount &&
      price.tax_behavior === "exclusive";
    const want = `${(amount / 100).toFixed(2)} usd/${interval}, tax exclusive`;
    console.log(
      `✓ price ${price.id} ${price.unit_amount / 100} ${price.currency}/${price.recurring?.interval} tax ${price.tax_behavior}${ok ? "" : `  ⚠ expected ${want}`}`,
    );
  } else {
    price = await stripe.prices.create({
      product: product.id,
      unit_amount: amount,
      currency: "usd",
      recurring: { interval },
      lookup_key: lookupKey,
      tax_behavior: "exclusive", // sales tax added on top when Stripe Tax collection is switched on
      nickname,
    });
    changed(`price ${price.id}`, null, `created $${amount / 100}/${interval}`);
    console.log(`+ created price ${price.id} $${amount / 100}/${interval}`);
  }
  return price;
}
const price = await ensurePrice({
  lookupKey: LOOKUP_KEY,
  amount: AMOUNT,
  interval: "month",
  nickname: "Premium monthly (USD)",
  product,
});
out.push(`STRIPE_PRICE_ID=${price.id}`);
const annual = await ensurePrice({
  lookupKey: LOOKUP_KEY_ANNUAL,
  amount: AMOUNT_ANNUAL,
  interval: "year",
  nickname: "Premium annual (USD)",
  product,
});
out.push(`STRIPE_PRICE_ID_ANNUAL=${annual.id}`);
const pro = proProduct
  ? await ensurePrice({
      lookupKey: LOOKUP_KEY_PRO,
      amount: AMOUNT_PRO,
      interval: "month",
      nickname: "Pro + API monthly (USD)",
      product: proProduct,
    })
  : null;
if (pro) out.push(`STRIPE_PRICE_ID_PRO=${pro.id}`);
else console.log("· Pro + API skipped (parked; add --with-pro to set it up)");

// 3. Customer Portal: update card, invoices, cancel at period end, and switch between Premium
// monthly and annual (Terms §5 "Changing plans"): monthly → annual applies at once, charged now
// with the unused part of the month credited; annual → monthly waits for the end of the annual
// period (no refund). "decreasing_item_amount" is not set: it would also delay monthly → annual
// ($200/yr is cheaper than 12 × $20). With --with-pro, Pro + API is offered too; its switching
// gaps are in docs/phase17-plan.md (parked with Pro).
const portalFeatures = {
  customer_update: { enabled: false }, // the email is the account's; changed on our site only
  invoice_history: { enabled: true },
  payment_method_update: { enabled: true },
  subscription_cancel: {
    enabled: true,
    mode: "at_period_end",
    proration_behavior: "none",
    cancellation_reason: { enabled: false }, // owner: no "why are you cancelling?" question
  },
  subscription_update: {
    enabled: true,
    default_allowed_updates: ["price"], // never quantity or promotion codes
    products: [
      { product: product.id, prices: [price.id, annual.id] },
      ...(proProduct && pro ? [{ product: proProduct.id, prices: [pro.id] }] : []),
    ],
    proration_behavior: "always_invoice",
    schedule_at_period_end: { conditions: [{ type: "shortening_interval" }] },
  },
};
const portalBody = {
  business_profile: {
    headline: `${BRAND_NAME}: manage your subscription`,
    privacy_policy_url: `${site}/privacy`,
    terms_of_service_url: `${site}/terms`,
  },
  default_return_url: `${site}/account`,
  features: portalFeatures,
  metadata: { edgefront_key: "portal" },
};
const configs = await stripe.billingPortal.configurations.list({ active: true, limit: 100 });
let portal = configs.data.find((c) => c.metadata?.edgefront_key === "portal");
if (portal) {
  for (const k of ["headline", "privacy_policy_url", "terms_of_service_url"])
    if (portal.business_profile?.[k] !== portalBody.business_profile[k])
      changed(`portal ${k}`, portal.business_profile?.[k], portalBody.business_profile[k]);
  if (portal.default_return_url !== portalBody.default_return_url)
    changed("portal return URL", portal.default_return_url, portalBody.default_return_url);
  portal = await stripe.billingPortal.configurations.update(portal.id, portalBody);
  console.log(`✓ portal configuration ${portal.id} updated`);
} else {
  portal = await stripe.billingPortal.configurations.create(portalBody);
  console.log(`+ created portal configuration ${portal.id}`);
}
out.push(`STRIPE_PORTAL_CONFIGURATION_ID=${portal.id}`);

// 4. Webhook endpoint (production URL; local development uses the Stripe CLI instead)
if (webhookUrl) {
  const endpoints = await stripe.webhookEndpoints.list({ limit: 100 });
  const existing = endpoints.data.find((e) => e.url === webhookUrl);
  if (existing) {
    await stripe.webhookEndpoints.update(existing.id, { enabled_events: EVENTS, disabled: false });
    console.log(
      `✓ webhook ${existing.id} → ${webhookUrl} (events updated, API ${existing.api_version})`,
    );
    console.log(
      "  Signing secret: Dashboard → Developers → Webhooks → this endpoint → Signing secret → Reveal",
    );
  } else {
    const created = await stripe.webhookEndpoints.create({
      url: webhookUrl,
      enabled_events: EVENTS,
      api_version: API_VERSION,
      description: `${BRAND_NAME} web (billing mirror)`,
    });
    changed(`webhook ${created.id}`, null, `created → ${webhookUrl}`);
    console.log(`+ created webhook ${created.id} → ${webhookUrl}`);
    console.log(
      "  Signing secret: Dashboard → Developers → Webhooks → this endpoint → Signing secret → Reveal",
    );
  }
}

// 5. Payment methods (owner): cards, Apple Pay, Google Pay and Link only, in every Managed
// Payments configuration; everything else off. Methods Stripe doesn't let us change are listed.
const KEEP = new Set(["card", "apple_pay", "google_pay", "link"]);
const pmcs = await stripe.paymentMethodConfigurations.list({ limit: 100 });
const managed = pmcs.data.filter((c) =>
  (c.name ?? "").startsWith("Managed Payments Configuration"),
);
if (!managed.length) console.log("⚠ no Managed Payments payment-method configurations found");
const methodsOf = (c) =>
  Object.entries(c).filter(([, v]) => v && typeof v === "object" && "display_preference" in v);
for (const c of managed) {
  const off = [];
  const locked = [];
  for (const [m, v] of methodsOf(c).filter(([m, v]) => !KEEP.has(m) && v.available)) {
    if (!v.display_preference?.overridable) {
      locked.push(m);
      continue;
    }
    await stripe.paymentMethodConfigurations.update(c.id, {
      [m]: { display_preference: { preference: "off" } },
    });
    off.push(m);
    changed(`${c.name} ${m}`, "on", "off");
  }
  const after = await stripe.paymentMethodConfigurations.retrieve(c.id);
  const on = methodsOf(after)
    .filter(([, v]) => v.available)
    .map(([m]) => m);
  console.log(`✓ ${c.name} (${c.id}): on = ${on.join(", ") || "none"}`);
  console.log(`  turned off now: ${off.join(", ") || "nothing (already off)"}`);
  if (locked.length)
    console.log(`  ⚠ can't be changed by API (set by Stripe): ${locked.join(", ")}`);
}

// 6. Account details customers see (statement, receipts, Checkout): read and reported only. They are
// shared with the live application; the owner changes them in the Dashboard.
const bp = acct.business_profile ?? {};
const checks = [
  ["statement descriptor", acct.settings?.payments?.statement_descriptor, null],
  ["support email", bp.support_email, null],
  ["support URL", bp.support_url, `${site}/refund`],
  ["website", bp.url, site],
];
for (const [label, value, want] of checks) {
  const norm = (v) =>
    String(v)
      .replace(/^https?:\/\//, "")
      .replace(/\/+$/, "");
  const ok = Boolean(value) && (!want || norm(value) === norm(want));
  const hint = ok || !want ? "" : `  (expected ${want})`;
  console.log(`${ok ? "✓" : "⚠"} ${label}: ${value || "not set"}${hint}`);
}
console.log(
  `• privacy and terms URLs: Dashboard → Settings → Public details (expected ${site}/privacy and ${site}/terms)`,
);

console.log(`\nChanged by this run (${changes.length}):`);
for (const line of changes) console.log(`  ${line}`);
if (!changes.length) console.log("  nothing: everything already matched");

console.log(
  "\nIDs in use (they must match Railway → web → Variables; a rename doesn't change them):",
);
for (const line of out) console.log(`  ${line}`);
