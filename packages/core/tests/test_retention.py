"""Nightly retention (§9) and the DATABASE_URL normalisation used on Railway."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from core_fixtures import FIXTURES
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from edgefront_core.db import session_scope
from edgefront_core.metar_ingest import store_reports, sync_high_events
from edgefront_core.model_store import upsert_run
from edgefront_core.models import DailyHighEvent, MetarReport, ModelRun, SourceHealth, Station
from edgefront_core.registry import load_registry
from edgefront_core.retention import delete_hf_batches, run_retention
from edgefront_core.seed import seed
from edgefront_core.settings import Settings
from edgefront_core.timeutil import as_utc


def _load(factory: sessionmaker[Session]) -> None:
    corpus: list[dict[str, object]] = []
    for p in sorted((FIXTURES / "aviationweather").glob("metar_36h_batch*.json")):
        corpus += json.loads(Path(p).read_text(encoding="utf-8"))
    with session_scope(factory) as s:
        seed(s, load_registry())
    with session_scope(factory) as s:
        res = store_reports(s, corpus, datetime(2026, 11, 24, 16, 30, tzinfo=UTC))
        stations = {st.id: st for st in s.query(Station)}
        for sid, day in res.affected_days:
            sync_high_events(s, stations[sid], day)
        assert res.new > 100


def test_retention_keeps_metar_cli_dsm_forever_and_logs_size(
    session_factory: sessionmaker[Session],
) -> None:
    """v4 Part 0 (owner 2026-12-12): METAR reports, high events, CLI and DSM are never pruned
    (they were kept 400 days); the History tab goes back to the first day we collected."""
    _load(session_factory)
    with session_scope(session_factory) as s:
        n0 = s.execute(select(func.count()).select_from(MetarReport)).scalar_one()
        e0 = s.execute(select(func.count()).select_from(DailyHighEvent)).scalar_one()
        newest = as_utc(s.execute(select(func.max(MetarReport.observed_at))).scalar_one())
    assert n0 > 0
    assert e0 > 0
    out = run_retention(session_factory, now=newest + timedelta(days=5 * 365), warn_bytes=1)
    for t in ("metar_reports", "daily_high_events", "cli_products", "dsm_products"):
        assert t not in out.deleted
    assert out.rows["metar_reports"] == n0
    assert out.rows["daily_high_events"] == e0
    assert out.db_bytes is not None
    assert out.db_bytes > 0
    assert out.warn is True  # 1-byte threshold
    with session_scope(session_factory) as s:
        h = s.get(SourceHealth, "retention")
        assert h is not None
        assert h.last_success_at is not None
    again = run_retention(session_factory)
    assert again.warn is False


def test_retention_keeps_latest_four_model_runs(session_factory: sessionmaker[Session]) -> None:
    from edgefront_core.timeutil import utcnow

    base = utcnow().replace(minute=0, second=0, microsecond=0)
    with session_scope(session_factory) as s:
        for h in range(6):
            upsert_run(s, "nbm", base - timedelta(hours=h), now=base)
    out = run_retention(session_factory)
    assert out.deleted["model_runs"] == 2
    with session_scope(session_factory) as s:
        assert s.execute(select(func.count()).select_from(ModelRun)).scalar_one() == 4


@pytest.mark.parametrize(
    ("given", "expected"),
    [
        ("postgresql://u:p@postgres.railway.internal:5432/railway",
         "postgresql+psycopg://u:p@postgres.railway.internal:5432/railway"),
        ("postgres://u:p@h/db", "postgresql+psycopg://u:p@h/db"),
        ("postgresql+psycopg://u:p@h/db", "postgresql+psycopg://u:p@h/db"),
        ("sqlite:///x.db", "sqlite:///x.db"),
    ],
)  # fmt: skip
def test_database_url_from_railway_is_normalised(given: str, expected: str) -> None:
    assert Settings(_env_file=None, database_url=given).database_url == expected


def test_retention_keeps_seven_days_of_hf_observations(
    session_factory: sessionmaker[Session],
) -> None:
    """v2 Phase 9 B4: 5-minute rows older than 7 days go, the file log after 4 days."""
    from edgefront_core.models import HfFile, HfObservation

    now = datetime(2026, 11, 28, 6, 0, tzinfo=UTC)
    with session_scope(session_factory) as s:
        seed(s, load_registry())
    with session_scope(session_factory) as s:
        for age_h in (1, 24 * 7 - 1, 24 * 7 + 1, 24 * 30):
            at = now - timedelta(hours=age_h)
            s.add(HfObservation(
                station_id="KDFW", observed_at=at, source_file="hfmetar.x.gz",
                fetched_at=at, ingested_at=at, updated_at=at, row_hash="0" * 64,
            ))  # fmt: skip
        for age_d in (1, 5):
            at = now - timedelta(days=age_d)
            s.add(HfFile(
                name=f"hfmetar.{age_d}.gz", modified_at=at, size_bytes=1, processed_at=at,
                records=0, our_rows=0,
            ))  # fmt: skip
    out = run_retention(session_factory, now=now)
    assert out.deleted["hf_observations"] == 2
    assert out.rows["hf_observations"] == 2
    assert out.deleted["hf_files"] == 1
    with session_scope(session_factory) as s:
        oldest = s.execute(select(func.min(HfObservation.observed_at))).scalar_one()
        assert as_utc(oldest) == now - timedelta(hours=24 * 7 - 1)


def test_retention_prunes_old_rate_limits_and_long_expired_sessions(
    session_factory: sessionmaker[Session],
) -> None:
    """Privacy Policy §5: rate-limit rows after 1 day, expired sessions 7 days after expiry."""
    from sqlalchemy import insert

    from edgefront_core.retention import auth_table, iso_ms, prune_auth

    now = datetime(2026, 11, 28, 12, 0, tzinfo=UTC)
    with session_scope(session_factory) as s:
        pg = s.get_bind().dialect.name == "postgresql"

        def ts(d: datetime) -> object:  # what Better Auth writes on each database
            return d if pg else iso_ms(d)

        user = auth_table(
            s, "user", "id", "name", "email", "emailVerified", "createdAt", "updatedAt"
        )
        sess = auth_table(
            s, "session", "id", "expiresAt", "token", "createdAt", "updatedAt", "userId"
        )
        rl = auth_table(s, "rateLimit", "id", "key", "count", "lastRequest")
        s.execute(
            insert(user).values(
                id="u1",
                name="Test",
                email="t@example.org",
                emailVerified=True,
                createdAt=ts(now),
                updatedAt=ts(now),
            )
        )
        for sid, exp in [
            ("live", now + timedelta(days=20)),
            ("expired-2d", now - timedelta(days=2)),
            ("expired-8d", now - timedelta(days=8)),
        ]:
            s.execute(
                insert(sess).values(
                    id=sid,
                    expiresAt=ts(exp),
                    token=f"tok-{sid}",
                    createdAt=ts(now),
                    updatedAt=ts(now),
                    userId="u1",
                )
            )
        for key, last in [("fresh", now - timedelta(hours=3)), ("old", now - timedelta(hours=30))]:
            s.execute(
                insert(rl).values(
                    id=key, key=key, count=1, lastRequest=int(last.timestamp() * 1000)
                )
            )
    with session_scope(session_factory) as s:
        assert prune_auth(s, now) == {"auth_rate_limits": 1, "auth_expired_sessions": 1}
    with session_scope(session_factory) as s:
        sessions = set(s.execute(select(sess.c.id)).scalars())
        limits = set(s.execute(select(rl.c.key)).scalars())
    assert sessions == {"live", "expired-2d"}
    assert limits == {"fresh"}


def _hf_rows(factory: sessionmaker[Session], now: datetime, ages_h: list[int]) -> None:
    from edgefront_core.models import HfObservation

    with session_scope(factory) as s:
        seed(s, load_registry())
    with session_scope(factory) as s:
        for age_h in ages_h:
            at = now - timedelta(hours=age_h)
            s.add(HfObservation(
                station_id="KDFW", observed_at=at, source_file="hfmetar.x.gz",
                fetched_at=at, ingested_at=at, updated_at=at, row_hash="0" * 64,
            ))  # fmt: skip


def test_five_minute_retention_follows_the_setting(session_factory: sessionmaker[Session]) -> None:
    """FIVE_MIN_RETENTION_DAYS: a 3-day setting keeps 3 days."""
    now = datetime(2026, 12, 12, 6, 0, tzinfo=UTC)
    _hf_rows(session_factory, now, [1, 24 * 3 - 1, 24 * 3 + 1, 24 * 6])
    out = run_retention(session_factory, now=now, hf_keep_days=3)
    assert out.deleted["hf_observations"] == 2
    assert out.rows["hf_observations"] == 2


def test_five_minute_delete_runs_in_batches(session_factory: sessionmaker[Session]) -> None:
    """Old 5-minute rows go a batch at a time (each its own transaction) until none are left."""
    from edgefront_core.models import HfObservation

    now = datetime(2026, 12, 12, 6, 0, tzinfo=UTC)
    _hf_rows(session_factory, now, [1, *range(24 * 8, 24 * 8 + 7)])  # 1 recent, 7 old
    gone = delete_hf_batches(session_factory, now - timedelta(days=7), batch=3)
    assert gone == 7
    with session_scope(session_factory) as s:
        assert s.execute(select(func.count()).select_from(HfObservation)).scalar_one() == 1
    assert delete_hf_batches(session_factory, now - timedelta(days=7), batch=3) == 0


def test_five_minute_retention_setting() -> None:
    assert Settings(_env_file=None).five_min_retention_days == 7
    assert Settings(_env_file=None, five_min_retention_days=30).five_min_retention_days == 30
    with pytest.raises(ValueError, match="at least 1"):
        Settings(_env_file=None, five_min_retention_days=0)
