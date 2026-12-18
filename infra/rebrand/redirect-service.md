# The `redirect` service: www → soraventiq.com

Railway allows two custom domains per service, and `web` uses both (`soraventiq.com`,
`getedgefront.com`). This small separate service answers for the two `www` names and sends every
request to `https://soraventiq.com`, path and query kept. Do this **after** the rebrand PR is merged
(the Dockerfile must be on `main`).

## 1. Create the service

1. Railway → the project → **+ Create** → **GitHub Repo** → the repo you already use.
2. Click the new service → **Settings** → rename it to `redirect`.
3. **Variables** → **New Variable**: `RAILWAY_DOCKERFILE_PATH` = `infra/redirect/Dockerfile`.
   No other variable is needed. Railway sets `PORT` itself.
4. **Settings**:
   - Branch `main`, Root Directory empty
   - Watch Paths: `infra/redirect/**`
   - Healthcheck Path: `/healthz`
5. **Deploy**. The deployment must turn green.

## 2. Add the two domains

1. `redirect` → **Settings** → **Networking** → **Custom Domain** → add `www.soraventiq.com`.
   Railway shows a **CNAME** value (like `abc123.up.railway.app`) and a **TXT** record. Keep this open.
2. Add `www.getedgefront.com` the same way. It gets its **own** CNAME and TXT values.

If Railway asks for a port, use the one it suggests.

## 3. Namecheap: `soraventiq.com`

Domain List → `soraventiq.com` → **Manage** → **Advanced DNS**:

1. Delete the existing record with host `www` (it points at `parkingpage.namecheap.com`).
2. Add **CNAME Record**, host `www`, value: the CNAME from step 2.1.
3. Add the **TXT Record** from step 2.1. Namecheap adds the domain itself: for a name like
   `_railway-verify.www.soraventiq.com`, type only `_railway-verify.www`.

Leave every other record alone.

## 4. Namecheap: `getedgefront.com`

Domain List → `getedgefront.com` → **Manage** → **Advanced DNS**:

1. Edit the CNAME with host `www`. Its value is still `opsgru6o.up.railway.app`, from `web`; change it to
   the CNAME from step 2.2.
2. Replace the old Railway TXT record for `www` with the one from step 2.2.

Leave `@` alone: it belongs to `web`.

## 5. Test

When Railway shows both domains as verified (minutes, sometimes longer), in PowerShell:

```powershell
curl.exe -I https://www.soraventiq.com/station/KMIA
curl.exe -I "https://www.getedgefront.com/pricing?x=1"
```

Both must show `301`, with `location: https://soraventiq.com/station/KMIA` and
`location: https://soraventiq.com/pricing?x=1`.

## If something is wrong

- **Certificate error, or Railway's 404 page:** the TXT or CNAME isn't visible yet, or the two domains'
  values were swapped. Compare them with Railway's Networking page.
- **An empty 404:** the service runs but doesn't know the host. Only the two names above are redirected.
- **Build failed:** the Caddyfile is checked during the build; the error is in the build log.
- **Undo:** delete the `redirect` service. `web` is not affected.
