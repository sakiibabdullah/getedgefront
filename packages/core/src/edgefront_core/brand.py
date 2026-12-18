"""The brand, in one place (rebrand 2026-12-18). The web app has the same values in
apps/web/src/lib/brand.ts; packages/core/tests/test_brand.py checks that they agree.
Internal names (packages, database, logger names, S3 prefix) keep "edgefront"."""

from __future__ import annotations

BRAND_NAME = "Soraventiq"
BRAND_DOMAIN = "soraventiq.com"
SITE_URL = f"https://{BRAND_DOMAIN}"
SUPPORT_EMAIL = "support@soraventiq.com"
# Sent to NOAA, NWS, IEM and the other data providers, with an address they can write to.
USER_AGENT = f"{BRAND_NAME}/1.0 ({BRAND_DOMAIN}; {SUPPORT_EMAIL})"
