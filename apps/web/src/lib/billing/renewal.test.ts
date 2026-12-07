import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { renewalNotice } from "@/lib/auth/templates";
import { cronAuthorized } from "@/lib/internal-auth";

import type { SubscriptionSnapshot } from "./entitlement";
import {
  RENEWAL_NOTICE_DAYS,
  renewalNoticeDue,
  sendRenewalNotices,
  type RenewalDeps,
  type RenewalPrice,
} from "./renewal";

const DAY = 86_400_000;
const NOW = new Date("2027-10-20T14:00:00Z");
const ANNUAL: RenewalPrice = {
  unitAmount: 20000,
  currency: "usd",
  interval: "year",
  taxBehavior: "exclusive",
};
const MONTHLY: RenewalPrice = { ...ANNUAL, unitAmount: 2000, interval: "month" };

const sub = (over: Partial<SubscriptionSnapshot> = {}): SubscriptionSnapshot => ({
  id: "sub_1",
  status: "active",
  priceId: "price_annual",
  currentPeriodEnd: new Date(NOW.getTime() + 45 * DAY),
  cancelAtPeriodEnd: false,
  cancelAt: null,
  trialEnd: null,
  canceledAt: null,
  endedAt: null,
  latestInvoiceStatus: "paid",
  ...over,
}); // prettier-ignore

/** In-memory deps: `subs` by user id; prices by id; records claims and sends. */
function memory(subs: Record<string, SubscriptionSnapshot>, prices: Record<string, RenewalPrice | null> = { price_annual: ANNUAL, price_monthly: MONTHLY }) {
  const claims = new Map<string, { sentAt: Date | null }>();
  const sent: { to: string; renewsOn: Date; price: RenewalPrice }[] = [];
  const k = (id: string, end: Date) => `${id}@${end.toISOString()}`;
  let failNext = false;
  const deps: RenewalDeps = {
    candidates: async (from, until) =>
      Object.entries(subs)
        .filter(([, s]) => s.status === "active" && s.currentPeriodEnd! > from && s.currentPeriodEnd! <= until)
        .map(([userId, s]) => ({ userId, sub: s })),
    priceOf: async (id) => prices[id] ?? null,
    claim: async (id, end) => (claims.has(k(id, end)) ? false : (claims.set(k(id, end), { sentAt: null }), true)),
    release: async (id, end) => void claims.delete(k(id, end)),
    markSent: async (id, end, now) => void (claims.get(k(id, end))!.sentAt = now),
    emailOf: async (userId) => (userId === "ghost" ? null : `${userId}@example.org`),
    send: async (to, renewsOn, price) => {
      if (failNext) {
        failNext = false;
        throw new Error("resend down");
      }
      sent.push({ to, renewsOn, price });
    },
  };
  return { deps, sent, claims, failOnce: () => (failNext = true) };
} // prettier-ignore

describe("annual renewal notice: who is due (v3 Phase 17)", () => {
  it("active and renewing within 45 days → due on the period end", () => {
    expect(renewalNoticeDue(sub(), NOW)).toEqual(sub().currentPeriodEnd);
    expect(renewalNoticeDue(sub({ currentPeriodEnd: new Date(NOW.getTime() + 2 * DAY) }), NOW)).not.toBeNull();
  }); // prettier-ignore
  it("not yet 45 days before, already renewed, or no period → not due", () => {
    for (const end of [new Date(NOW.getTime() + 46 * DAY), new Date(NOW.getTime() - DAY), null]) {
      expect(renewalNoticeDue(sub({ currentPeriodEnd: end }), NOW)).toBeNull();
    }
  });
  it("set to cancel, or not active (trial, past due, canceled) → not due", () => {
    expect(renewalNoticeDue(sub({ cancelAtPeriodEnd: true }), NOW)).toBeNull();
    expect(renewalNoticeDue(sub({ cancelAt: new Date(NOW.getTime() + 10 * DAY) }), NOW)).toBeNull();
    for (const status of ["trialing", "past_due", "canceled", "unpaid", "paused"]) {
      expect(renewalNoticeDue(sub({ status }), NOW)).toBeNull();
    }
  });
  it("aims for 45 days, inside Florida's 30–60 day window", () => {
    expect(RENEWAL_NOTICE_DAYS).toBeGreaterThanOrEqual(30);
    expect(RENEWAL_NOTICE_DAYS).toBeLessThanOrEqual(60);
  });
});

