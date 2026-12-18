/**
 * Transactional email templates (v2 Phase 7 A). Plain, accessible HTML (one column, real text,
 * no images, no tracking pixels) plus a text version. Copy is operational, not legal.
 */

import { BRAND_DOMAIN, BRAND_NAME, SITE_URL, SUPPORT_EMAIL } from "@/lib/brand";

export interface Email {
  kind:
    | "verify"
    | "reset"
    | "password_changed"
    | "account_deleted"
    | "existing_account"
    | "trial_ending"
    | "subscription_cancelled"
    | "renewal_notice"
    | "alert";
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Where replies go (default: EMAIL_REPLY_TO, else the support address). */
  replyTo?: string;
}

const ESC: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]!);

function layout(title: string, paragraphs: string[], button?: { label: string; url: string }) {
  const body = paragraphs
    .map((p) => `<p style="margin:0 0 16px;line-height:1.5">${esc(p)}</p>`)
    .join("");
  const cta = button
    ? `<p style="margin:24px 0"><a href="${esc(button.url)}" style="display:inline-block;background:#0A6E69;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">${esc(button.label)}</a></p>` +
      `<p style="margin:0 0 16px;line-height:1.5;font-size:13px;color:#4A5552">If the button does not work, copy this link into your browser:<br><span style="word-break:break-all">${esc(button.url)}</span></p>`
    : "";
  return (
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title></head>` +
    `<body style="margin:0;padding:24px;background:#F4F5F2;color:#101A1C;font-family:Arial,Helvetica,sans-serif;font-size:16px">` +
    `<div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #DDE1DC;border-radius:12px;padding:28px">` +
    `<p style="margin:0 0 20px;font-weight:700;font-size:18px">${BRAND_NAME}</p><h1 style="margin:0 0 16px;font-size:20px">${esc(title)}</h1>` +
    body +
    cta +
    `<p style="margin:24px 0 0;font-size:13px;line-height:1.5;color:#4A5552">You received this because of an action on your ${BRAND_NAME} account. Questions: <a href="mailto:${SUPPORT_EMAIL}" style="color:#0A6E69">${SUPPORT_EMAIL}</a> · <a href="${SITE_URL}/terms" style="color:#0A6E69">Terms</a> · <a href="${SITE_URL}/privacy" style="color:#0A6E69">Privacy</a></p>` +
    `<p style="margin:8px 0 0;font-size:13px;color:#4A5552">${BRAND_NAME} · ${BRAND_DOMAIN}</p>` +
    `</div></body></html>`
  );
}

function plain(title: string, paragraphs: string[], link?: string) {
  return [
    BRAND_NAME,
    "",
    title,
    "",
    ...paragraphs.flatMap((p) => [p, ""]),
    ...(link ? [link, ""] : []),
    `Questions: ${SUPPORT_EMAIL}`,
    `Terms: ${SITE_URL}/terms · Privacy: ${SITE_URL}/privacy`,
    `${BRAND_NAME} · ${BRAND_DOMAIN}`,
  ].join("\n");
}

function make(
  kind: Email["kind"],
  to: string,
  subject: string,
  title: string,
  paragraphs: string[],
  button?: { label: string; url: string },
): Email {
  return {
    kind,
    to,
    subject,
    html: layout(title, paragraphs, button),
    text: plain(title, paragraphs, button?.url),
  };
}

export const verifyEmail = (to: string, url: string) =>
  make(
    "verify",
    to,
    `Confirm your ${BRAND_NAME} email`,
    "Confirm your email",
    [
      `Confirm this address to finish setting up your ${BRAND_NAME} account. The link works for 24 hours.`,
      "If you did not create an account, you can ignore this email.",
    ],
    { label: "Confirm email", url },
  );

export const resetPassword = (to: string, url: string) =>
  make(
    "reset",
    to,
    `Reset your ${BRAND_NAME} password`,
    "Reset your password",
    [
      `Someone asked to reset the password for this ${BRAND_NAME} account. The link works for 1 hour and can be used once.`,
      "If it was not you, ignore this email; your password stays the same.",
    ],
    { label: "Choose a new password", url },
  );

export const passwordChanged = (to: string, signInUrl: string) =>
  make(
    "password_changed",
    to,
    `Your ${BRAND_NAME} password was changed`,
    "Your password was changed",
    [
      `The password for your ${BRAND_NAME} account was just changed, and you were signed out on your other devices.`,
      "If you did not do this, reset your password right away from the sign-in page.",
    ],
    { label: "Go to sign in", url: signInUrl },
  );

export const accountDeleted = (to: string) =>
  make(
    "account_deleted",
    to,
    `Your ${BRAND_NAME} account was deleted`,
    "Your account was deleted",
    [
      `Your ${BRAND_NAME} account and its sign-in details have been deleted. You can keep using the free pages without an account.`,
      "If you did not ask for this, reply to this email.",
    ],
  );

export const existingAccount = (to: string, signInUrl: string, resetUrl: string) =>
  make(
    "existing_account",
    to,
    `You already have a ${BRAND_NAME} account`,
    "You already have an account",
    [
      `Someone tried to create a ${BRAND_NAME} account with this email, but you already have one. Nothing was changed.`,
      "Sign in with your existing account, or reset your password if you have forgotten it.",
      `Reset your password: ${resetUrl}`,
    ],
    { label: "Sign in", url: signInUrl },
  );

