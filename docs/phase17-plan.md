# v3 Phase 17: plans and API (plan)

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

## 2. Questions for you

- **Q1. Monthly ↔ annual switching.** Today the Customer Portal allows no plan changes (your
  earlier decision). Should subscribers be able to switch between monthly and annual in the
  portal? Stripe would prorate: switching to annual charges the difference now. Or keep switching
  off, so a switch means cancel and subscribe again?
- **Q2. Legal pages.** Terms and the Refund & Cancellation Policy mention monthly billing. They
  need annual wording (refunds on annual plans, renewal notice). That's your text; I won't write
  it. Also: the API needs API terms (allowed use, no resale or redistribution, limits).
- **Q3. Design.** Pricing with three plans, an account "API keys" section, the API docs page and
  CSV buttons: will your designer provide them, or should I build from this plan in the existing
  style?
- **Q4. Pro + API: price and contents.** $49/month (monthly only, or also annual?). Does it
  include everything in Premium? Free trial or not? My proposal: $49/month, includes Premium, no
  trial (API access is easy to bulk-copy in 7 days).
- **Q5. What the API serves.** My proposal: read-only JSON at `/api/pro/v1/…`:
  - stations;
  - latest METAR and high/low so far;
  - METAR history (up to 7 days);
  - 5-minute readings (up to 7 days);
  - CLI and DSM reports;
  - NWS forecast;
  - model guidance;
  - NBM ranges;
  - climate (daily history, normals, records);
  - rain and snow.

  Same values, sources and time stamps as the site. No venue mapping or market data.

  IFS and AIFS are CC BY 4.0, so the API carries the ECMWF attribution. OK, or a smaller first set?
- **Q6. Keys and limits.** My proposal:
  - up to 3 keys per account;
  - shown once at creation, stored hashed;
  - revocable at any time;
  - 60 requests a minute and 50,000 a month per account;
  - over the limit: 429 with `Retry-After`, never a surprise charge.

  Numbers OK?
- **Q7. "Usage metered".** My proposal: we count requests per key per day. Users see their usage
  on the account page and you see it in the logs. No usage-based billing in Stripe. Or do you want
  Stripe metered billing (pay per request above a quota)?
- **Q8. CSV export: who and what.** My proposal: Premium and Pro + API get CSV downloads on the
  station page:
  - METAR reports (up to 7 days);
  - 5-minute readings (up to 7 days);
  - daily summaries (CLI/DSM, 90 days);
  - climate daily history (any range up to the record).

  Each file carries a header line with sources and the generation time. Free gets none. OK?
- **Q9. Where the API lives.** `getedgefront.com/api/pro/v1` (through the web app, like the
  Premium routes) or a separate `api.getedgefront.com` (the FastAPI service directly)? The first is
  simpler; the second keeps API load off the website.

Once Q3–Q9 are answered, part 2 (Pro + API plan, keys, limits, metering, docs, CSV) follows on its
own branch.
