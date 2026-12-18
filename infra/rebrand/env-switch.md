# The switch to soraventiq.com, step by step

Do steps 0 to 6 in one session, about 45 minutes. Nothing here shows a secret: where a value is
secret, it says where you have it.

**Users will be signed out once.** Sign-in cookies belong to one domain, so everyone signs in again on
soraventiq.com. Accounts, subscriptions and watchlists are not affected.

## Before you start

- [ ] An email sent to `support@soraventiq.com` from another address arrives in your inbox.
- [ ] Resend → **API Keys** → the key the site uses: its permission must include `soraventiq.com`. If it
      says it is limited to `getedgefront.com`, create a new key with sending access to `soraventiq.com`
      and have it ready for step 1 (`RESEND_API_KEY`).
- [ ] You have the signing secret of the **new** Stripe endpoint (`we_1UnjlIRut6weuqjuCoIz5Pg6`).
- [ ] Copy today's values of the variables below somewhere private, for the rollback.

## Step 0. Merge

Merge the rebrand PR **only now**. The new name, the new support address and the updated legal pages go
live as soon as `web` has deployed. The redirects stay off until step 1. Wait until `web`, `api` and
`worker` are green in Railway.

## Step 1. `web`

Railway → **web** → **Variables** → **Raw Editor**. Change or add all of these, then **Deploy** once:

| Variable | Old | New |
|---|---|---|
| `NEXT_PUBLIC_SITE_URL` | `https://getedgefront.com` | `https://soraventiq.com` |
| `BETTER_AUTH_URL` | `https://getedgefront.com` | `https://soraventiq.com` |
| `EMAIL_FROM` | `EdgeFront <no-reply@getedgefront.com>` | `Soraventiq <noreply@soraventiq.com>` |
| `EMAIL_REPLY_TO` | *(new)* | `support@soraventiq.com` |
| `CANONICAL_HOST` | *(new)* | `soraventiq.com` |
| `LEGACY_HOSTS` | *(new)* | `getedgefront.com,www.getedgefront.com` |
| `STRIPE_WEBHOOK_SECRET` | the old endpoint's secret | the new endpoint's secret (you have it) |
| `HSTS_ENABLED` | `false` or not set | `true` (one day, no subdomains: the defaults) |
| `RESEND_API_KEY` | | only if the old key can't send for `soraventiq.com` |
| `ALERT_EMAIL` | | only if it is an address at `getedgefront.com` |

No other Stripe variable changes. Leave `HSTS_MAX_AGE` and `HSTS_INCLUDE_SUBDOMAINS` unset.

`web` rebuilds (a few minutes). Then, in PowerShell:

```powershell
curl.exe -sI "https://getedgefront.com/station/KMIA?x=1" | Select-String "HTTP|location"
curl.exe -s https://soraventiq.com/pricing | Select-String -Pattern 'rel="canonical" href="[^"]*"' | % { $_.Matches.Value }
curl.exe -sI https://soraventiq.com/ | Select-String "strict-transport"
```

You should see `301` with `location: https://soraventiq.com/station/KMIA?x=1`, a canonical on
`soraventiq.com`, and `max-age=86400`.

## Step 2. `worker`

| Variable | Old | New |
|---|---|---|
| `WEB_URL` | `https://getedgefront.com` | `https://soraventiq.com` |
| `LDM_API_BASE_URL` | `https://ldm.getedgefront.com` | `https://ldm.soraventiq.com` |
| `EMAIL_FROM` | if it is set | `Soraventiq <noreply@soraventiq.com>` |
| `RESEND_API_KEY`, `ALERT_EMAIL` | if they are set | as on `web` |

Deploy. After two minutes, <https://soraventiq.com/status> shows the 5-minute row **OK**.

## Step 3. `backup`

Only if `EMAIL_FROM` is set there: `Soraventiq <noreply@soraventiq.com>`, and `RESEND_API_KEY` as on
`web`. Leave `BACKUP_PREFIX` and `BACKUP_S3_BUCKET` alone.

