"""v3 Phase 14/15 page figures: sunrise, before sunrise, NBM daytime window, CLI snow depth."""

from __future__ import annotations

import importlib.util
from datetime import date, timedelta
from pathlib import Path

import edgefront_core
from edgefront_core.forecast_stats import daytime_match, score, typical_high_time
from edgefront_core.parsers.cli import parse_cli
from edgefront_core.sun import sunrise_local_minutes


def hhmm(m: float | None) -> str:
    assert m is not None
    return f"{int(m) // 60:02d}:{int(m) % 60:02d}"


def test_sunrise_matches_published_times() -> None:
    # NOAA solar calculator: DFW 2026-12-15 07:23 CST; Central Park 2026-06-21 05:25 EDT = 04:25 EST
    assert hhmm(sunrise_local_minutes(date(2026, 12, 15), 32.8968, -97.0380, -360)) in {
        "07:22",
        "07:23",
        "07:24",
    }
    assert hhmm(sunrise_local_minutes(date(2026, 6, 21), 40.7789, -73.9692, -300)) in {
        "04:24",
        "04:25",
        "04:26",
    }
    assert sunrise_local_minutes(date(2026, 12, 21), 71.29, -156.79, -540) is None  # polar night


def test_typical_time_bands_and_before_sunrise() -> None:
    times = ["03:10", "15:00", "15:20", "15:40", "16:00", "14:00", "16:30", "15:10", "14:50"]
    times.append("17:00")
    t = typical_high_time(times, 12, sunrise_min=7 * 60 + 20)
    assert t.days == 10
    assert t.before_sunrise_percent == 10  # 03:10, a front passing at night
    assert t.range80_local is not None
    assert t.range_local is not None
    assert t.range80_local[0] <= t.range_local[0] <= t.range_local[1] <= t.range80_local[1]
    assert typical_high_time(times, 12).before_sunrise_percent is None


def test_daytime_window_follows_the_station_offset() -> None:
    cst = timedelta(hours=-6)
    short = daytime_match(["15:00"] * 29, cst)
    assert (short.days, short.percent, short.window_local) == (29, None, ("06:00", "18:00"))
    m = daytime_match(["15:00"] * 27 + ["02:00", "23:30", "18:00"], cst)
    assert (m.days, m.percent) == (30, 93)  # 18:00 is the window's end: inside
    assert daytime_match([], timedelta(hours=-8)).window_local == ("04:00", "16:00")


def test_within_two_degrees() -> None:
    pairs = [(70.0, 70, "cli")] * 8 + [(73.0, 70, "cli"), (66.0, 70, "acis")]
    assert score(pairs).within2 == 80
    assert score(pairs[:5]).within2 is None  # below MIN_DAYS


SNOW = """000
CDUS44 KFWD 080633
CLIDFW

CLIMATE REPORT
NATIONAL WEATHER SERVICE FORT WORTH TX
1233 AM CST MON DEC 08 2026

...THE DALLAS/FORT WORTH CLIMATE SUMMARY FOR DECEMBER 7 2026...

SNOWFALL (IN)
  YESTERDAY        T              0.0  2001   0.0   MM        0.0
  MONTH TO DATE    0.4                       0.0    0.0      0.0
  SNOW DEPTH       2

DEGREE DAYS
"""


def test_cli_snow_depth() -> None:
    c = parse_cli(SNOW)
    assert (c.snow_trace, c.snow_mtd_in is not None, c.snow_depth_in) == (True, True, 2)
    assert parse_cli(SNOW.replace("DEPTH       2", "DEPTH       T")).snow_depth_trace
    assert parse_cli(SNOW.replace("DEPTH       2", "DEPTH       MM")).snow_depth_in is None


def test_migration_0018_reads_the_depth() -> None:
    path = Path(edgefront_core.__file__).parent / "migrations" / "versions" / "0018_snow_depth.py"
    spec = importlib.util.spec_from_file_location("m0018", path)
    assert spec is not None
    assert spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    assert mod.depth(SNOW) == (2, False)
    assert mod.depth(SNOW.replace("DEPTH       2", "DEPTH       T")) == (None, True)
    assert mod.depth("no table") == (None, False)
