"""v3 Phase 17: the daily trigger for annual renewal notices (Florida Stat. 501.165(2)(b)).

The web app owns accounts, billing and customer email, so the worker only calls it once a day:
POST {WEB_URL}/api/internal/renewal-notices with `Authorization: Bearer {CRON_SECRET}`. The web
app sends each annual subscriber one email ~45 days before the renewal and answers with counts.
A failed call, a failed email or a late notice (under 30 days left) emails the operator; the next
day's run retries. Never raises into the scheduler.
"""

from __future__ import annotations

import logging
import os
from collections.abc import Callable
from typing import Any
from urllib.parse import urlsplit

import httpx

from edgefront_core.alert_email import AlertMailer
from edgefront_core.brand import BRAND_NAME

log = logging.getLogger("edgefront.worker.renewal")
PATH = "/api/internal/renewal-notices"
ALERT_KEY = "renewal_notices"

Post = Callable[..., Any]


class RenewalNoticeJob:
    def __init__(
        self, web_url: str, secret: str, mailer: AlertMailer | None, post: Post = httpx.post
    ) -> None:
        self.url = web_url.rstrip("/") + PATH
        self.secret, self.mailer, self.post = secret, mailer, post

    def __call__(self, *_args: object) -> dict[str, int] | None:
        problem: str | None = None
        report: dict[str, int] | None = None
        try:
            r = self.post(
                self.url,
                headers={
                    "Authorization": f"Bearer {self.secret}",
                    "User-Agent": f"{BRAND_NAME}-worker",
                },
                timeout=120,
            )
            if int(r.status_code) != 200:
                problem = f"the web app answered HTTP {r.status_code}"
            else:
                body = r.json()
                report = {
                    k: int(body.get(k, 0)) for k in ("checked", "sent", "late", "skipped", "failed")
                }
        except Exception as exc:  # network error, bad JSON: alerted, never raised
            problem = f"the call failed ({type(exc).__name__})"
        if report is not None:
            log.info("renewal notices", extra={"source": "renewal_notices", **report})
            if report["failed"]:
                problem = f"{report['failed']} notice(s) could not be sent; the next run retries"
            elif report["late"]:
                problem = f"{report['late']} notice(s) went out with fewer than 30 days left"
        if problem is None:
            if self.mailer is not None:
                self.mailer.resolved(ALERT_KEY, "Annual renewal notices are sending again")
            return report
        log.error("renewal notices problem", extra={"source": "renewal_notices", "error": problem})
        if self.mailer is not None:
            self.mailer.alert(
                ALERT_KEY,
                "Annual renewal notices: action needed",
                f"Daily renewal-notice run: {problem}.\n\n"
                "Florida law requires the notice 30-60 days before an annual plan renews. "
                "Check the web logs for 'renewal notices' and the worker's WEB_URL / "
                "CRON_SECRET variables (infra/railway.md).",
            )
        return report


def renewal_job_from_env(
    mailer: AlertMailer | None, env: dict[str, str] | None = None
) -> RenewalNoticeJob | None:
    """None (job off, with a warning) unless WEB_URL and CRON_SECRET are both set and sane."""
    e = os.environ if env is None else env
    url, secret = e.get("WEB_URL", ""), e.get("CRON_SECRET", "")
    if not url or not secret:
        log.warning("renewal notices off: WEB_URL or CRON_SECRET not set")
        return None
    parts = urlsplit(url)
    local = parts.hostname in {"localhost", "127.0.0.1"}
    if parts.scheme != "https" and not local:
        log.error("renewal notices off: WEB_URL must be https")
        return None
    if len(secret) < 32:
        log.error("renewal notices off: CRON_SECRET must be at least 32 characters")
        return None
    return RenewalNoticeJob(url, secret, mailer)
