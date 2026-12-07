import "server-only";

import { billingDb, iso, toBool, toDate } from "./db";
import type { RenewalDeps } from "./renewal";

/** The database half of RenewalDeps (billing.subscriptions, billing.renewal_notices). */
export function sqlRenewalStore(): Pick<
  RenewalDeps,
  "candidates" | "claim" | "release" | "markSent"
> {
  const { db } = billingDb();
  // A claim left by a run that died between claiming and sending is taken over after an hour.
  const STALE_CLAIM_MS = 60 * 60 * 1000;
  return {
    async candidates(from, until) {
      const rows = await db
        .selectFrom("subscriptions")
        .selectAll()
        .where("status", "=", "active")
        .where("current_period_end", ">", from.toISOString())
        .where("current_period_end", "<=", until.toISOString())
        .execute();
      return rows.map((r) => ({
        userId: r.user_id,
        sub: {
          id: r.stripe_subscription_id,
          status: r.status,
          priceId: r.price_id,
          productId: r.product_id ?? null,
          currentPeriodEnd: toDate(r.current_period_end),
          cancelAtPeriodEnd: toBool(r.cancel_at_period_end),
          cancelAt: toDate(r.cancel_at),
          trialEnd: toDate(r.trial_end),
          canceledAt: toDate(r.canceled_at),
          endedAt: toDate(r.ended_at),
          latestInvoiceStatus: r.latest_invoice_status,
        },
      }));
    },
    async claim(subId, periodEnd, userId, now) {
      const key = { stripe_subscription_id: subId, period_end: iso(periodEnd)! };
      const inserted = await db
        .insertInto("renewal_notices")
        .values({ ...key, user_id: userId, claimed_at: now.toISOString(), sent_at: null })
        .onConflict((oc) => oc.columns(["stripe_subscription_id", "period_end"]).doNothing())
        .returning("stripe_subscription_id")
        .executeTakeFirst();
      if (inserted) return true;
      const retaken = await db
        .updateTable("renewal_notices")
        .set({ claimed_at: now.toISOString() })
        .where("stripe_subscription_id", "=", key.stripe_subscription_id)
        .where("period_end", "=", key.period_end)
        .where("sent_at", "is", null)
        .where("claimed_at", "<", new Date(now.getTime() - STALE_CLAIM_MS).toISOString())
        .returning("stripe_subscription_id")
        .executeTakeFirst();
      return retaken !== undefined;
    },
    async release(subId, periodEnd) {
      await db
        .deleteFrom("renewal_notices")
        .where("stripe_subscription_id", "=", subId)
        .where("period_end", "=", iso(periodEnd)!)
        .where("sent_at", "is", null)
        .execute();
    },
    async markSent(subId, periodEnd, now) {
      await db
        .updateTable("renewal_notices")
        .set({ sent_at: now.toISOString() })
        .where("stripe_subscription_id", "=", subId)
        .where("period_end", "=", iso(periodEnd)!)
        .execute();
    },
  };
}