## Step 4. `api`, `netflix-web`, `netflix-collector`

Nothing to change on `api`. On the Netflix services, the site reaches `netflix-web` by its private Railway
name, so the domain plays no part. Keep `EDGEFRONT_INTERNAL_TOKEN` on `netflix-web`: name and value
(the value must equal `NETFLIX_INTERNAL_TOKEN` on `web`).

Their code is in another repository, so look once through both Variables tabs for a value containing
`edgefront`, especially in names ending in `_URL`, `_HOST`, `_HOSTS`, `_ORIGIN`, `_ORIGINS`, `_FROM`,
`_EMAIL` or `USER_AGENT`.

## Step 5. Stripe

1. Stripe (test mode) → **Developers → Webhooks** → the **new** endpoint → **Send test event**, or wait
   for a real one: the delivery must show **200**.
2. Then **disable the old endpoint** (`https://getedgefront.com/api/stripe/webhook`). The site holds one
   signing secret, so from step 1 on the old endpoint's deliveries are refused with 400. Nothing is lost:
   the new endpoint gets the same events, and each event is handled once, by its ID. Delete the old
   endpoint after a few quiet days.
3. Rename the test products. In PowerShell, with your **test** key:

   ```powershell
   cd D:\LooserGang\GetEdgeFront\apps\web
   $s = Read-Host "Test secret key (sk_test_...)" -AsSecureString
   $env:STRIPE_SECRET_KEY = [Runtime.InteropServices.Marshal]::PtrToStringAuth([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))
   node scripts/stripe-setup.mjs
   Remove-Item Env:STRIPE_SECRET_KEY; Remove-Variable s
   ```

   It ends with the list of what it changed. The price IDs it prints must be the ones already in
   Railway. It refuses live keys and any account but `acct_1UgN0XRut6weuqju`.

## Step 6. The two www names

Follow [redirect-service.md](redirect-service.md). Until then `www.getedgefront.com` and
`www.soraventiq.com` don't open.

## Step 7. Check as a user

In a private window on <https://soraventiq.com>:

- [ ] Sign in with email, then sign out
- [ ] **Continue with Google**
- [ ] Ask for a password reset: the email comes from `Soraventiq <noreply@soraventiq.com>`, its link opens
      soraventiq.com, and **Reply** goes to `support@soraventiq.com`
- [ ] Account → **Manage billing** opens, and its return link comes back to soraventiq.com

## Afterwards

- **UptimeRobot:** change the four monitors to the new addresses.
- **Google → Branding:** app name, home page, privacy and terms links.
- **Optional, DMARC on the old domain:** Namecheap → `getedgefront.com` → Advanced DNS → the `_dmarc` TXT
  record → `v=DMARC1; p=none; rua=mailto:support@soraventiq.com`. Today it shows a personal address to
  anyone who looks it up. Reports about one domain sent to another are only delivered if the receiving
  domain allows it, so also add at `soraventiq.com` a TXT record with host
  `getedgefront.com._report._dmarc` and value `v=DMARC1`.
- **The email to users:** `apps/web/scripts/notify-rebrand.ts`, once its wording is in. It is a dry run
  unless you add `--send`.
- **After 7 good days:** raise HSTS on `web` with `HSTS_MAX_AGE=31536000`. Leave subdomains out until every
  subdomain is known to be on HTTPS.

## Rollback

On `web`, remove `CANONICAL_HOST` and `LEGACY_HOSTS`, and set `NEXT_PUBLIC_SITE_URL`, `BETTER_AUTH_URL`,
`EMAIL_FROM` and `STRIPE_WEBHOOK_SECRET` back to the saved values; re-enable the old Stripe endpoint. The
old domain then serves the site again. `worker` can stay as it is. To bring the old name back as well,
revert the merge on GitHub. Browsers remember a 301: anyone who was redirected may need to clear the
site's cache to see the old address again.
