# Rebrand inventory: EdgeFront → Soraventiq

Part 1 of the rebrand, taken from `main` at `f4e192f` on 2026-12-17. Search: `edgefront`, `edge front`,
`getedgefront`, any case, all tracked files. **1407 lines in 286 files.** This is the state **before** the change (Part 2,
2026-12-18); line numbers refer to that commit.

| Group | Lines | What happens |
|---|---|---|
| **Change** | 151 | Users, the owner or data providers see it |
| **Change (tests)** | 77 | Tests that check those texts; they change with them |
| **Docs** | 207 | Guides, context files and code comments: text updated |
| **Keep** | 972 | Internal names (decision 7), past records, approved designs |

Two images also have the name drawn into them, so a text search can't find it:
`apps/web/src/app/opengraph-image.png` and `twitter-image.png`. Both get regenerated. The icons
(`icon.svg`, `favicon.ico`, `apple-icon.png`, `icon-*.png`) show only the mark and stay as they are.

## 1. How getedgefront.com is set up today

| | Today (public DNS and live responses, 2026-12-17) |
|---|---|
| Main address | **Apex**, `https://getedgefront.com`. `www` answers 308 to the apex, path and query kept |
| DNS | **Namecheap** nameservers (`dns1/dns2.registrar-servers.com`), no Cloudflare |
| Hosting | Both names point at Railway (`www` is a CNAME to `opsgru6o.up.railway.app`) |
| Incoming mail | Namecheap email forwarding (`eforward*.registrar-servers.com`) |
| Sending mail | Resend records on `send.` and `resend._domainkey.`; DMARC `p=none` |
| LDM | `ldm.getedgefront.com` → 143.110.213.207, `/health` 200 |
| Search engines | **Not indexed**: `robots.txt` disallows everything, `X-Robots-Tag: noindex` |
| HSTS | Not sent |

`soraventiq.com` is registered at Namecheap with the same nameservers. The apex and `www` still show the
Namecheap parking setup, mail forwarding servers are in place, and there are no Resend, DMARC, Google
verification or `ldm` records yet.

## 2. Environment variables whose value holds the old name or domain

Source: `infra/*.md`, `.env.example` and the live site. **Railway itself was not read**, so compare each one with
the Variables tab. "Live" = confirmed from the live site.

| Service | Variable | Value today | Confirmed |
|---|---|---|---|
| web | `NEXT_PUBLIC_SITE_URL` | `https://getedgefront.com`. Found in Part 2: the web image never read it, the live value came from a default in the code (fixed) | Documented |
| web | `BETTER_AUTH_URL` | `https://getedgefront.com` | Live (it drives the www redirect) |
| web | `EMAIL_FROM` | `EdgeFront <no-reply@getedgefront.com>` | Documented |
| web | `ALERT_EMAIL` | not documented; check whether it is an address on the old domain | Check |
| web | `AUTH_EXTRA_TRUSTED_ORIGINS` | optional; check whether it is set | Check |
| worker | `WEB_URL` | `https://getedgefront.com` | Documented |
| worker | `LDM_API_BASE_URL` | `https://ldm.getedgefront.com` | Documented |
| worker | `EMAIL_FROM`, `ALERT_EMAIL` | as on web, if alerts are set up there | Check |
| worker | `CONTACT_EMAIL` | private, not shown here; check its domain | Check |
| api | none found | | Check |
| backup | `EMAIL_FROM`, `ALERT_EMAIL` | at least one of these or `RESEND_API_KEY` is unset (log of 2026-12-14: "alert email off") | Log |
| backup | `BACKUP_PREFIX`, `BACKUP_S3_BUCKET` | `edgefront/`, `edgefront-backups` | **Keep** |
| netflix-web, netflix-collector | unknown: their code is in another repository | look for any value with `edgefront` | Check |

New variables that Part 2 adds on web: `CANONICAL_HOST`, `LEGACY_HOSTS`, `EMAIL_REPLY_TO`.

## 3. Third-party settings the owner changes by hand

| Where | What holds the old name or domain |
|---|---|
| **Stripe** | Public business name; statement descriptor (`EDGEFRONT` in `infra/stripe-setup.md`, `GETEDGEFRONT.COM` in `infra/launch/stripe-live.md`: check which is set); support email and URL; website, privacy and terms URLs; product names "EdgeFront Premium" and "EdgeFront Pro + API" (setup script); portal headline "EdgeFront: manage your subscription" (setup script); webhook URL `/api/stripe/webhook`; the business details shown by Link (Managed Payments) |
| **Google OAuth** | App name and logo; home page, privacy and terms links; authorized domain `getedgefront.com`; JavaScript origins (apex, www); redirect URIs `/api/auth/callback/google` (apex, www) |
| **Resend** | Add and verify `soraventiq.com`. The API key is documented as limited to `getedgefront.com`, so it needs a new key or wider access |
| **Namecheap** | `soraventiq.com`: web records, `ldm`, Resend, DMARC, and mail forwarding for `support@` |
| **Railway** | Add `soraventiq.com` and `www.soraventiq.com` to `web`; keep both old names |
| **Search Console** | New property for `soraventiq.com`. The old site was never indexed, so there is no ranking to move |
| **UptimeRobot** | Four monitors: home page keyword, `/api/health`, `/api/health/freshness`, LDM `/health` |
| **AWS** | Nothing users can see. Bucket, prefix and IAM user keep their names |
| **IEM** | `infra/launch/iem-email.md` introduces the site by name. If that email was sent, tell them about the new name |

## 4. Problems the search turned up

1. **The worker's renewal call would break.** It POSTs to `WEB_URL` + `/api/internal/renewal-notices` and does not
   follow redirects. Once the old domain answers 301, the call fails and annual renewal notices stop. `WEB_URL`
   must change together with `CANONICAL_HOST`.
2. **Not everything waits for DNS.** With `CANONICAL_HOST` unset the redirects are off, but the new name, the new
   support address and the legal text go live on merge. `support@soraventiq.com` must receive mail before then.
3. **The wording "doing business as EdgeFront" is not on the live pages.** They say "EdgeFront, a sole
   proprietorship based in Florida, USA". The "doing business as" text is only in the untracked drafts in the repo root.
