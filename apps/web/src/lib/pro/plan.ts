import "server-only";

import { entitlementFrom, planOf, type PlanName } from "@/lib/billing/entitlement";
import { proIdentity } from "@/lib/billing/price";
import { sqlStore } from "@/lib/billing/store";

/** The account's plan, from billing.subscriptions (never from the request). */
export async function planForUser(userId: string, now = new Date()): Promise<PlanName> {
  const e = entitlementFrom(await sqlStore().subscriptionsOf(userId), now);
  return e.tier === "premium" ? planOf(e, await proIdentity()) : "free";
}
