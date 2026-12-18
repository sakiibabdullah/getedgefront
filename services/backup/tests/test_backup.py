"""backup.py helpers: libpq URL and the 14-daily / 8-weekly pruning (no network, no Postgres)."""

from __future__ import annotations

import importlib.util
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest


def _load() -> ModuleType:
    path = Path(__file__).resolve().parents[1] / "backup.py"
    spec = importlib.util.spec_from_file_location("edgefront_backup", path)
    assert spec is not None
    assert spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


backup = _load()


@pytest.mark.parametrize(
    ("given", "expected"),
    [
        ("postgresql+psycopg://u:p@h:5432/db", "postgresql://u:p@h:5432/db"),
        ("postgres://u:p@h/db", "postgresql://u:p@h/db"),
        ("postgresql://u:p@h/db", "postgresql://u:p@h/db"),
    ],
)
def test_pg_url(given: str, expected: str) -> None:
    assert backup.pg_url(given) == expected


@pytest.mark.parametrize(
    ("endpoint", "region", "expected"),
    [
        ("https://s3.us-east-1.amazonaws.com", "auto", "us-east-1"),  # AWS (owner's choice)
        ("https://s3-us-east-2.amazonaws.com/", "auto", "us-east-2"),
        ("https://s3.us-east-1.amazonaws.com", "us-east-1", "us-east-1"),
        ("https://abc123.r2.cloudflarestorage.com", "auto", "auto"),  # R2 signs with "auto"
        ("https://s3.us-west-004.backblazeb2.com", "us-west-004", "us-west-004"),
    ],
)
def test_s3_region(endpoint: str, region: str, expected: str) -> None:
    assert backup.s3_region(endpoint, region) == expected


class FakeS3:
    def __init__(self, keys: list[str]) -> None:
        self.keys = set(keys)

    def get_paginator(self, _name: str) -> Any:
        outer = self

        class P:
            def paginate(self, Bucket: str, Prefix: str) -> list[dict[str, Any]]:  # noqa: N803
                return [
                    {"Contents": [{"Key": k} for k in sorted(outer.keys) if k.startswith(Prefix)]}
                ]

        return P()

    def delete_object(self, Bucket: str, Key: str) -> None:  # noqa: N803
        self.keys.remove(Key)


def test_prune_keeps_the_newest() -> None:
    days = [f"edgefront/daily/edgefront-202611{d:02d}T070000Z.dump" for d in range(1, 21)]
    weeks = [f"edgefront/weekly/edgefront-2026{m:02d}01T070000Z.dump" for m in range(1, 11)]
    s3 = FakeS3(days + weeks)
    gone = backup.prune(s3, "b", "edgefront/daily/", 14)
    assert len(gone) == 6
    assert max(gone) < min(k for k in s3.keys if "/daily/" in k)  # only the oldest went
    backup.prune(s3, "b", "edgefront/weekly/", 8)
    assert len([k for k in s3.keys if "/weekly/" in k]) == 8
    assert len([k for k in s3.keys if "/daily/" in k]) == 14


class _Resp:
    def __init__(self, status: int) -> None:
        self.status = status

    def __enter__(self) -> _Resp:
        return self

    def __exit__(self, *_: object) -> None:
        return None


def test_failed_backup_emails_the_operator_without_secrets(monkeypatch: pytest.MonkeyPatch) -> None:
    import json

    sent: list[Any] = []

    def post(req: Any, timeout: int) -> _Resp:
        sent.append(req)
        return _Resp(200)

    monkeypatch.delenv("RESEND_API_KEY", raising=False)
    assert backup.alert_failure("x", post=post) is False  # not configured: nothing sent
    monkeypatch.setenv("RESEND_API_KEY", "re_test")
    monkeypatch.setenv("ALERT_EMAIL", "ops@example.org")
    monkeypatch.setenv("EMAIL_FROM", "Soraventiq <alerts@example.org>")
    monkeypatch.setenv("DATABASE_URL", "postgresql://u:SECRETPW@db.internal/railway")
    assert backup.alert_failure("pg_dump exited with code 1.", post=post) is True
    body = json.loads(sent[0].data)
    assert body["to"] == ["ops@example.org"]
    assert body["subject"] == "[Soraventiq alert] Nightly database backup failed"
    assert "SECRETPW" not in sent[0].data.decode()


def test_main_alerts_on_any_failure(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[str] = []
    monkeypatch.setattr(backup, "alert_failure", lambda summary, post=None: calls.append(summary))
    monkeypatch.delenv("BACKUP_S3_BUCKET", raising=False)  # misconfigured: KeyError inside run()
    assert backup.main() == 1
    assert calls == ["KeyError (see the logs for details)."]


# ---------------------------------------------------------------- Netflix service database


def test_targets_add_netflix_when_its_url_is_set(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("NETFLIX_DATABASE_URL", raising=False)
    monkeypatch.delenv("BACKUP_PREFIX", raising=False)
    assert [(t.name, t.url_env, t.prefix) for t in backup.targets()] == [
        ("edgefront", "DATABASE_URL", "edgefront/")
    ]
    monkeypatch.setenv("NETFLIX_DATABASE_URL", "postgresql://u:p@netflix-db/railway")
    assert [(t.name, t.prefix) for t in backup.targets()] == [
        ("edgefront", "edgefront/"),
        ("netflix", "netflix/"),
    ]


def test_one_database_failing_does_not_stop_the_other(monkeypatch: pytest.MonkeyPatch) -> None:
    import subprocess

    done: list[str] = []
    alerts: list[str] = []

    def one(t: Any, bucket: str, keep: tuple[int, int]) -> None:
        if t.name == "edgefront":
            raise subprocess.CalledProcessError(1, ["pg_dump"], stderr="boom")
        done.append(f"{t.prefix}|{bucket}|{keep}")

    monkeypatch.setenv("BACKUP_S3_BUCKET", "b")
    monkeypatch.setenv("NETFLIX_DATABASE_URL", "postgresql://u:p@netflix-db/railway")
    monkeypatch.setattr(backup, "backup_one", one)
    monkeypatch.setattr(backup, "alert_failure", lambda summary, post=None: alerts.append(summary))
    assert backup.main() == 1
    assert done == ["netflix/|b|(14, 8)"]  # same retention as Soraventiq's
    assert alerts == ["edgefront: pg_dump exited with code 1."]


def test_netflix_dump_keys(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    uploaded: list[str] = []

    class S3:
        def upload_file(self, src: str, bucket: str, key: str) -> None:
            uploaded.append(key)

        def copy_object(self, **kw: Any) -> None:
            uploaded.append(kw["Key"])

        def get_paginator(self, _name: str) -> Any:
            class P:
                def paginate(self, **kw: Any) -> list[dict[str, Any]]:
                    return [{"Contents": []}]

            return P()

    def fake_run(argv: list[str], **kw: Any) -> None:
        Path(argv[5].split("=", 1)[1]).write_bytes(b"dump")

    monkeypatch.setenv("NETFLIX_DATABASE_URL", "postgresql://u:p@netflix-db/railway")
    monkeypatch.setattr(backup, "s3_client", lambda: S3())
    monkeypatch.setattr(backup.subprocess, "run", fake_run)
    backup.backup_one(backup.Target("netflix", "NETFLIX_DATABASE_URL", "netflix/"), "b", (14, 8))
    assert uploaded[0].startswith("netflix/daily/netflix-")
    assert uploaded[0].endswith(".dump")