4. **There is no separate annual addendum page** and no "last updated" note. The annual terms are inside `/terms`,
   `/refund` and the renewal email; each page has only an effective date.
5. **Terms and Refund quote the card statement text**, `LINK.COM* EDGEFRONT`. The new text must match what Stripe
   really prints.
6. **Reply-To** is set only on the annual renewal email. The other emails have none, although the account-deleted
   email says "reply to this email".
7. **The CSP needs no change.** It allows `'self'` and the map tiles; the browser never contacts the LDM server.
8. **HSTS** already defaults to one day without subdomains, and is switched on with `HSTS_ENABLED`.

## 5. Kept on purpose

- Python packages `edgefront_core`, `edgefront_api`, `edgefront_worker`; npm package `@edgefront/web`; repo name
- Database user and database names, CI and local compose names, the backup image name
- Environment variable names, including `EDGEFRONT_INTERNAL_TOKEN` on netflix-web
- Railway service names; S3 bucket `edgefront-backups`, prefix `edgefront/`, backup file names
- Logger names (`edgefront.web`, `edgefront.worker`, …), which saved log filters use
- Stripe's internal keys (`edgefront_premium`, `edgefront_key`, the lookup keys). The setup script finds the existing
  products by them; renaming them would create duplicates
- Past records: phase plans, API samples, test fixture notes. Dated log entries in `CONTEXT.md` also keep the old name
- Approved design files in `design/`

## 6. Every hit: CHANGE

### Site pages, components, metadata, file names (69)

`apps/web/src/app/api/export/stations/[id]/[dataset]/route.ts`
- 57: `"Content-Disposition": 'attachment; filename="edgefront-${sid}-${name}-${day}.csv"',`

`apps/web/src/app/api/premium/history/[station]/[file]/route.ts`
- 34: `"Content-Disposition": 'attachment; filename="edgefront-${sid}-${date}.csv"',`

`apps/web/src/app/layout.tsx`
- 32: `default: "EdgeFront — observed weather at the stations weather markets settle on",`
- 33: `template: "%s | EdgeFront",`
- 37: `openGraph: { siteName: "EdgeFront", type: "website", locale: "en_US" },`

`apps/web/src/app/manifest.ts`
- 6: `name: "EdgeFront",`
- 7: `short_name: "EdgeFront",`

`apps/web/src/app/opengraph-image.alt.txt`
- 1: `EdgeFront: observed weather at the U.S. settlement stations`

`apps/web/src/app/page.tsx`
- 14: `title: "EdgeFront — observed weather at the stations weather markets settle on",`
- 101: `<UpstreamDown what="The EdgeFront API" />`

`apps/web/src/app/pricing/page.tsx`
- 14: `description: 'EdgeFront Free and Premium. Free needs no account; Premium adds ${COVERAGE.sentence.replace("5-minute data", "5-minute ASOS data")} and a live station map, …`
- 44: `"Does EdgeFront give trading advice?",`
- 45: `"No. EdgeFront shows weather data as received. It does not forecast, rank models, show market prices or tell you what to trade.",`
- 49: `"The venue's own rules decide outcomes, and venues name different sources (for example an NWS climate report or another provider). Always read the market's rules. EdgeFro…`

`apps/web/src/app/privacy/page.tsx`
- 8: `description: "How EdgeFront collects, uses and shares personal information.",`

`apps/web/src/app/refund/page.tsx`
- 8: `description: "EdgeFront Premium: free trial, cancelling online at any time, and refunds.",`

`apps/web/src/app/services/netflix-top10/page.tsx`
- 33: `EdgeFront is not affiliated with, endorsed or sponsored by Netflix. &quot;Netflix&quot; is used only to describe the data. Titles and ranks only, no Netflix artwork. Data…`

`apps/web/src/app/signin/page.tsx`
- 15: `description: "Sign in or create an EdgeFront account.",`

`apps/web/src/app/sources/page.tsx`
- 11: `"Where EdgeFront's data comes from, with each source's licence and credit, and how observed time, the climate day and “high so far” are defined.",`
- 22: `"When the data reached EdgeFront. Upstream products can arrive minutes after they are observed or issued.",`
- 42: `"Third-party model output, labelled MODEL DATA. Each model shows its latest run: values only at the model's own valid times (never interpolated), at the nearest land grid…`
- 60: `EdgeFront shows data as received, each value with its source and time stamp. It does not`

`apps/web/src/app/station/[id]/forecasts/page.tsx`
- 31: `if (!st.ok) return <UpstreamDown what="The EdgeFront API" />;`

`apps/web/src/app/station/[id]/history/page.tsx`
- 28: `if (!st.ok) return <UpstreamDown what="The EdgeFront API" />;`

`apps/web/src/app/station/[id]/nearby/page.tsx`
- 29: `if (!st.ok) return <UpstreamDown what="The EdgeFront API" />;`

`apps/web/src/app/station/[id]/observations/page.tsx`
- 31: `if (!st.ok) return <UpstreamDown what="The EdgeFront API" />;`
- 41: `{obs.notFound ? <NoData what="METAR reports" /> : <UpstreamDown what="The EdgeFront API" />}`

`apps/web/src/app/station/[id]/opengraph-image.tsx`
- 7: `export const alt = "EdgeFront station page";`
- 30: `<span style={{ fontSize: 40, fontWeight: 700, color: "#0A6E69" }}>EdgeFront</span>`

`apps/web/src/app/station/[id]/page.tsx`
- 128: `<UpstreamDown what="The EdgeFront API" />`
- 163: `<UpstreamDown what="The EdgeFront API" />`

`apps/web/src/app/station/[id]/rain/page.tsx`
- 28: `if (!st.ok) return <UpstreamDown what="The EdgeFront API" />;`

`apps/web/src/app/station/[id]/satellite/page.tsx`
- 33: `if (!st.ok) return <UpstreamDown what="The EdgeFront API" />;`

`apps/web/src/app/status/page.tsx`
- 17: `"Live status of every EdgeFront data feed: when each was last checked and its latest data.",`
- 31: `Each feed as EdgeFront sees it: when it was last checked successfully and the time of`

