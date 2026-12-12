"""v4 Part B: when a station's daily high usually happens (the Sun & sky timeline's band).

For each settlement station and calendar month, from the IEM ASOS archive (Iowa Environmental
Mesonet, mesonet.agron.iastate.edu, the same archive as our DSM fetch): the routine hourly
reports of the 10 past years, each year's window being the 15th of the month ±15 days. A day's
high time is the time of its highest reading in the station's climate day (local standard time,
the CLI day); the first one if the high repeats. Days with fewer than MIN_REPORTS hourly reports
are left out (a gap could hide the real high). The band is the hour range holding the middle 50%
of those times (25th to 75th percentile, widened to whole hours).

Run daily by the worker, but each station is only computed once a month (a station without a
row for this month, or with one computed in an earlier month). A station IEM can't serve keeps
its last row; with fewer than MIN_DAYS days nothing is stored and the band stays hidden.
History only: nothing here says when today's high will happen.
"""

from __future__ import annotations

import csv
import io
import logging
import time
from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from edgefront_core.climate import DayBasis, climate_date, climate_day_bounds
from edgefront_core.db import session_scope
from edgefront_core.http import get_with_retry
from edgefront_core.models import Station, UsualHighTime
from edgefront_core.source_health import record_failure, record_success
from edgefront_core.timeutil import as_utc

log = logging.getLogger("edgefront.usual_high")
SOURCE = "usual_high"
IEM_ASOS = "https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py"
YEARS = 10
HALF_WINDOW_DAYS = 15
MIN_REPORTS = 20  # routine hourly reports in a climate day for its high to count
MIN_DAYS = 100  # of ~310 possible: fewer and no band is stored
PAUSE_S = 1.0  # between IEM requests (polite)


def iem_station(sid: str) -> str:
    """IEM names US ASOS stations without the leading K (KDFW → DFW, KNYC → NYC)."""
    return sid[1:] if len(sid) == 4 and sid.startswith("K") else sid


def parse_iem_csv(text: str) -> list[tuple[datetime, float]]:
    """(observed UTC, °F) rows of an IEM `onlycomma` export; missing values are skipped."""
    out: list[tuple[datetime, float]] = []
    for row in csv.DictReader(io.StringIO(text)):
        v, t = row.get("tmpf", "M"), row.get("valid", "")
        if not t or v in ("M", "", None):
            continue
        try:
            out.append((datetime.strptime(t, "%Y-%m-%d %H:%M").replace(tzinfo=UTC), float(v)))
        except ValueError:
            continue
    return out


