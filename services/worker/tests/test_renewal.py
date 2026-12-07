"""v3 Phase 17: the worker's daily call that makes the web app send annual renewal notices."""

from __future__ import annotations

from typing import Any

import httpx
import pytest

from edgefront_core.alert_email import AlertMailer
from edgefront_worker.renewal import RenewalNoticeJob, renewal_job_from_env

SECRET = "c" * 40
OK = {"checked": 2, "sent": 1, "late": 0, "skipped": 1, "failed": 0}


class Mailer(AlertMailer):
    def __init__(self) -> None:
        super().__init__("k", "ops@example.org", "from@example.org")
        self.alerts: list[str] = []
        self.resolved_keys: list[str] = []

    def alert(self, key: str, subject: str, body: str) -> bool:
        self.alerts.append(body)
        return True

    def resolved(self, key: str, subject: str, body: str = "") -> bool:
        self.resolved_keys.append(key)
        return True


def poster(status: int = 200, body: Any = OK, boom: Exception | None = None) -> Any:
    calls: list[dict[str, Any]] = []

    def post(url: str, **kw: Any) -> httpx.Response:
        calls.append({"url": url, **kw})
        if boom:
            raise boom
        return httpx.Response(status, json=body, request=httpx.Request("POST", url))

    post.calls = calls  # type: ignore[attr-defined]
    return post


def test_calls_the_web_app_with_the_secret_and_returns_counts() -> None:
    post, mailer = poster(), Mailer()
    job = RenewalNoticeJob("https://getedgefront.com/", SECRET, mailer, post)
    assert job() == OK
    (call,) = post.calls
    assert call["url"] == "https://getedgefront.com/api/internal/renewal-notices"
    assert call["headers"]["Authorization"] == f"Bearer {SECRET}"
    assert mailer.alerts == []
    assert mailer.resolved_keys == ["renewal_notices"]


@pytest.mark.parametrize(
    ("post", "expect"),
    [
        (poster(status=401), "HTTP 401"),
        (poster(boom=httpx.ConnectError("down")), "ConnectError"),
        (poster(body={**OK, "failed": 1}), "1 notice(s) could not be sent"),
        (poster(body={**OK, "late": 1}), "fewer than 30 days left"),
    ],
)
def test_problems_alert_the_operator_and_never_raise(post: Any, expect: str) -> None:
    mailer = Mailer()
    RenewalNoticeJob("https://getedgefront.com", SECRET, mailer, post)()
    assert len(mailer.alerts) == 1
    assert expect in mailer.alerts[0]
    assert SECRET not in mailer.alerts[0]


def test_from_env_needs_https_url_and_a_long_secret() -> None:
    assert renewal_job_from_env(None, {}) is None
    assert renewal_job_from_env(None, {"WEB_URL": "https://getedgefront.com"}) is None
    assert (
        renewal_job_from_env(None, {"WEB_URL": "http://getedgefront.com", "CRON_SECRET": SECRET})
        is None
    )
    assert (
        renewal_job_from_env(None, {"WEB_URL": "https://getedgefront.com", "CRON_SECRET": "short"})
        is None
    )
    job = renewal_job_from_env(None, {"WEB_URL": "https://getedgefront.com", "CRON_SECRET": SECRET})
    assert job is not None
    assert job.url.endswith("/api/internal/renewal-notices")
    assert renewal_job_from_env(None, {"WEB_URL": "http://localhost:3000", "CRON_SECRET": SECRET})