`apps/web/src/app/terms/page.tsx`
- 9: `"EdgeFront Terms of Service: the Service, Premium subscription, free trial and automatic renewal.",`

`apps/web/src/app/twitter-image.alt.txt`
- 1: `EdgeFront: observed weather at the U.S. settlement stations`

`apps/web/src/components/Chrome.tsx`
- 17: `aria-label="EdgeFront home"`
- 32: `<span className="font-display text-xl font-bold tracking-[-0.02em]">EdgeFront</span>`
- 104: `<span className="font-display text-lg font-bold text-white">EdgeFront</span>`
- 106: `<span className="font-mono text-xs">getedgefront.com</span>`
- 129: `EdgeFront is not affiliated with Kalshi, Polymarket or Robinhood. Venue names identify`

`apps/web/src/components/CsvDownload.tsx`
- 34: `const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? 'edgefront-${stationId}-${dataset}.csv';`

`apps/web/src/components/HomeSide.tsx`
- 26: `<UpstreamDown what="The EdgeFront API" />`

`apps/web/src/components/StatusStrip.tsx`
- 97: `Status unavailable: the EdgeFront API is not responding.`

`apps/web/src/components/auth/SignInForm.tsx`
- 32: `return "There is already an EdgeFront account with this email. Sign in with your email and password, confirm your email, then connect Google from your account page.";`

`apps/web/src/components/states.tsx`
- 49: `"EdgeFront checks the source on a schedule; this fills in when the first report arrives."}`
- 119: `EdgeFront covers the U.S. stations that weather markets settle on.{" "}`

`apps/web/src/components/station/DailySummaries.tsx`
- 68: `<UpstreamDown what="The EdgeFront API" />`

`apps/web/src/components/station/ForecastCard.tsx`
- 119: `EdgeFront does not make forecasts.{" "}`

`apps/web/src/components/station/ForecastSections.tsx`
- 188: `NBM model probability, computed by EdgeFront from NBM&apos;s percentiles`
- 259: `<p className="text-[12px] text-muted">Model guidance: the highest value each model still has for today. Not a forecast by EdgeFront.</p>`

`apps/web/src/components/station/HfReadings.tsx`
- 80: `title="Observed at the station · stored by EdgeFront"`

`apps/web/src/components/station/MetarReports.tsx`
- 111: `<UpstreamDown what="The EdgeFront API" />`
- 198: `Reports exactly as transmitted. Decoded view is EdgeFront&apos;s reading of the same text;`

`apps/web/src/components/station/ModelGuidance.tsx`
- 255: `compare. Not EdgeFront forecasts.`
- 343: `<UpstreamDown what="The EdgeFront API" />`
- 378: `Model output is shown for reference. EdgeFront does not rank, blend or endorse models,`

`apps/web/src/lib/auth/server.ts`
- 59: `"https://getedgefront.com",`
- 60: `"https://www.getedgefront.com",`
- 237: `appName: "EdgeFront",`

`apps/web/src/lib/pro/csv.ts`
- 89: `const head = '# EdgeFront export: ${meta.stationId}, ${dataset.label(meta.params)}. Generated ${meta.generatedAt.toISOString()}. Sources: ${sources}.';`

`apps/web/src/lib/site.ts`
- 1: `export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://getedgefront.com").replace(`
- 7: `export const SUPPORT_EMAIL = "support@getedgefront.com";`
- 23: `: { images: [{ url: "/opengraph-image.png", width: 1200, height: 630, alt: "EdgeFront" }] };`
- 26: `const full = p.path === "/" ? p.title : '${p.title} | EdgeFront';`
- 36: `siteName: "EdgeFront",`

`packages/core/src/edgefront_core/sources.py`
- 66: `"forecast_archive", "Forecast history (for model accuracy)", "EdgeFront", 1_800,`
- 68: `SourceInfo("worker", "Ingest worker", "EdgeFront", settings.heartbeat_seconds),`

### Emails to users (25)

`apps/web/src/lib/auth/templates.ts`
- 48: `'<p style="margin:0 0 20px;font-weight:700;font-size:18px">EdgeFront</p><h1 style="margin:0 0 16px;font-size:20px">${esc(title)}</h1>' +`
- 51: `'<p style="margin:24px 0 0;font-size:13px;line-height:1.5;color:#4A5552">You received this because of an action on your EdgeFront account. Questions: <a href="mailto:${SU…`
- 52: `'<p style="margin:8px 0 0;font-size:13px;color:#4A5552">EdgeFront · getedgefront.com</p>' +`
- 59: `"EdgeFront",`
- 67: `"EdgeFront · getedgefront.com",`
- 92: `"Confirm your EdgeFront email",`
- 95: `"Confirm this address to finish setting up your EdgeFront account. The link works for 24 hours.",`
- 105: `"Reset your EdgeFront password",`
- 108: `"Someone asked to reset the password for this EdgeFront account. The link works for 1 hour and can be used once.",`
- 118: `"Your EdgeFront password was changed",`
- 121: `"The password for your EdgeFront account was just changed, and you were signed out on your other devices.",`
- 128: `make("account_deleted", to, "Your EdgeFront account was deleted", "Your account was deleted", [`
- 129: `"Your EdgeFront account and its sign-in details have been deleted. You can keep using the free pages without an account.",`
- 137: `"You already have an EdgeFront account",`
- 140: `"Someone tried to create an EdgeFront account with this email, but you already have one. Nothing was changed.",`
- 153: `"Your EdgeFront Premium trial ends soon",`
- 156: `'Your EdgeFront Premium trial ends on ${when}. Your card will then be charged ${amount} for the first month, unless you cancel before.',`
- 168: `"Your EdgeFront Premium subscription is cancelled",`
- 192: `const subject = 'Your EdgeFront Premium annual plan renews on ${n.renewsOn}';`
- 204: `'Your ${b('EdgeFront Premium annual plan renews automatically on ${n.renewsOn}')}. On that date we'll charge ${b('${n.price} plus applicable tax')}${esc(withTax)} to ${es…`
- 212: `'<p ${small}>EdgeFront · ${link('${SITE_URL}/terms', "Terms")} · ${link('${SITE_URL}/refund', "Refund & Cancellation Policy")}</p>' +`
- 218: `'Your EdgeFront Premium annual plan renews automatically on ${n.renewsOn}. On that date we'll charge ${n.price} plus applicable tax${withTax} to ${card}, unless you cance…`
- 224: `'EdgeFront · Terms: ${SITE_URL}/terms · Refund & Cancellation Policy: ${SITE_URL}/refund',`
- 233: `make("alert", to, '[EdgeFront alert] ${subject}', subject, [`
- 235: `"Sent by the EdgeFront web service.",`

