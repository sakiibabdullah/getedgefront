import { getAuth, siteUrl } from "@/lib/auth/server";
import { sendEmail } from "@/lib/auth/email";
import * as T from "@/lib/auth/templates";
import { taxWording } from "@/lib/billing/disclosure";
import { formatDay, formatMoney } from "@/lib/billing/format";
import { json } from "@/lib/billing/http";
import { stripePrice } from "@/lib/billing/price";
import { sendRenewalNotices } from "@/lib/billing/renewal";
import { sqlRenewalStore } from "@/lib/billing/renewal-store";
import { billingConfig } from "@/lib/billing/stripe";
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
      send: (to, renewsOn, p) =>
        sendEmail(
          T.renewalNotice(
            to,
            formatDay(renewsOn, "UTC"),
            `${formatMoney(p.unitAmount, p.currency, true)} ${taxWording(p.taxBehavior)}`,
            accountUrl,
          ),
        ),
    },
    new Date(),
  );
  logJson(report.failed || report.late ? "error" : "info", "renewal notices", { ...report });
  return json(report);
}
