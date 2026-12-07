import { getAuth, siteUrl } from "@/lib/auth/server";
import { sendEmail } from "@/lib/auth/email";
import * as T from "@/lib/auth/templates";
import type Stripe from "stripe";

import { CARD_BRANDS, formatDay, formatMoney } from "@/lib/billing/format";
import { json } from "@/lib/billing/http";
import { stripePrice } from "@/lib/billing/price";
import { sendRenewalNotices } from "@/lib/billing/renewal";
import { sqlRenewalStore } from "@/lib/billing/renewal-store";
import { billingConfig, getStripe } from "@/lib/billing/stripe";
import { logJson } from "@/lib/deploy";
import { cronAuthorized } from "@/lib/internal-auth";

/**
 * Annual renewal notices (v3 Phase 17, Florida Stat. 501.165(2)(b)). Called once a day by the
 * worker with CRON_SECRET; sends each annual subscriber one email ~45 days before the renewal
 * (see lib/billing/renewal.ts). Answers with counts only, never addresses.
 */
export async function POST(req: Request) {
  if (!cronAuthorized(req)) return json({ error: "unauthorized" }, 401);
  try {
    billingConfig();
  } catch {
    return json({ error: "billing not configured" }, 503);
  }
  const accountUrl = `${siteUrl()}/account`;
  const report = await sendRenewalNotices(
    {
      ...sqlRenewalStore(),
      priceOf: (id) => stripePrice(id, Date.now(), { activeOnly: false }),
      emailOf: async (userId) => {
        const ctx = await getAuth().$context;
        return (await ctx.internalAdapter.findUserById(userId))?.email ?? null;
      },
      send: async (to, renewsOn, p, subId) => {
        const extra = await stripeDetails(subId);
        await sendEmail(
          T.renewalNotice(to, {
            renewsOn: formatDay(renewsOn, "UTC"),
            price: formatMoney(p.unitAmount, p.currency),
            amountWithTax: extra.amountWithTax,
            card: extra.card,
            accountUrl,
          }),
        );
      },
    },
    new Date(),
  );
  logJson(report.failed || report.late ? "error" : "info", "renewal notices", { ...report });
  return json(report);
}

/**
 * The card ("Visa ending 4242") and the renewal's total with tax, from Stripe. Both optional: if
 * Stripe can't say, the email names "your payment method on file" and the price plus tax only.
 */
async function stripeDetails(subId: string) {
  let card: string | null = null;
  let amountWithTax: string | null = null;
  try {
    const sub = await getStripe().subscriptions.retrieve(subId, {
      expand: ["default_payment_method"],
    });
    const pm = sub.default_payment_method as Stripe.PaymentMethod | string | null;
    if (pm && typeof pm === "object" && pm.card) {
      card = `${CARD_BRANDS[pm.card.brand] ?? pm.card.brand} ending ${pm.card.last4}`;
    }
  } catch {
    card = null;
  }
  try {
    const preview = await getStripe().invoices.createPreview({ subscription: subId });
    if ((preview.total_taxes ?? []).some((t) => t.amount > 0)) {
      amountWithTax = formatMoney(preview.total, preview.currency);
    }
  } catch {
    amountWithTax = null;
  }
  return { card, amountWithTax };
}
