# Stripe: switching to live mode (owner guide)

What the code does (Phase 11 B1): the web server only starts when `STRIPE_MODE` matches the key:
`STRIPE_MODE=test` (or unset) needs an `sk_test_`/`rk_test_` key, `STRIPE_MODE=live` an
`sk_live_`/`rk_live_` key. A mismatch stops the new deployment with the log line
`refusing to start: Stripe mode and key don't match`, and Railway keeps the previous deployment
running. In live mode everyone may subscribe; in test mode only `BILLING_TEST_ALLOWLIST` emails.

Never paste a key into chat. Keys go into Railway variables, or into your own PowerShell window
for one command (step 4).

## 1. Activate the live account and Managed Payments

1. Sign in at <https://dashboard.stripe.com>. Top right, switch **Test mode** off.
2. Click **Activate payments** (or **Complete your profile**) and fill in every step:
   business type **Sole proprietorship**, Florida address, your SSN or EIN, the bank account for
   payouts, and the public details (step 3 below). Submit.
3. Go to **Settings → Managed Payments** (in live mode) and finish the Managed Payments
   application/review there. Wait for the approval email.
4. Tick **A3** in [CHECKLIST.md](CHECKLIST.md) with the approval date.

## 2. Refund handling: "Email me for approval"

1. Live mode: **Settings → Managed Payments**.
2. Find the refund requests setting (customers can ask Link for refunds) and choose
   **Email me for approval**. Save.
3. If the wording differs, pick the option where Stripe/Link asks you before refunding.

## 3. Public details and the support email

Stripe can refund on its own if a customer escalation goes unanswered for 48 hours, so this
must be an inbox you read every day.

1. Live mode: **Settings → Business → Public details**.
2. Set:
   - **Support email:** `support@soraventiq.com` (must be the inbox you check daily: gate A4)
   - **Support URL:** `https://soraventiq.com/refund`
   - **Website:** `https://soraventiq.com`
   - **Privacy policy:** `https://soraventiq.com/privacy`
   - **Terms of service:** `https://soraventiq.com/terms`
   - **Statement descriptor:** `GETEDGEFRONT.COM` (what appears on card statements)
3. Save. After a change to the statement descriptor, update `STATEMENT_DESCRIPTOR_DISPLAY` in
   `apps/web/src/lib/brand.ts`: the Terms and the Refund policy quote it.

## 4. Products, prices, portal and webhook (by hand)

`scripts/stripe-setup.mjs` refuses live keys (owner, 2026-12-18), so live mode is set up in the
Dashboard. Use the test-mode setup as the model; every value is in
[stripe-setup.md](../stripe-setup.md).

- Product **Soraventiq Premium**, tax code `txcd_10000000`, with two tax-exclusive prices:
  **$20.00 USD / month** and **$200.00 USD / year**.
- **Customer Portal**: cancel at period end, no proration, no cancellation-reason question, update
  card, invoice history, switching between the two prices, headline "Soraventiq: manage your
  subscription", privacy and terms links, return link `https://soraventiq.com/account`.
- **Webhook** `https://soraventiq.com/api/stripe/webhook`, API version `2026-11-18.endive`, with
  the same 7 events as test.
- **Payment methods**: cards, Apple Pay, Google Pay and Link only.
- Check the public details from step 3.

Copy the two price IDs, the portal configuration ID and the webhook's signing secret for step 5.

## 5. Railway variables (web)

Railway → project → **web** → **Variables**. Before changing anything, write down the current
test values somewhere private (or keep them in your `.env`), for the rollback in step 7.

| Variable | Value |
|---|---|
| `STRIPE_SECRET_KEY` | the live `sk_live_…` key |
| `STRIPE_WEBHOOK_SECRET` | the live webhook's signing secret (step 4) |
| `STRIPE_PRICE_ID` | the monthly price ID |
| `STRIPE_PRICE_ID_ANNUAL` | the annual price ID |
| `STRIPE_PORTAL_CONFIGURATION_ID` | the portal configuration ID (`bpc_…`) |
| `STRIPE_MODE` | `live` |

Set them all in one go (Railway's **Raw Editor** or before clicking **Deploy**), so the service
restarts once. Watch **Deployments**: the new one must turn green. If its logs show
`refusing to start`, a value doesn't match: the old deployment is still serving; fix the variable.

## 6. Live test purchases (your own real card)

1. In a private window, sign in to your own Soraventiq account → **Pricing** → **Start 7-day
   free trial** → pay with your real card. Nothing is charged (7-day trial).
2. Back on the site: the header badge shows **PREMIUM**, Account shows **FREE TRIAL** with the
   trial end date, a station page shows the 5-minute section.
3. Account → **Manage billing** → **Cancel subscription** → confirm.
4. Account shows **Premium until …**, and the email "Your Premium subscription is cancelled. You
   keep Premium until … You won't be charged again." arrives within a few minutes.
5. **No-trial purchase.** The trial is once per account, so the account from step 1 now sees
   **Subscribe** (no trial). If it still shows Premium (cancelled but not ended), use Stripe →
   **Subscriptions** → that subscription → **Cancel subscription → Immediately** first. Then
   **Pricing → Subscribe**: your card is charged $20 + tax now.
6. **Refund it:** Stripe → **Payments** → the $20 payment → **Refund** (full). Then
   **Subscriptions** → the new subscription → **Cancel subscription → Immediately**.
7. Within a minute, Soraventiq's Account page shows the **Free** plan again (the webhook mirrored
   the cancellation). Note: Soraventiq mirrors subscriptions, not individual refunds; the refund
   itself shows in Stripe and on your card statement in 5–10 business days.
8. Stripe → **Developers → Webhooks → the endpoint → Event deliveries**: every delivery 2xx.
9. **Annual renewal notice (required before the annual plan goes live).** Check that
   `CRON_SECRET` is set on web and worker (same value) and `WEB_URL` on worker
   ([stripe-setup.md](../stripe-setup.md) step 9). Then the worker logs show a
   `renewal notices` line every day after 14:00 UTC, with `failed: 0`. The email itself was
   tested end to end in CI (fake Stripe, renewal 40 days out: one email with the date,
   "$200 plus applicable tax", and Account → Manage billing; a second run sends nothing).

## 7. Rollback (checkout broken, or anything wrong)

Railway → web → Variables: put the **test** values back (`STRIPE_SECRET_KEY` = `sk_test_…`,
`STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID`, `STRIPE_PORTAL_CONFIGURATION_ID` from test mode) and
`STRIPE_MODE=test`. Deploy. The allowlist is back: only `BILLING_TEST_ALLOWLIST` emails can start
checkout; everyone else sees "Subscriptions aren't available right now". The free site keeps
working throughout. Existing live subscribers keep their subscriptions in Stripe; fix forward and
switch back to live.