### Legal pages (28)

`apps/web/content/legal/privacy.md`
- 5: `This policy explains how **EdgeFront**, a sole proprietorship based in Florida, USA ("EdgeFront", "we", "us"), collects, uses and shares personal information when you use…`
- 34: `- The cookies are 'better-auth.session_token' (keeps you signed in; expires 30 days after you last use the site; named '__Secure-better-auth.session_token' on HTTPS) and …`
- 57: `EdgeFront's use and transfer of information received from Google APIs will adhere to the [Google API Services User Data Policy](https://developers.google.com/terms/api-se…`
- 71: `**Other services.** The Netflix Top 10 data is collected by a separate EdgeFront service on our own servers. Your browser never connects to it, and we don't share any of …`
- 77: `- to protect the rights, safety and security of EdgeFront, our users or others;`
- 101: `To make a request, email support@getedgefront.com from the address on your account. We will respond within 30 days and may need to verify your identity. We will not discr…`
- 125: `EdgeFront · Email: support@getedgefront.com`

`apps/web/content/legal/refund.md`
- 5: `This policy is part of our [Terms of Service](/terms). It applies to the EdgeFront Premium subscription.`
- 25: `- You'll receive a confirmation email from EdgeFront with the date your Premium ends.`
- 41: `- Your statement may show **LINK.COM\* EDGEFRONT**.`
- 47: `Email support@getedgefront.com with:`
- 61: `EdgeFront · Email: support@getedgefront.com`

`apps/web/content/legal/terms.md`
- 5: `These Terms of Service ("Terms") are an agreement between you and **EdgeFront**, a sole proprietorship based in Florida, USA ("EdgeFront", "we", "us"). They govern your u…`
- 9: `## 1. Who can use EdgeFront`
- 14: `## 2. What EdgeFront is, and what it is not`
- 15: `EdgeFront shows weather observations, daily climate reports, forecasts and model guidance. The data comes from public sources such as the U.S. National Weather Service (N…`
- 17: `- **Not affiliated.** EdgeFront is independent. We are not affiliated with, endorsed by or sponsored by Kalshi, Polymarket, Robinhood, Netflix, NOAA, the NWS, the FAA or …`
- 18: `- **Not advice.** EdgeFront provides **data only**. Nothing on the Service is investment, financial, trading, legal or tax advice. Nothing on the Service recommends buyin…`
- 22: `Premium also includes access to additional data services, listed under "Other services". The first is a daily record of the Netflix US Top 10 as shown on Netflix's US hom…`
- 32: `- Tell us at support@getedgefront.com if you think your account has been used without permission.`
- 51: `Cancellation takes effect at the end of your current paid period. You keep Premium until then and are not charged again. For details, see our [Refund & Cancellation Polic…`
- 61: `- Your card statement may show **LINK.COM\* EDGEFRONT**.`
- 84: `- The Service is protected by copyright and other laws. This covers its design, software, text, charts, compilation and arrangement of data, and the EdgeFront name. We gi…`
- 86: `- You may share **occasional screenshots or short excerpts** of the Service for non-commercial purposes, if you credit EdgeFront. This doesn't permit anything Section 7 p…`
- 102: `- **(a)** EDGEFRONT WILL NOT BE LIABLE FOR ANY INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, EXEMPLARY OR PUNITIVE DAMAGES. EDGEFRONT WILL ALSO NOT BE LIABLE FOR ANY LOSS…`
- 108: `You will defend and indemnify EdgeFront against claims, losses and costs (including reasonable attorneys' fees) arising from your misuse of the Service or your breach of …`
- 113: `- Please contact us first at support@getedgefront.com so we can try to resolve the problem informally.`
- 130: `EdgeFront · Email: support@getedgefront.com`

### Stripe setup and SDK name (7)

`apps/web/scripts/stripe-setup.mjs`
- 57: `const site = (arg("site") ?? "https://getedgefront.com").replace(/\/+$/, "");`
- 59: `const stripe = new Stripe(key, { apiVersion: API_VERSION, appInfo: { name: "EdgeFront setup" } });`
- 98: `name: "EdgeFront Premium",`
- 105: `name: "EdgeFront Pro + API",`
- 197: `headline: "EdgeFront: manage your subscription",`
- 233: `description: "EdgeFront web (billing mirror)",`

`apps/web/src/lib/billing/stripe.ts`
- 80: `appInfo: { name: "EdgeFront", url: "https://getedgefront.com" },`

### API texts (8)

`services/api/src/edgefront_api/forecast_api.py`
- 45: `NBM_LABEL = "NBM model probability, computed by EdgeFront from NBM percentiles"`
- 308: `"far. Not a forecast by EdgeFront. Typical time from the NWS climate reports of this "`

`services/api/src/edgefront_api/main.py`
- 262: `title="EdgeFront API",`

`services/api/src/edgefront_api/premium.py`
- 453: `raise HTTPException(422, "date is before EdgeFront started collecting")`

`services/api/src/edgefront_api/schemas.py`
- 25: `None, description="Last successful EdgeFront fetch from this source"`
- 296: `fetched: HfStageOut = Field(description="Observation -> EdgeFront download")`
- 553: `delay_p50_s: float | None = Field(description="Observation -> stored in EdgeFront")`
- 724: `available_at: datetime = Field(description="When EdgeFront first received the run")`

### Alert emails to the owner (8)

`packages/core/src/edgefront_core/alert_email.py`
- 48: `if self._send(f"[EdgeFront alert] {subject}", body, key):`
- 59: `return was_sent and self._send(f"[EdgeFront resolved] {subject}", body or subject, key)`
- 70: `"text": f"{body}\n\nSent by the EdgeFront worker.",`

