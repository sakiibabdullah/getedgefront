"""v4 Part B: when a station's daily high usually happens (IEM ASOS, 10 years, ±15 days)."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from edgefront_core.db import session_scope
from edgefront_core.models import SourceHealth, UsualHighTime
from edgefront_core.registry import load_registry
from edgefront_core.seed import seed
from edgefront_core.usual_high import (
    MIN_DAYS,
    band,
    high_minutes,
    iem_station,
    parse_iem_csv,
    run_usual_high,
    windows,
)

NOW = datetime(2026, 12, 12, 7, 0, tzinfo=UTC)


def test_iem_ids_and_csv() -> None:
    assert iem_station("KDFW") == "DFW"
    assert iem_station("KNYC") == "NYC"
    rows = parse_iem_csv("station,valid,tmpf\nDFW,2016-12-01 00:53,53.00\nDFW,2016-12-01 01:53,M\n")
    assert rows == [(datetime(2016, 12, 1, 0, 53, tzinfo=UTC), 53.0)]


def test_high_time_is_in_the_lst_climate_day_and_needs_enough_reports() -> None:
    # KDFW (America/Chicago, LST = UTC-6): hourly reports 06:53Z .. 05:53Z next day = Dec 1 LST
    day0 = datetime(2016, 12, 1, 6, 53, tzinfo=UTC)
    obs = [(day0 + timedelta(hours=h), 50.0 + (5 if h in (8, 14) else 0)) for h in range(24)]
    got = high_minutes(obs, "America/Chicago", "LST", lambda d: True)
    assert got == [8 * 60 + 53]  # the first of two equal highs: 14:53Z = 08:53 LST
    assert high_minutes(obs[:19], "America/Chicago", "LST", lambda d: True) == []  # 19 reports
    assert high_minutes(obs, "America/Chicago", "LST", lambda d: d != date(2016, 12, 1)) == []


def test_band_is_the_middle_half_widened_to_whole_hours() -> None:
    assert band([900] * (MIN_DAYS - 1)) is None  # too few days
    mins = [13 * 60 + 53] * 40 + [14 * 60 + 53] * 40 + [15 * 60 + 53] * 40 + [0, 60] * 5
    start, end, p25, p75 = band(mins)  # type: ignore[misc]
    assert (start, end) == (13 * 60, 16 * 60)
    assert 13 * 60 <= p25 <= p75 <= 16 * 60


def test_windows_are_the_15th_plus_minus_15_days_in_ten_past_years() -> None:
    w = windows(NOW)
    assert len(w) == 10
    assert w[0] == (date(2016, 11, 30), date(2016, 12, 30))
    assert w[-1] == (date(2025, 11, 30), date(2025, 12, 30))


def _iem(request: httpx.Request) -> httpx.Response:
    """A fake IEM: every LST day's high at 14:53 LST (20:53Z), 24 routine reports a day."""
    q = request.url.params
    if q["station"] == "SEA":
        return httpx.Response(503)
    a = date(int(q["year1"]), int(q["month1"]), int(q["day1"]))
    b = date(int(q["year2"]), int(q["month2"]), int(q["day2"]))
    lines = ["station,valid,tmpf"]
    d = a
    while d <= b:
        for h in range(24):
            t = datetime(d.year, d.month, d.day, h, 53, tzinfo=UTC)
            lines.append(f"{q['station']},{t:%Y-%m-%d %H:%M},{60 if h == 20 else 50}.00")
        d += timedelta(days=1)
    return httpx.Response(200, text="\n".join(lines))


def test_monthly_run_stores_a_band_once_a_month_and_keeps_going(
    session_factory: sessionmaker[Session],
) -> None:
    with session_scope(session_factory) as s:
        seed(s, load_registry())
    client = httpx.Client(transport=httpx.MockTransport(_iem))
    res = run_usual_high(session_factory, client, NOW, sleep=lambda _: None)
    assert "KSEA" in res.failed  # IEM down for one station: the others still go
    assert "KDFW" in res.computed
    with session_scope(session_factory) as s:
        row = s.get(UsualHighTime, ("KDFW", 12))
        assert row is not None
        # 20:53Z = 14:53 CST: the band is 14:00-15:00 LST, from 10 years of ~31 days each
        assert (row.start_minute, row.end_minute) == (14 * 60, 15 * 60)
        assert (row.first_year, row.last_year) == (2016, 2025)
        assert row.days >= 300
        assert s.get(SourceHealth, "usual_high") is not None
    again = run_usual_high(session_factory, client, NOW + timedelta(days=1), sleep=lambda _: None)
    assert "KDFW" not in again.computed  # already done this month
    assert list(again.failed) == ["KSEA"]  # only the one that failed is tried again
    with session_scope(session_factory) as s:
        assert len(list(s.scalars(select(UsualHighTime)))) == len(res.computed)
