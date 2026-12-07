import "server-only";

import { logJson } from "@/lib/deploy";

import { proApiEnabled } from "@/lib/pro/flag";

import { billingConfig, getStripe } from "./stripe";

/** A Premium price as Stripe has it (the amount is never hard-coded). */
export interface PremiumPrice {
  id: string;
  unitAmount: number; // smallest currency unit (cents)
  currency: string; // "usd"
  interval: string; // "month" | "year"
  /** Stripe tax_behavior: "exclusive" = tax added on top (our setting), "inclusive", "unspecified" */
  taxBehavior: string | null;
  /** The Stripe product it belongs to (Premium or Pro + API). */
  product: string | null;
}

/** The plans a visitor can choose (v3 Phase 17: Premium monthly / annual, Pro + API monthly). */
export type Plan = "monthly" | "annual" | "pro";
export const PLANS: readonly Plan[] = ["monthly", "annual", "pro"];

const TTL_MS = 10 * 60 * 1000;
const cache = new Map<string, { value: PremiumPrice | null; at: number }>();

/**
 * Read from Stripe's Price object and cached for 10 minutes per price, so changing a price in
 * Stripe updates the site with no code change. Null when unavailable: the UI then says so
 * instead of showing a made-up amount.
 */
export async function stripePrice(
  id: string,
  nowMs = Date.now(),
  { activeOnly = true }: { activeOnly?: boolean } = {},
): Promise<PremiumPrice | null> {
  // `activeOnly: false` for a price someone already pays: an archived price still renews.
  const cacheKey = activeOnly ? id : `${id}|any`;
  const hit = cache.get(cacheKey);
  if (hit && nowMs - hit.at < TTL_MS) return hit.value;
  let value: PremiumPrice | null = null;
  try {
    const p = await getStripe().prices.retrieve(id);
    if ((p.active || !activeOnly) && p.unit_amount != null && p.recurring) {
      value = {
        id: p.id,
        unitAmount: p.unit_amount,
        currency: p.currency,
        interval: p.recurring.interval,
        taxBehavior: p.tax_behavior ?? null,
        product: typeof p.product === "string" ? p.product : (p.product?.id ?? null),
      };
    }
  } catch (err) {
    logJson("error", "stripe price lookup failed", {
      error: err instanceof Error ? err.message : "unknown",
    });
    // keep a stale value rather than nothing, but retry soon
    if (hit?.value) return hit.value;
  }
  cache.set(cacheKey, { value, at: nowMs });
  return value;
}

function config() {
  try {
    return billingConfig();
  } catch {
    return null;
  }
}

/** The monthly Premium price (STRIPE_PRICE_ID). */
export async function premiumPrice(nowMs = Date.now()): Promise<PremiumPrice | null> {
  const c = config();
  return c ? stripePrice(c.priceId, nowMs) : null;
}

/** Both Premium prices; `annual` is null when STRIPE_PRICE_ID_ANNUAL isn't set or unavailable. */
export async function premiumPrices(
  nowMs = Date.now(),
): Promise<{ monthly: PremiumPrice | null; annual: PremiumPrice | null }> {
  const c = config();
  if (!c) return { monthly: null, annual: null };
  const [monthly, annual] = await Promise.all([
    stripePrice(c.priceId, nowMs),
    c.annualPriceId ? stripePrice(c.annualPriceId, nowMs) : Promise.resolve(null),
  ]);
  return { monthly, annual: annual && annual.interval === "year" ? annual : null };
}

/** The Stripe price id for a plan, or null when that plan isn't offered on this server. */
export function priceIdFor(plan: Plan): string | null {
  const c = config();
  if (!c) return null;
  if (plan === "pro") return proApiEnabled() ? c.proPriceId : null; // parked: not offered
  return plan === "annual" ? c.annualPriceId : c.priceId;
}

/** How to recognise a Pro + API subscription: its price, or any price of the same product. */
export async function proIdentity(
  nowMs = Date.now(),
): Promise<{ priceId: string | null; productId: string | null }> {
  const c = config();
  if (!c?.proPriceId || !proApiEnabled()) return { priceId: null, productId: null };
  return {
    priceId: c.proPriceId,
    productId: (await stripePrice(c.proPriceId, nowMs))?.product ?? null,
  };
}

/** The Pro + API price (STRIPE_PRICE_ID_PRO), or null when Pro isn't offered here. */
export async function proPrice(nowMs = Date.now()): Promise<PremiumPrice | null> {
  const c = config();
  return c?.proPriceId && proApiEnabled() ? stripePrice(c.proPriceId, nowMs) : null;
}