`services/backup/backup.py`
- 100: `"from": sender, "to": [to], "subject": "[EdgeFront alert] Nightly database backup failed",`
- 104: `f"EdgeFront backup job.",`
- 109: `"User-Agent": "EdgeFront-backup"},`

`services/worker/src/edgefront_worker/hfmetar.py`
- 485: `f"The LDM API /health is OK, but EdgeFront has stored no new 5-minute reading "`

`services/worker/src/edgefront_worker/watchdog.py`
- 54: `f"Last error: {err}\nPublic status: https://getedgefront.com/status",`

### User-Agent sent to data providers (5)

`apps/web/src/lib/radar.ts`
- 13: `export const RADAR_UA = "EdgeFront/1.0 (+https://getedgefront.com)";`

`packages/core/src/edgefront_core/settings.py`
- 81: `return f"EdgeFront/1.0 (getedgefront.com; {self.contact_email})"`

`services/worker/src/edgefront_worker/renewal.py`
- 44: `"User-Agent": "EdgeFront-worker",`

`tools/build_nearby.py`
- 52: `UA = f"EdgeFront/1.0 (getedgefront.com; {ENV.get('CONTACT_EMAIL', '')})"`

`tools/build_sea_breeze.py`
- 37: `UA = "EdgeFront/1.0 (+https://getedgefront.com)"`

### LDM server (1)

`infra/ldm/Caddyfile`
- 18: `ldm.getedgefront.com {`

### Tests that assert the texts above (77; file: lines)

- `apps/web/e2e/auth.spec.ts`: 167
- `apps/web/e2e/billing.spec.ts`: 129, 130, 151
- `apps/web/e2e/csv.spec.ts`: 32, 35, 41, 60
- `apps/web/e2e/fake-stripe.mjs`: 4, 209, 272
- `apps/web/e2e/layout.spec.ts`: 167, 190
- `apps/web/e2e/premium.spec.ts`: 1334, 1335, 1411, 1414, 1881, 1886
- `apps/web/src/lib/auth/auth.test.ts`: 128, 131, 150, 151, 152, 154, 155, 156, 157
- `apps/web/src/lib/billing/billing.test.ts`: 118, 129, 130, 145
- `apps/web/src/lib/billing/renewal.test.ts`: 135, 139, 140, 143, 144, 145, 146, 149, 150, 151, 152
- `apps/web/src/lib/csp-report.test.ts`: 9, 21
- `apps/web/src/lib/legal/legal.test.ts`: 46, 53, 55
- `apps/web/src/lib/pro/pro.test.ts`: 87
- `apps/web/src/proxy.test.ts`: 8, 10, 11, 14, 15, 19, 31
- `packages/core/tests/test_alert_email.py`: 35, 53, 54, 55, 56
- `packages/core/tests/test_dsm_ingest.py`: 194
- `packages/core/tests/test_logs_settings.py`: 27
- `services/api/tests/test_forecast_api.py`: 239
- `services/backup/tests/test_backup.py`: 107, 112, 156
- `services/worker/tests/test_hfmetar.py`: 166, 169
- `services/worker/tests/test_jobs.py`: 60
- `services/worker/tests/test_renewal.py`: 47, 50, 67, 75, 77, 81, 84

## 7. Every hit: DOCS (text updated)

### Guides and context (174; file: lines)

- `.env.example`: 18, 48, 52, 69, 73
- `CONTEXT.md`: 1, 7, 8, 16, 22, 57, 113, 140, 169, 171, 190, 203, 391, 401, 405, 434, 459, 495, 502, 513, 530, 588, 599, 631, 640, 675, 694, 706, 709, 716
- `CONTEXT_v3.md`: 1
- `README.md`: 1
- `docs/api-pro-v1.md`: 11
- `docs/privacy-data-inventory.md`: 3, 106, 107, 112, 113, 114, 115, 118
- `docs/sources.md`: 3, 71, 76, 110
- `infra/auth-setup.md`: 19, 22, 23, 33, 34, 45, 47, 48, 50, 56, 57, 58, 61, 62, 89, 90, 102, 127, 128, 129, 130
- `infra/backup-restore.md`: 74
- `infra/github.md`: 8, 25
- `infra/launch/48h-check.md`: 9, 19
- `infra/launch/README.md`: 19
- `infra/launch/RUNBOOK.md`: 18, 19, 37, 40, 55
- `infra/launch/accounts-2fa.md`: 3, 20, 26
- `infra/launch/dmarc.md`: 3, 10, 23, 28
- `infra/launch/google-publish.md`: 11, 14, 19, 21, 28, 33, 35, 36, 37, 38, 39, 53, 64, 73
- `infra/launch/iem-email.md`: 5, 6, 12, 20, 22, 29, 35, 43
- `infra/launch/monitoring.md`: 6, 30, 31, 32, 33, 39, 44, 65, 80
- `infra/launch/secrets.md`: 52
- `infra/launch/stripe-live.md`: 36, 37, 38, 39, 40, 41, 53, 58, 62, 69, 92, 105, 106
- `infra/ldm/README.md`: 5, 32, 38, 114, 147, 148, 149, 150, 163
- `infra/railway.md`: 29, 43, 146, 149, 157, 182, 195, 203, 204, 210, 211, 217, 223, 228, 248, 250, 256, 270
- `infra/stripe-setup.md`: 21, 22, 23, 31, 42, 46, 49, 55, 109, 110, 114, 118, 149

### Code comments (33; file: lines)

