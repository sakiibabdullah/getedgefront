/**
 * One host for the site (rebrand 2026-12-18). With CANONICAL_HOST set, requests to LEGACY_HOSTS
 * (comma-separated) and to www.<canonical> get a 301 to https://<canonical>, path and query kept.
 * With it unset nothing is redirected here, so the code can ship before the domain switch.
 *
 * On the old hosts these keep being served, never redirected:
 * - /api/stripe/webhook: Stripe doesn't follow redirects on POST;
 * - /api/auth/*: sign-in links and Google callbacks already under way;
 * - /api/internal/*: the worker's daily POST, which doesn't follow redirects either.
 */
type Env = Record<string, string | undefined>;

const HOSTNAME = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const KEEP = ["/api/auth", "/api/internal"];

const bare = (host: string) => host.trim().toLowerCase().replace(/:\d+$/, "");

export function servedOnLegacyHost(pathname: string): boolean {
  return (
    pathname === "/api/stripe/webhook" ||
    KEEP.some((p) => pathname === p || pathname.startsWith(`${p}/`))
  );
}

/** The origin to redirect to, or null to serve the request here. */
export function canonicalHostRedirect(
  host: string | null,
  pathname: string,
  env: Env = process.env,
): string | null {
  const canonical = bare(env.CANONICAL_HOST ?? "");
  if (!host || !HOSTNAME.test(canonical)) return null;
  const h = bare(host);
  if (h === canonical) return null; // never a loop, even if it is also listed as legacy
  if (h === `www.${canonical}`) return `https://${canonical}`;
  const legacy = (env.LEGACY_HOSTS ?? "").split(",").map(bare).filter(Boolean);
  if (!legacy.includes(h) || servedOnLegacyHost(pathname)) return null;
  return `https://${canonical}`;
}