def high_minutes(
    obs: list[tuple[datetime, float]], tz: str, basis: DayBasis, keep: Callable[[date], bool]
) -> list[int]:
    """Minutes after the start of each kept climate day at which its high was reported."""
    days: dict[date, list[tuple[datetime, float]]] = defaultdict(list)
    for at, f in obs:
        days[climate_date(at, tz, basis)].append((at, f))
    out: list[int] = []
    for day, rows in sorted(days.items()):
        if not keep(day) or len(rows) < MIN_REPORTS:
            continue
        top = max(f for _, f in rows)
        first = min(at for at, f in rows if f == top)
        start, _ = climate_day_bounds(day, tz, basis)
        out.append(int((first - start).total_seconds() // 60))
    return out


def percentile(sorted_vals: list[int], q: float) -> float:
    """Linear interpolation between closest ranks (the usual 'type 7' percentile)."""
    k = (len(sorted_vals) - 1) * q
    lo = int(k)
    hi = min(lo + 1, len(sorted_vals) - 1)
    return sorted_vals[lo] + (sorted_vals[hi] - sorted_vals[lo]) * (k - lo)


def band(minutes: list[int]) -> tuple[int, int, int, int] | None:
    """(start, end, p25, p75) in minutes: the middle 50%, widened to whole hours."""
    if len(minutes) < MIN_DAYS:
        return None
    s = sorted(minutes)
    p25, p75 = percentile(s, 0.25), percentile(s, 0.75)
    start = int(p25 // 60) * 60
    end = min(1440, -(-int(p75) // 60) * 60)
    if end <= start:
        end = start + 60
    return start, end, round(p25), round(p75)


def windows(now: datetime) -> list[tuple[date, date]]:
    """The 15th of this month ±15 days, in each of the YEARS past years."""
    out = []
    for y in range(now.year - YEARS, now.year):
        mid = date(y, now.month, 15)
        out.append((mid - timedelta(days=HALF_WINDOW_DAYS), mid + timedelta(days=HALF_WINDOW_DAYS)))
    return out


def fetch(client: httpx.Client, sid: str, start: date, end: date) -> list[tuple[datetime, float]]:
    """Routine hourly reports (IEM report_type 3) from `start` to `end` inclusive, UTC; the day
    before is included so the first LST day is complete."""
    a, b = start - timedelta(days=1), end + timedelta(days=2)
    params = {
        "station": iem_station(sid), "data": "tmpf", "tz": "Etc/UTC", "format": "onlycomma",
        "latlon": "no", "missing": "M", "trace": "T", "direct": "no", "report_type": "3",
        "year1": str(a.year), "month1": str(a.month), "day1": str(a.day),
        "year2": str(b.year), "month2": str(b.month), "day2": str(b.day),
    }  # fmt: skip
    r = get_with_retry(client, IEM_ASOS, params=params)
    r.raise_for_status()
    return parse_iem_csv(r.text)


def _basis(st: Station) -> DayBasis:
    return "LOCAL" if st.day_basis == "LOCAL" else "LST"


def _between(a: date, b: date) -> Callable[[date], bool]:
    return lambda d: a <= d <= b


@dataclass
class UsualHighResult:
    computed: list[str] = field(default_factory=list)
    too_few: list[str] = field(default_factory=list)
    failed: dict[str, str] = field(default_factory=dict)


def due(s: Session, now: datetime) -> list[Station]:
    """Settlement stations without a row for this month computed this month."""
    done = {
        r.station_id
        for r in s.scalars(select(UsualHighTime).where(UsualHighTime.month == now.month))
        if (as_utc(r.computed_at).year, as_utc(r.computed_at).month) == (now.year, now.month)
    }
    q = select(Station).where(Station.active, Station.role == "settlement").order_by(Station.id)
    return [st for st in s.scalars(q) if st.id not in done]


def run_usual_high(
    factory: sessionmaker[Session],
    client: httpx.Client,
    now: datetime,
    sleep: Callable[[float], None] = time.sleep,
) -> UsualHighResult:
    res = UsualHighResult()
    with session_scope(factory) as s:
        todo = [(st.id, st.tz, _basis(st)) for st in due(s, now)]
    if not todo:
        return res
    wins = windows(now)
    for sid, tz, basis in todo:
        try:
            minutes: list[int] = []
            for start, end in wins:
                obs = fetch(client, sid, start, end)
                minutes += high_minutes(obs, tz, basis, _between(start, end))
                sleep(PAUSE_S)
        except Exception as exc:  # keep the previous row; try again tomorrow
            res.failed[sid] = f"{type(exc).__name__}: {exc}"[:200]
            log.warning("usual high failed", extra={"source": SOURCE, "station": sid})
            continue
        b = band(minutes)
        with session_scope(factory) as s:
            row = s.get(UsualHighTime, (sid, now.month))
            if b is None:
                res.too_few.append(sid)
                if row is not None:
                    s.delete(row)  # old and no longer supported by enough days: hide the band
                continue
            start_m, end_m, p25, p75 = b
            vals = {
                "start_minute": start_m, "end_minute": end_m, "p25_minute": p25,
                "p75_minute": p75, "days": len(minutes), "first_year": wins[0][1].year,
                "last_year": wins[-1][1].year, "computed_at": now,
            }  # fmt: skip
            if row is None:
                s.add(UsualHighTime(station_id=sid, month=now.month, **vals))
            else:
                for k, v in vals.items():
                    setattr(row, k, v)
        res.computed.append(sid)
    with session_scope(factory) as s:
        notes = f"computed {len(res.computed)}, too few days {len(res.too_few)}, failed {len(res.failed)}"  # noqa: E501
        if res.failed and not res.computed:
            record_failure(s, SOURCE, now, notes)
        else:
            record_success(s, SOURCE, now, notes=notes)
    return res