- `apps/web/scripts/stripe-setup.mjs`: 1, 6, 7, 175
- `apps/web/src/app/api/pro/v1/[...path]/route.ts`: 9
- `apps/web/src/app/layout.tsx`: 8
- `apps/web/src/app/manifest.ts`: 3
- `apps/web/src/app/station/[id]/opengraph-image.tsx`: 5
- `apps/web/src/app/station/[id]/tab.tsx`: 21
- `apps/web/src/lib/auth/server.ts`: 23
- `apps/web/src/lib/billing/stripe-mapping.ts`: 109
- `apps/web/src/proxy.ts`: 24
- `data/stations.yaml`: 1
- `packages/core/src/edgefront_core/__init__.py`: 1
- `packages/core/src/edgefront_core/fixtures.py`: 36
- `packages/core/src/edgefront_core/hf_store.py`: 289
- `packages/core/src/edgefront_core/model_store.py`: 24
- `packages/core/src/edgefront_core/models.py`: 75, 343, 360
- `packages/core/src/edgefront_core/nbm_ranges.py`: 1, 12
- `packages/core/src/edgefront_core/parsers/metar.py`: 4
- `packages/core/src/edgefront_core/settings.py`: 50
- `services/worker/src/edgefront_worker/grib/hrrr.py`: 9
- `services/worker/src/edgefront_worker/grib/sources.py`: 9
- `tools/build_nearby.py`: 151
- `tools/capture_grib_fixtures.py`: 6, 153
- `tools/capture_model_text.py`: 71
- `tools/capture_pfm.py`: 50
- `tools/spot_check_models.py`: 14
- `tools/subset_fonts.py`: 9

## 8. Every hit: KEEP

### Internal names (880; file: lines)

