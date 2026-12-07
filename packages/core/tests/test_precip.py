"""v3 Phase 15: today so far from METAR hourly groups, month to date vs the CLI, the trace rule."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from edgefront_core.precip import Amount, HourlyGroup, add, month_to_date, today_so_far

START = datetime(2026, 12, 5, 6, tzinfo=UTC)  # CST midnight
NOW = START + timedelta(hours=10)


def g(
    h: int, inches: str | None, kind: str = "METAR", *, trace: bool = False, pno: bool = False
) -> HourlyGroup:
    return HourlyGroup(
        START + timedelta(hours=h, minutes=53),
        kind,
        None if inches is None else Decimal(inches),
        trace,
        pno,
    )


def test_trace_counts_as_zero_and_shows_as_t() -> None:
    assert add([Amount(Decimal(0), True), Amount(Decimal("0.12"))]).shown == "0.12"
    assert add([Amount(Decimal(0), True), Amount(Decimal(0))]).shown == "T"
    assert add([Amount(None), Amount(None)]).shown == "missing"


def test_today_so_far_routine_only() -> None:
    groups = [
        g(0, "0.05"),
        g(1, "0.10"),
        g(1, "0.08", "SPECI"),
        g(2, "0", trace=True),
        g(3, None),
        g(-1, "0.50"),
        g(11, "1.00"),
    ]
    t = today_so_far(groups, START, NOW)
    # 4 routine reports in the day (hours 0-3); the SPECI, yesterday's and the future one are out
    assert (t.amount.shown, t.reports, t.with_group) == ("0.15", 4, 3)


def test_dry_day_is_zero_but_a_broken_gauge_is_missing() -> None:
    assert today_so_far([g(0, None), g(1, None)], START, NOW).amount.shown == "0.00"
    assert today_so_far([g(0, None), g(1, None, pno=True)], START, NOW).amount.shown == "missing"
    assert today_so_far([], START, NOW).amount.shown == "missing"


def test_month_to_date_matches_the_cli() -> None:
    today = date(2026, 12, 5)
    finals = {
        date(2026, 12, d): Amount(Decimal(v), t)
        for d, v, t in [(1, "0.10", False), (2, "0", True), (3, "0.25", False), (4, "0", False)]
    }
    finals[date(2026, 11, 30)] = Amount(Decimal("2.00"))  # last month: not counted
    m = month_to_date(finals, {date(2026, 12, 4): Amount(Decimal("0.35"))}, today)
    assert (m.ours.shown, m.through, m.days_counted, m.days_missing, m.matches) == (
        "0.35",
        date(2026, 12, 4),
        4,
        [],
        True,
    )
    bad = month_to_date(finals, {date(2026, 12, 4): Amount(Decimal("0.36"))}, today)
    assert bad.matches is False


def test_a_missing_day_means_no_comparison() -> None:
    finals = {
        date(2026, 12, 1): Amount(Decimal("0.10")),
        date(2026, 12, 3): Amount(Decimal("0.20")),
    }
    m = month_to_date(finals, {date(2026, 12, 3): Amount(Decimal("0.30"))}, date(2026, 12, 5))
    assert (m.days_missing, m.matches) == ([date(2026, 12, 2)], None)
    assert month_to_date({}, {}, date(2026, 12, 1)).through is None


def test_migration_0017_backfill_reads_the_remark_group() -> None:
    """The 0017 data step re-reads recent METARs' Pxxxx group from the raw text. (A first draft
    had literal backspace characters in this regex and would never have matched.)"""
    import importlib.util
    from pathlib import Path

    import edgefront_core

    path = Path(edgefront_core.__file__).parent / "migrations" / "versions" / "0017_precip.py"
    spec = importlib.util.spec_from_file_location("m0017", path)
    assert spec is not None
    assert spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    found = [
        (m.group(1) if (m := mod._P1H.search(raw)) else None)
        for raw in (
            "METAR KDFW 051853Z 18008KT 10SM P6SM OVC020 15/12 A3001 RMK AO2 P0012 T01500122",
            "METAR KDFW 051853Z 10SM RMK AO2 P0000",
            "METAR KDFW 051853Z 10SM RMK AO2 PNO",
        )
    ]
    assert found == ["0012", "0000", None]
