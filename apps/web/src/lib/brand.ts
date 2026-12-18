/**
 * The brand, in one place (rebrand 2026-12-18): change it here and the site, emails, legal pages,
 * Stripe names and share images follow. No imports, so plain Node scripts can read it too.
 * Python has the same values in packages/core/src/edgefront_core/brand.py (a test compares them).
 */
export const BRAND_NAME = "Soraventiq";
export const BRAND_DOMAIN = "soraventiq.com";
export const SUPPORT_EMAIL = "support@soraventiq.com";

/** The public origin for canonical links, the sitemap, share tags and links in emails. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || `https://${BRAND_DOMAIN}`).replace(
  /\/+$/,
  "",
);

/** What a card statement shows (quoted by the Terms and the Refund policy). It must match the
 * statement descriptor set in Stripe: the owner sends the new value once Stripe has renamed it. */
export const STATEMENT_DESCRIPTOR_DISPLAY = "LINK.COM* EDGEFRONT";

/** Sent to NOAA, NWS and the other data providers. */
export const USER_AGENT = `${BRAND_NAME}/1.0 (${BRAND_DOMAIN}; ${SUPPORT_EMAIL})`;

/** Lower case, for file names: "soraventiq-KDFW-2026-12-18.csv". */
export const BRAND_SLUG = BRAND_NAME.toLowerCase();

/** Origins that may still call /api/auth/* while the old domain is being retired. */
export const LEGACY_ORIGINS = ["https://getedgefront.com", "https://www.getedgefront.com"];