- `.env.example`: 6, 38
- `.github/workflows/ci.yml`: 19, 20, 21, 24, 28, 44, 45, 46, 75, 76, 77, 78, 79, 91, 92, 93, 96, 99, 140, 154, 159, 162, 165, 166, 176, 197, 199, 233, 234
- `.github/workflows/restore-drill.yml`: 18, 20, 22, 72, 87, 93, 94
- `CONTEXT.md`: 68, 84, 98, 99, 133, 199, 202, 204, 269, 283, 351, 487, 592, 669, 687, 696, 698, 718
- `README.md`: 28, 29, 45, 46, 47, 48, 49, 51
- `apps/web/Dockerfile`: 10, 16
- `apps/web/e2e/premium.spec.ts`: 18
- `apps/web/package.json`: 2
- `apps/web/scripts/stripe-setup.mjs`: 20, 21, 23, 25, 26, 74, 91, 203, 206
- `apps/web/src/lib/auth/redirect.ts`: 5
- `apps/web/src/lib/climate.ts`: 2
- `apps/web/src/lib/deploy.ts`: 41
- `apps/web/src/lib/premium/types.ts`: 3
- `apps/web/src/lib/startup-check.ts`: 12
- `apps/web/src/lib/temp.ts`: 4
- `apps/web/src/lib/types.ts`: 3
- `apps/web/src/lib/units.ts`: 5
- `conftest.py`: 21, 22
- `docs/formats/cli.md`: 3
- `docs/formats/dsm.md`: 3
- `docs/formats/grib.md`: 3
- `docs/formats/model_text.md`: 3
- `docs/formats/pfm.md`: 3
- `docs/phase17-plan.md`: 12, 56
- `infra/auth-setup.md`: 75, 83, 138, 139, 143, 144
- `infra/backup-restore.md`: 18, 19, 26, 27, 30, 31, 32, 35, 43
- `infra/docker-compose.yml`: 3, 6, 21, 22, 23, 27, 29, 35, 38, 66
- `infra/github.md`: 68, 71, 74
- `infra/launch/stripe-live.md`: 50
- `infra/ldm/README.md`: 101
- `infra/postgres-init/01-test-db.sql`: 2
- `infra/railway.md`: 73, 74, 88, 91, 92, 199
- `infra/restore.md`: 4, 20, 69
- `infra/stripe-setup.md`: 116, 117, 119
- `package.json`: 2, 9, 10, 11
- `packages/core/pyproject.toml`: 2, 4, 21
- `packages/core/src/edgefront_core/alert_email.py`: 19, 21
- `packages/core/src/edgefront_core/cli_ingest.py`: 14, 15, 16, 17, 18, 19, 20, 22
- `packages/core/src/edgefront_core/climate.py`: 23
- `packages/core/src/edgefront_core/climate_charts.py`: 24
- `packages/core/src/edgefront_core/climate_ingest.py`: 29, 30, 31, 33
- `packages/core/src/edgefront_core/climate_stats.py`: 16
- `packages/core/src/edgefront_core/db.py`: 12
- `packages/core/src/edgefront_core/deploy_db.py`: 1, 13, 14, 15, 17
- `packages/core/src/edgefront_core/dsm_ingest.py`: 26, 27, 28, 29, 30, 31, 32, 33, 35
- `packages/core/src/edgefront_core/e2e_seed.py`: 5, 46, 47, 48, 49, 50, 51, 52, 67, 68, 69, 445, 446, 447
- `packages/core/src/edgefront_core/enrich_stations.py`: 3, 24, 25, 26, 27, 38
- `packages/core/src/edgefront_core/fixtures.py`: 3, 16, 17
- `packages/core/src/edgefront_core/forecast_archive.py`: 30, 31, 32, 33, 34, 35, 37
- `packages/core/src/edgefront_core/forecast_ingest.py`: 24, 25, 26, 27, 28, 30
- `packages/core/src/edgefront_core/hf_store.py`: 29, 30, 31, 33
- `packages/core/src/edgefront_core/http.py`: 15
- `packages/core/src/edgefront_core/metar_ingest.py`: 24, 30, 31, 32, 33, 34, 35, 36, 37, 39
- `packages/core/src/edgefront_core/migrate.py`: 3, 4, 15, 40
- `packages/core/src/edgefront_core/migrations/env.py`: 1, 8, 9, 10, 40
- `packages/core/src/edgefront_core/model_store.py`: 15, 16, 17
- `packages/core/src/edgefront_core/model_text_ingest.py`: 22, 23, 24, 25, 33, 34, 35, 36, 37, 38, 39, 41
- `packages/core/src/edgefront_core/native_unit_check.py`: 21, 22, 24
- `packages/core/src/edgefront_core/nbm_backfill.py`: 23, 24, 25, 26, 27, 28, 29, 31
- `packages/core/src/edgefront_core/nbp_ingest.py`: 21, 22, 23, 24, 25, 26, 27, 29
- `packages/core/src/edgefront_core/nearby.py`: 27, 28, 29, 30, 182, 235
- `packages/core/src/edgefront_core/nearby_detail.py`: 18, 19
- `packages/core/src/edgefront_core/nws_products.py`: 16
- `packages/core/src/edgefront_core/parsers/pfm.py`: 32
- `packages/core/src/edgefront_core/registry.py`: 14
- `packages/core/src/edgefront_core/release_schedule.py`: 23, 24, 25
- `packages/core/src/edgefront_core/retention.py`: 29, 30, 31, 32, 50, 51, 53
- `packages/core/src/edgefront_core/seed.py`: 3, 24, 25, 26, 33
- `packages/core/src/edgefront_core/settings.py`: 18
- `packages/core/src/edgefront_core/source_health.py`: 9
- `packages/core/src/edgefront_core/sources.py`: 7, 8
- `packages/core/src/edgefront_core/usual_high.py`: 32, 33, 34, 35, 36, 37, 39
- `packages/core/src/edgefront_core/venue_check.py`: 25, 26, 27, 28, 30
- `packages/core/tests/test_alert_email.py`: 8
- `packages/core/tests/test_cli_forecast_ingest.py`: 17, 18, 19, 20, 21
- `packages/core/tests/test_climate.py`: 9
- `packages/core/tests/test_climate_acis.py`: 17, 24, 25, 26, 27, 28, 240, 241
- `packages/core/tests/test_climate_charts.py`: 7
- `packages/core/tests/test_deploy_db.py`: 10, 11, 20
- `packages/core/tests/test_dsm_ingest.py`: 18, 19, 20, 21, 188, 189
- `packages/core/tests/test_e2e_seed.py`: 11, 12, 13, 14, 15, 16, 17, 18, 93
- `packages/core/tests/test_enrich_stations.py`: 12, 13, 14, 15, 16
- `packages/core/tests/test_forecast_archive.py`: 13, 14, 15, 16, 17
- `packages/core/tests/test_forecast_stats.py`: 7
- `packages/core/tests/test_forecast_ui_stats.py`: 9, 10, 11, 12, 89
- `packages/core/tests/test_hf_store.py`: 11, 12, 13, 24, 25, 26, 225
- `packages/core/tests/test_http.py`: 6, 41, 42
- `packages/core/tests/test_logs_settings.py`: 8, 9
- `packages/core/tests/test_metar_ingest.py`: 18, 19, 28, 29, 30, 147
- `packages/core/tests/test_model_text_ingest.py`: 15, 16, 17, 23, 24, 25
- `packages/core/tests/test_native_unit_check.py`: 11, 12, 13, 19, 20, 21
- `packages/core/tests/test_nbm_backfill.py`: 14, 15, 16, 17, 18
- `packages/core/tests/test_nbp.py`: 14, 15, 16, 17, 18, 19, 20
- `packages/core/tests/test_nearby.py`: 9
- `packages/core/tests/test_nearby_detail.py`: 10
- `packages/core/tests/test_nearby_ingest.py`: 14, 15, 16, 17, 18, 19, 112, 154, 155
- `packages/core/tests/test_parser_cli.py`: 13
- `packages/core/tests/test_parser_dsm.py`: 13
- `packages/core/tests/test_parser_forecast.py`: 8
- `packages/core/tests/test_parser_metar.py`: 12
- `packages/core/tests/test_parser_model_text.py`: 12, 20, 27
- `packages/core/tests/test_parsers_stations.py`: 6
- `packages/core/tests/test_postgres.py`: 15, 16, 17, 195
- `packages/core/tests/test_precip.py`: 8, 88, 90
- `packages/core/tests/test_registry_seed.py`: 10, 11, 12, 13
- `packages/core/tests/test_release_schedule.py`: 11, 12, 13, 14, 15
- `packages/core/tests/test_retention.py`: 14, 15, 16, 17, 18, 19, 20, 21, 22, 68, 98, 131, 188, 212
- `packages/core/tests/test_schema.py`: 10, 17, 18
- `packages/core/tests/test_source_health.py`: 8, 9, 10
- `packages/core/tests/test_units.py`: 11
- `packages/core/tests/test_usual_high.py`: 11, 12, 13, 14, 15
- `packages/core/tests/test_venue_check.py`: 14, 15, 16
- `pyproject.toml`: 2, 4, 15, 16, 17, 21, 22, 23
- `services/api/Dockerfile`: 21, 26, 36, 37
- `services/api/pyproject.toml`: 2, 4, 7, 17
- `services/api/src/edgefront_api/climate_api.py`: 11, 12, 13, 14, 15, 16, 17
- `services/api/src/edgefront_api/daily.py`: 12, 13, 14, 15, 22
- `services/api/src/edgefront_api/forecast_api.py`: 15, 16, 17, 18, 28, 29, 30, 40, 41, 42
- `services/api/src/edgefront_api/health.py`: 10, 11, 12
- `services/api/src/edgefront_api/history_api.py`: 21, 22, 23, 24, 25, 31, 32, 33, 34, 43, 44, 45
- `services/api/src/edgefront_api/internal.py`: 22
- `services/api/src/edgefront_api/main.py`: 1, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 164, 165
- `services/api/src/edgefront_api/model_guidance.py`: 16, 17, 26, 27, 28, 29
- `services/api/src/edgefront_api/nearby_api.py`: 23, 24, 25, 26, 27, 28, 29, 38, 39, 40
- `services/api/src/edgefront_api/nearby_detail_api.py`: 21, 22, 23, 24, 25, 38, 39, 40, 43
- `services/api/src/edgefront_api/precip_api.py`: 11, 12, 13, 14, 15, 22
- `services/api/src/edgefront_api/premium.py`: 2, 24, 34, 35, 36, 37, 43, 44, 45, 46, 444, 466
- `services/api/src/edgefront_api/serve.py`: 1, 29
- `services/api/src/edgefront_api/services.py`: 17, 18, 19, 28, 29, 36, 37, 38, 47, 48, 49, 50, 567
- `services/api/src/edgefront_api/sky_api.py`: 20, 21, 22, 23, 24, 25, 26, 27
- `services/api/src/edgefront_api/watchlist_api.py`: 21, 22, 23
- `services/api/tests/test_climate_api.py`: 12, 13, 14, 15, 16, 17
- `services/api/tests/test_daily_forecast.py`: 17, 18, 19, 20, 21, 22, 23, 24, 25, 26
- `services/api/tests/test_e2e_seed_times.py`: 19, 20, 21, 22, 23, 24, 25, 26, 27
- `services/api/tests/test_endpoints.py`: 15, 16, 17, 18, 19, 20, 21, 22, 23
- `services/api/tests/test_forecast_api.py`: 13, 14, 15, 16, 17, 18, 19, 20, 58
- `services/api/tests/test_health.py`: 6, 7, 36
- `services/api/tests/test_history_api.py`: 14, 15, 16, 17, 24, 25, 26
- `services/api/tests/test_internal.py`: 8, 9
- `services/api/tests/test_models.py`: 17, 18, 19, 20, 21, 22, 23, 24, 25, 242, 264, 322
- `services/api/tests/test_nearby_api.py`: 13, 14, 15, 16, 17, 18, 19
- `services/api/tests/test_precip_api.py`: 13, 14, 15, 16, 17, 18
- `services/api/tests/test_premium.py`: 13, 14, 15, 16, 17, 18, 19, 20
- `services/backup/backup.py`: 5, 21, 47, 122, 128, 129
- `services/backup/restore_drill.sh`: 17
- `services/backup/tests/test_backup.py`: 15, 72, 73, 75, 78, 131, 135, 147, 157
- `services/worker/Dockerfile`: 23, 28, 33
- `services/worker/pyproject.toml`: 2, 4, 7, 24
- `services/worker/src/edgefront_worker/grib/hrrr.py`: 28, 29, 30, 38, 39, 40, 41, 43
- `services/worker/src/edgefront_worker/grib/ingest.py`: 24, 25, 26, 35, 36, 37, 38, 46, 57, 59
- `services/worker/src/edgefront_worker/grib/sources.py`: 26
- `services/worker/src/edgefront_worker/heartbeat.py`: 13, 14, 15, 17
- `services/worker/src/edgefront_worker/hfmetar.py`: 5, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 49
- `services/worker/src/edgefront_worker/jobs.py`: 10, 11, 12, 13, 14, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 39, 97, 98
- `services/worker/src/edgefront_worker/lock.py`: 18
- `services/worker/src/edgefront_worker/main.py`: 1, 12, 13, 14, 15, 16, 17, 34, 35, 37
- `services/worker/src/edgefront_worker/renewal.py`: 20, 22
- `services/worker/src/edgefront_worker/watchdog.py`: 4, 16, 17, 18, 19, 20, 21, 23
- `services/worker/tests/test_grib.py`: 16, 17, 18, 19, 27, 28
- `services/worker/tests/test_heartbeat.py`: 9, 10, 11, 32
- `services/worker/tests/test_hfmetar.py`: 18, 19, 20, 21, 22, 23, 24, 325, 369, 370
- `services/worker/tests/test_hrrr.py`: 13, 14, 15, 16, 17, 18
- `services/worker/tests/test_jobs.py`: 6, 7, 8, 9, 33, 71, 78, 95
- `services/worker/tests/test_renewal.py`: 10, 11
- `services/worker/tests/test_watchdog.py`: 9, 10, 11, 12, 62
- `tools/capture_grib_fixtures.py`: 25, 26, 27, 28
- `tools/capture_model_text.py`: 17, 18, 19
- `tools/capture_pfm.py`: 18, 19, 20, 21
- `tools/coverage_dsm_cli.py`: 26, 27
- `tools/run_grib_once.py`: 15, 16, 17, 18
- `tools/spot_check_models.py`: 27, 28, 29, 30, 31, 32, 33
- `uv.lock`: 12, 13, 14, 15, 288, 294, 295, 296, 309, 310, 311, 321, 325, 332, 338, 363, 371, 385

