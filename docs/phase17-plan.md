# v3 Phase 17: plans and API

Scope from `docs/CONTEXT_v3.md` §4 row 17: annual plan ($200/yr); a "Pro + API" plan (~$49/mo):
read-only REST API with keys, rate limits, docs; CSV export. Done when: Stripe plans live; API keys
can be created and revoked; usage metered. Stripe stays in **test mode**; the owner does the live
switch. No design covers this phase (`design/v2/Pricing.dc.html` and `Account.dc.html` are the
nearest).

## 1. Built now: the annual plan (branch `v3-phase-17-plans`)

- **Stripe:** `apps/web/scripts/stripe-setup.mjs` also creates or checks the price
  `edgefront_premium_annual_usd`: $200.00 USD per year, tax exclusive, on the same Premium product.
  It prints `STRIPE_PRICE_ID_ANNUAL`. Without that variable the site offers monthly only.
- **Pricing page:** under the monthly price, "or $200 per year (save $40)". Both amounts are read
  from Stripe, and the saving is computed from them. A Monthly / Annual switch sits above the
  renewal terms. The terms and the button follow the choice: "7-day free trial, then $200/year
  plus applicable tax, renewing automatically each year until you cancel…".
- **Checkout:** the browser sends only the plan name (`monthly` or `annual`); the server picks the
  price. Anything else is refused with 400. The trial is the same 7 days, once per account.
- **Account:** "Premium · $200 / year": the price of the user's own subscription.
- Entitlement is unchanged: either price gives Premium.
- **Tests:** a unit test for the annual terms, and an e2e test for the switch, the terms, the
  annual price in checkout, and the account line.

## 2. Annual renewal notice (branch `v3-phase-17-renewal-notice`)

Florida Stat. 501.165(2)(b): one email about 45 days before each annual renewal. It states the
date, the price with its tax wording, that the plan renews automatically unless cancelled, and how
to cancel (Account → Manage billing). The worker triggers it daily at 14:00 UTC through
`POST /api/internal/renewal-notices` (`CRON_SECRET`). `billing.renewal_notices` makes sure each
renewal is sent once. The live checklist row is in `infra/launch/CHECKLIST.md`.

## 3. Owner's answers (2026-12-07)

1. Plan switching on in the portal. Monthly → annual: at once, prorated credit. Annual → monthly:
   at the renewal, no refund. Pro + API ↔ Premium the same way.
2. Legal wording (annual, API terms): written by the owner's designer, not by us.
3. Designs (pricing with 3 plans, API keys, API docs, CSV) come from the designer. Back end first.
4. Pro + API: $49/month, no trial, monthly only.
5. API: the full list above, read-only JSON, sources (incl. ECMWF CC BY 4.0) in the docs and in
   every response. No venue or market data.
6. 3 keys (shown once, hashed, revocable), 60/min, 50,000/month, 429, never extra charges.
7. Counted per key per day, shown on the Account page. No Stripe metered billing.
8. CSV for Premium and Pro + API (not Free), at most 50 downloads a day per account.
9. `getedgefront.com/api/pro/v1` for now.

## 4. Built, then parked: Pro + API back end (branch `v3-phase-17-pro-api`)

**Parked (owner, 2026-12-07):** the API is for later. The code stays, switched off by
`PRO_API_ENABLED` (default false): no Pro plan on any page, in checkout or in the portal; no
account counts as Pro; `/api/pro/v1/*` and `/api/account/api-keys*` answer 404.
`stripe-setup.mjs` sets up Pro only with `--with-pro`. CSV downloads (Premium) are not parked.
The plan-switching gaps below only concern Pro and are parked with it.

- **Stripe:** `stripe-setup.mjs` creates the product "EdgeFront Pro + API" with a price of
  $49/month (`edgefront_pro_api_monthly_usd`). It prints `STRIPE_PRICE_ID_PRO` and turns plan
  switching on in the portal.
- **Checkout:** accepts `plan: "pro"`, with no trial. Subscribers switch plans in the portal;
  checkout still refuses them (409).
- **Plan detection:** `billing.subscriptions.product_id` (migration 0020) is mirrored from
  Stripe. An account is Pro + API when its active subscription is on the Pro product. An old or
  archived Pro price still counts. The session summary has `plan: free | premium | pro`.
- **Keys, limits, usage:** schema `pro` (migration 0020) holds `api_keys` (SHA-256 hashes only),
  `api_usage` (per key per UTC day) and `csv_downloads`. See `docs/api-pro-v1.md`.
- **API:** `/api/pro/v1/…`, 13 endpoints. Two new internal FastAPI routes serve 7 days of METARs
  and 5-minute readings, and one serves 90 days of CLI/DSM.
- **CSV:** `/api/export/stations/:id/{metars|five-minute|daily-summaries|climate}`.
- **Account data:** `GET/POST /api/account/api-keys`, `DELETE /api/account/api-keys/:id`. This is
  JSON for the Account page; the UI waits for the design.
- **Tests:** unit tests (keys, limits, routing, venue removal, source credits, CSV escaping, plan
  detection) and Python tests for the new internal routes. The e2e test covers buying Pro, keys
  shown once, API calls, the 3-key limit, revocation, a key stopping when the plan ends, CSV for
  Pro, and 403 for Free.

### Plan switching: what Stripe's portal can and can't do

The portal delays a change to the renewal only on two conditions:

- `shortening_interval` (annual → monthly);
- `decreasing_item_amount`.

`decreasing_item_amount` also counts monthly → annual as a decrease, because $200/yr costs less
than 12 × $20. Turning it on would delay monthly → annual, against your rule. So only
`shortening_interval` is set, with `proration_behavior: always_invoice`. Result:

| Switch | Your rule | Portal |
|---|---|---|
| Premium monthly → annual | at once, prorated | at once, prorated ✓ |
| Premium annual → monthly | at renewal, no refund | at renewal ✓ |
| Premium monthly → Pro | at once, prorated | at once, prorated ✓ |
| Pro → Premium monthly | at renewal | **at once**; the unused Pro time becomes a credit on the customer's Stripe balance (used on later invoices, never paid back to the card) |
| Premium annual → Pro | at once | **at renewal** (a shorter interval) |
| Pro → Premium annual | at renewal | at once, prorated |

All six would match if we ran switching ourselves: a "Change plan" button on our Pricing or
Account page, with the server choosing "now" or "at renewal" per your rules. That needs the
designer's pricing design and is not built.

## 5. Still open

- UI: the 3-plan pricing page, the Account → API keys section with usage, the API docs page and
  the CSV buttons, from the designer's designs.
- Legal text: annual wording and API terms, from the designer.
- Live: run `stripe-setup.mjs` with the test key, then set `STRIPE_PRICE_ID_PRO` (web).