describe("annual renewal notice: sending", () => {
  it("one email per renewal, even when the job runs again", async () => {
    const m = memory({ alice: sub() });
    expect(await sendRenewalNotices(m.deps, NOW)).toEqual({ checked: 1, sent: 1, late: 0, skipped: 0, failed: 0 });
    expect(m.sent).toEqual([{ to: "alice@example.org", renewsOn: sub().currentPeriodEnd, price: ANNUAL }]);
    expect(await sendRenewalNotices(m.deps, new Date(NOW.getTime() + DAY))).toMatchObject({ sent: 0, skipped: 1 });
    expect(m.sent).toHaveLength(1);
  }); // prettier-ignore
  it("the next year's renewal gets its own notice", async () => {
    const s = sub();
    const m = memory({ alice: s });
    await sendRenewalNotices(m.deps, NOW);
    s.currentPeriodEnd = new Date(s.currentPeriodEnd!.getTime() + 365 * DAY); // renewed
    await sendRenewalNotices(m.deps, new Date(NOW.getTime() + 365 * DAY));
    expect(m.sent).toHaveLength(2);
  });
  it("monthly plans, cancelling plans and accounts without an email get nothing", async () => {
    const m = memory({
      monthly: sub({ id: "sub_m", priceId: "price_monthly", currentPeriodEnd: new Date(NOW.getTime() + 20 * DAY) }),
      leaving: sub({ id: "sub_c", cancelAtPeriodEnd: true }),
      ghost: sub({ id: "sub_g" }),
    });
    expect(await sendRenewalNotices(m.deps, NOW)).toEqual({ checked: 3, sent: 0, late: 0, skipped: 3, failed: 0 });
    expect(m.claims.size).toBe(0);
  }); // prettier-ignore
  it("a failed send releases the claim, so the next run sends it", async () => {
    const m = memory({ alice: sub() });
    m.failOnce();
    expect(await sendRenewalNotices(m.deps, NOW)).toMatchObject({ sent: 0, failed: 1 });
    expect(m.claims.size).toBe(0);
    expect(await sendRenewalNotices(m.deps, NOW)).toMatchObject({ sent: 1, failed: 0 });
  });
  it("an unreadable price fails (retried), never guesses an amount", async () => {
    const m = memory({ alice: sub() }, { price_annual: null });
    expect(await sendRenewalNotices(m.deps, NOW)).toMatchObject({ sent: 0, failed: 1 });
    expect(m.sent).toHaveLength(0);
  });
  it("a missed window is caught up, and reported late under 30 days", async () => {
    const m = memory({ alice: sub({ currentPeriodEnd: new Date(NOW.getTime() + 20 * DAY) }) });
    expect(await sendRenewalNotices(m.deps, NOW)).toMatchObject({ sent: 1, late: 1 });
  });
});

describe("annual renewal notice: the email (owner's copy, annual-plan-addendum.md §4)", () => {
  const base = { renewsOn: "Dec 4, 2027", price: "$200.00", accountUrl: "https://getedgefront.com/account" };
  it("renewal date, price plus tax, the card, how to cancel; replies go to support", () => {
    const e = renewalNotice("a@example.org", { ...base, amountWithTax: "$214.00", card: "Visa ending 4242" });
    expect(e.kind).toBe("renewal_notice");
    expect(e.replyTo).toBe("support@getedgefront.com");
    expect(e.subject).toBe("Your EdgeFront Premium annual plan renews on Dec 4, 2027");
    expect(e.text).toBe([
      "Hi,", "",
      "Your EdgeFront Premium annual plan renews automatically on Dec 4, 2027. On that date we'll charge $200.00 plus applicable tax ($214.00 including tax) to your Visa ending 4242, unless you cancel before then.", "",
      "To cancel or change plans: sign in and go to Account → Manage billing: https://getedgefront.com/account. If you cancel, you keep Premium until Dec 4, 2027 and won't be charged again.", "",
      "Questions? Reply to this email or write to support@getedgefront.com.", "",
      "EdgeFront · Terms: https://getedgefront.com/terms · Refund & Cancellation Policy: https://getedgefront.com/refund", "",
      "You're receiving this because you have an annual subscription. It's a required notice, so there is no unsubscribe link.",
    ].join("\n"));
    expect(e.html).toContain("<strong>EdgeFront Premium annual plan renews automatically on Dec 4, 2027</strong>");
    expect(e.html).toContain('href="https://getedgefront.com/account"');
    expect(e.html).toContain('href="https://getedgefront.com/refund"');
    expect(e.html).toContain('href="mailto:support@getedgefront.com"');
  });
  it("without the card or the taxed total: no guess", () => {
    const e = renewalNotice("a@example.org", { ...base, amountWithTax: null, card: null });
    expect(e.text).toContain("charge $200.00 plus applicable tax to your payment method on file, unless");
  });
}); // prettier-ignore

describe("worker → web authorization (CRON_SECRET)", () => {
  const secret = "s".repeat(40);
  const req = (auth?: string) => new Request("http://x/api/internal/renewal-notices", { method: "POST", headers: auth ? { authorization: auth } : {} });
  it("accepts only the exact bearer secret", () => {
    expect(cronAuthorized(req(`Bearer ${secret}`), secret)).toBe(true);
    expect(cronAuthorized(req(`Bearer ${secret}x`), secret)).toBe(false);
    expect(cronAuthorized(req(secret), secret)).toBe(false);
    expect(cronAuthorized(req(), secret)).toBe(false);
  });
  it("fails closed when the secret is unset or short", () => {
    expect(cronAuthorized(req("Bearer "), undefined)).toBe(false);
    expect(cronAuthorized(req("Bearer short"), "short")).toBe(false);
  });
}); // prettier-ignore
