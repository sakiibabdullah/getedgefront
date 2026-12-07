/**
 * Annual renewal notices (v3 Phase 17; Florida Stat. 501.165(2)(b)): a subscription of 12 months
 * or more gets an email 30–60 days before it renews, saying that it renews automatically unless
 * cancelled, when, for how much, and how to cancel. We aim for 45 days before the renewal; the
 * daily job (worker → POST /api/internal/renewal-notices) catches up on any day it missed.
 *
 * Independent of HTTP, the database and Stripe, so every case is unit-tested in memory. Each
 * renewal (subscription id + period end) is claimed in billing.renewal_notices before the email
 * goes out, so two runs at once, or a run repeated after a crash, never send it twice; a failed
 * send releases the claim and the next run tries again.
 */
import { scheduledEnd, type SubscriptionSnapshot } from "./entitlement";

const DAY_MS = 86_400_000;
/** Sent this many days before the renewal (within Florida's 30–60 day window). */
export const RENEWAL_NOTICE_DAYS = 45;
/** Fewer days than this left: still sent (better late than never) but reported as late. */
export const RENEWAL_NOTICE_MIN_DAYS = 30;

export interface RenewalPrice {
  unitAmount: number;
  currency: string;
  interval: string; // only "year" gets a notice
  taxBehavior: string | null;
}

export interface RenewalCandidate {
  userId: string;
  sub: SubscriptionSnapshot;
}

export interface RenewalDeps {
  /** Active subscriptions whose current period ends in (from, until]. */
  candidates(from: Date, until: Date): Promise<RenewalCandidate[]>;
  /** The subscription's Stripe price (archived prices included). Null: couldn't be read. */
  priceOf(priceId: string): Promise<RenewalPrice | null>;
  /** True if this run now owns the notice for that renewal (nobody sent or is sending it). */
  claim(subId: string, periodEnd: Date, userId: string, now: Date): Promise<boolean>;
  release(subId: string, periodEnd: Date): Promise<void>;
  markSent(subId: string, periodEnd: Date, now: Date): Promise<void>;
  emailOf(userId: string): Promise<string | null>;
  send(to: string, renewsOn: Date, price: RenewalPrice, subId: string): Promise<void>;
}

export interface RenewalReport {
  /** subscriptions renewing within the window */
  checked: number;
  sent: number;
  /** of `sent`: fewer than RENEWAL_NOTICE_MIN_DAYS days were left */
  late: number;
  /** not annual, already sent, set to cancel, or no account email */
  skipped: number;
  /** price unreadable or the email failed; retried on the next run */
  failed: number;
}

/** The renewal date if this subscription is due a notice at `now`, else null. */
export function renewalNoticeDue(s: SubscriptionSnapshot, now: Date): Date | null {
  if (s.status !== "active" || !s.currentPeriodEnd || !s.priceId) return null;
  if (scheduledEnd(s)) return null; // set to cancel: it won't renew
  const left = s.currentPeriodEnd.getTime() - now.getTime();
  return left > 0 && left <= RENEWAL_NOTICE_DAYS * DAY_MS ? s.currentPeriodEnd : null;
}

export async function sendRenewalNotices(deps: RenewalDeps, now: Date): Promise<RenewalReport> {
  const report: RenewalReport = { checked: 0, sent: 0, late: 0, skipped: 0, failed: 0 };
  const until = new Date(now.getTime() + RENEWAL_NOTICE_DAYS * DAY_MS);
  for (const { userId, sub } of await deps.candidates(now, until)) {
    report.checked++;
    const renewsOn = renewalNoticeDue(sub, now);
    if (!renewsOn) {
      report.skipped++;
      continue;
    }
    const price = await deps.priceOf(sub.priceId!);
    if (!price) {
      report.failed++; // can't tell the amount (or whether it's annual): try again next run
      continue;
    }
    if (price.interval !== "year") {
      report.skipped++;
      continue;
    }
    const to = await deps.emailOf(userId);
    if (!to || !(await deps.claim(sub.id, renewsOn, userId, now))) {
      report.skipped++;
      continue;
    }
    try {
      await deps.send(to, renewsOn, price, sub.id);
    } catch {
      await deps.release(sub.id, renewsOn);
      report.failed++;
      continue;
    }
    await deps.markSent(sub.id, renewsOn, now);
    report.sent++;
    if (renewsOn.getTime() - now.getTime() < RENEWAL_NOTICE_MIN_DAYS * DAY_MS) report.late++;
  }
  return report;
}