/** v2 Phase 8: sent when Stripe reports the trial is about to end (customer.subscription
 * trial_will_end). `when` and `amount` come from Stripe ("Dec 3, 2026", "$20.00"). */
export const trialEnding = (to: string, when: string, amount: string, accountUrl: string) =>
  make(
    "trial_ending",
    to,
    `Your ${BRAND_NAME} Premium trial ends soon`,
    "Your free trial ends soon",
    [
      `Your ${BRAND_NAME} Premium trial ends on ${when}. Your card will then be charged ${amount} for the first month, unless you cancel before.`,
      "To keep Premium, you don't need to do anything. To cancel, open your account page and choose Manage billing.",
    ],
    { label: "Manage billing", url: accountUrl },
  );

/** v2 legal pages (owner's text, Refund & Cancellation Policy): sent once when a webhook shows the
 * subscription newly set to cancel. `until` is when Premium ends ("Dec 3, 2026"). */
export const subscriptionCancelled = (to: string, until: string, accountUrl: string) =>
  make(
    "subscription_cancelled",
    to,
    `Your ${BRAND_NAME} Premium subscription is cancelled`,
    "Your subscription is cancelled",
    [
      `Your Premium subscription is cancelled. You keep Premium until ${until}. You won't be charged again.`,
    ],
    { label: "Open your account", url: accountUrl },
  );

/** v3 Phase 17 (Florida Stat. 501.165(2)(b)): sent ~45 days before an annual plan renews.
 * Owner's copy (annual-plan-addendum.md §4), word for word; only the placeholders are filled.
 * `price` "$200.00"; `amountWithTax` "$214.00", from Stripe's preview of the renewal invoice, when
 * known; `card` "Visa ending 4242" when known (else "your payment method on file"). Its own
 * footer: a required notice, so no unsubscribe link. Replies go to the support address. */
export interface RenewalNoticeInput {
  renewsOn: string;
  price: string;
  amountWithTax: string | null;
  card: string | null;
  accountUrl: string;
}

export function renewalNotice(to: string, n: RenewalNoticeInput): Email {
  const withTax = n.amountWithTax ? ` (${n.amountWithTax} including tax)` : "";
  const card = n.card ? `your ${n.card}` : "your payment method on file";
  const subject = `Your ${BRAND_NAME} Premium annual plan renews on ${n.renewsOn}`;
  const b = (t: string) => `<strong>${esc(t)}</strong>`;
  const p = (inner: string) => `<p style="margin:0 0 16px;line-height:1.5">${inner}</p>`;
  const link = (url: string, label = url) =>
    `<a href="${esc(url)}" style="color:#0A6E69">${esc(label)}</a>`;
  const small = 'style="margin:0 0 8px;font-size:13px;line-height:1.5;color:#4A5552"';
  const html =
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(subject)}</title></head>` +
    `<body style="margin:0;padding:24px;background:#F4F5F2;color:#101A1C;font-family:Arial,Helvetica,sans-serif;font-size:16px">` +
    `<div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #DDE1DC;border-radius:12px;padding:28px">` +
    p("Hi,") +
    p(
      `Your ${b(`${BRAND_NAME} Premium annual plan renews automatically on ${n.renewsOn}`)}. On that date we'll charge ${b(`${n.price} plus applicable tax`)}${esc(withTax)} to ${esc(card)}, unless you cancel before then.`,
    ) +
    p(
      `${b("To cancel or change plans:")} sign in and go to ${b("Account → Manage billing")}: ${link(n.accountUrl)}. If you cancel, you keep Premium until ${esc(n.renewsOn)} and won't be charged again.`,
    ) +
    p(
      `Questions? Reply to this email or write to ${link(`mailto:${SUPPORT_EMAIL}`, SUPPORT_EMAIL)}.`,
    ) +
    `<p ${small}>${BRAND_NAME} · ${link(`${SITE_URL}/terms`, "Terms")} · ${link(`${SITE_URL}/refund`, "Refund & Cancellation Policy")}</p>` +
    `<p ${small}>You're receiving this because you have an annual subscription. It's a required notice, so there is no unsubscribe link.</p>` +
    `</div></body></html>`;
  const text = [
    "Hi,",
    "",
    `Your ${BRAND_NAME} Premium annual plan renews automatically on ${n.renewsOn}. On that date we'll charge ${n.price} plus applicable tax${withTax} to ${card}, unless you cancel before then.`,
    "",
    `To cancel or change plans: sign in and go to Account → Manage billing: ${n.accountUrl}. If you cancel, you keep Premium until ${n.renewsOn} and won't be charged again.`,
    "",
    `Questions? Reply to this email or write to ${SUPPORT_EMAIL}.`,
    "",
    `${BRAND_NAME} · Terms: ${SITE_URL}/terms · Refund & Cancellation Policy: ${SITE_URL}/refund`,
    "",
    "You're receiving this because you have an annual subscription. It's a required notice, so there is no unsubscribe link.",
  ].join("\n");
  return { kind: "renewal_notice", to, subject, html, text, replyTo: SUPPORT_EMAIL };
}

/** Phase 11 B4: an operator alert (to ALERT_EMAIL, never to a customer). Plain facts only. */
export const operatorAlert = (to: string, subject: string, lines: string[]) =>
  make("alert", to, `[${BRAND_NAME} alert] ${subject}`, subject, [
    ...lines,
    `Sent by the ${BRAND_NAME} web service.`,
  ]);
