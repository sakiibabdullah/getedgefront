# LDM server: both hostnames

**Done by the owner before 2026-12-18.** `ldm.soraventiq.com` points at the server and Caddy serves both
names; checked from outside on 2026-12-18, `/health` answers 200 on each. The steps stay here for a
rebuild and for removing the old name later.

## Log in first

```
ssh root@143.110.213.207
```

Wait for **`root@ldm:~#`**. If you see `PS C:\...>`, you are still on Windows: don't paste yet.

## Steps

1. Back up the current file:

   ```
   cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.bak-$(date +%Y%m%d-%H%M)
   ```

2. Edit it with `nano /etc/caddy/Caddyfile`. The line that opens the site block must read:

   ```
   ldm.soraventiq.com, ldm.getedgefront.com {
   ```

   Save with Ctrl+O, Enter, then Ctrl+X. The full file is [infra/ldm/Caddyfile](../ldm/Caddyfile).

3. Check it. It must end with `Valid configuration`:

   ```
   caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
   ```

4. Load it, without an interruption:

   ```
   systemctl reload caddy && systemctl status caddy --no-pager | head -5
   ```

5. Check the certificate and `/health` on both names. Each line must say `200`:

   ```
   for h in ldm.soraventiq.com ldm.getedgefront.com; do curl -sS -o /dev/null -w "$h %{http_code}\n" https://$h/health; done
   ```

   `curl` also checks the certificate. If it complains, wait a minute and look at
   `journalctl -u caddy -n 50 --no-pager`.

## Roll back

```
ls -t /etc/caddy/Caddyfile.bak-* | head -1
cp "$(ls -t /etc/caddy/Caddyfile.bak-* | head -1)" /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile && systemctl reload caddy
```

## Later: retire the old name

Once `LDM_API_BASE_URL` on `worker` and the UptimeRobot monitor use the new name, take
`, ldm.getedgefront.com` out of that line (steps 1 to 5), here and in the repo.