### Records of what was done at the time (24; file: lines)

- `docs/CONTEXT_v3.md`: 1
- `docs/api-samples/phase3/status.json`: 62
- `docs/formats/grib.md`: 19, 24
- `docs/formats/hfmetar.md`: 31, 61, 98, 108
- `docs/formats/model_text.md`: 26, 63
- `docs/formats/pfm.md`: 14, 74
- `docs/phase13-plan.md`: 10
- `docs/phase14-plan.md`: 39
- `docs/phase15-plan.md`: 55
- `docs/phase17-plan.md`: 45, 55
- `packages/core/tests/fixtures/hfmetar/README.md`: 4
- `packages/core/tests/fixtures/hfmetar/make_fixture.py`: 1, 73
- `packages/core/tests/fixtures/iem_dsm/README.md`: 3
- `packages/core/tests/fixtures/nomads_text/README.md`: 3
- `packages/core/tests/fixtures/nws_pfm/README.md`: 3
- `services/worker/tests/fixtures/grib/README.md`: 3

### Approved designs (68; file: lines)

- `design/Home.dc.html`: 5, 34, 166, 168, 178
- `design/Station.dc.html`: 5, 38, 109, 305, 318, 368, 375, 377, 389, 500
- `design/services/NetflixTop10.dc.html`: 5, 50, 260
- `design/v2/Account.dc.html`: 5, 42, 116
- `design/v2/Map.dc.html`: 5, 42, 106
- `design/v2/Pricing.dc.html`: 5, 42, 105, 121
- `design/v2/SignIn.dc.html`: 5, 42, 107
- `design/v2/StationPremium.dc.html`: 5, 42, 57, 128
- `design/v3/Climate.dc.html`: 5, 45
- `design/v3/Forecast.dc.html`: 5, 45, 67
- `design/v3/MapV3.dc.html`: 5, 42, 134
- `design/v3/Rain.dc.html`: 5, 45
- `design/v3/StationTabs.dc.html`: 5, 50, 83
- `design/v3/StationV3.dc.html`: 5, 45
- `design/v3/StationV3Full.dc.html`: 5, 47, 130, 466, 479, 529, 536, 538, 550, 661
- `design/v4/History.dc.html`: 5, 50
- `design/v4/NearbyDetail.dc.html`: 5, 50
- `design/v4/SunSky.dc.html`: 5, 50
- `design/v4/Watchlist.dc.html`: 5, 50
