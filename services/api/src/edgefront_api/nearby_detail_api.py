"""v4.1 Nearby detail (owner 2026-12-13): the decoded latest METAR per station, the 6-hour series,
the "What changed" events and the summary tiles, added to the Premium nearby response.

Built on request from stored reports (METAR/SPECI kept forever, 5-minute readings 7 days); the
decoded reports and events are cached 60 s per station list. Nothing is stored and nothing is
filled in: a group a report doesn't carry is None.
"""

from __future__ import annotations

import time
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import TYPE_CHECKING, Literal, cast

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from edgefront_api import schemas as s
from edgefront_api import services
from edgefront_core.climate import effective_reports
from edgefront_core.models import MetarReport, Station
from edgefront_core.nearby_detail import (
    RULES,
    Event,
    Facts,
    ceiling,
    facts,
    has_precip,
    is_ceiling,
    merge,
    pressure_change,
    station_events,
    wx_words,
)
from edgefront_core.parsers.metar import MetarParseError
from edgefront_core.timeutil import as_utc
from edgefront_core.units import metar_temp_value

if TYPE_CHECKING:
    from edgefront_api.nearby_api import Point

SERIES_SPAN = timedelta(hours=6)
# events need the 3-hour window, the report before it, and 3 h before that for pressure
REPORTS_BACK = RULES.window + RULES.pressure_span + timedelta(minutes=30)
CACHE_S = 60.0


@dataclass
class Decoded:
    reports: dict[str, list[Facts]]
    events: dict[str, list[Event]]
    merged: list[Event]


_cache: dict[tuple[object, ...], tuple[float, Decoded]] = {}


def decoded(session: Session, ids: Sequence[str], now: datetime) -> Decoded:
    """Every station's decoded reports and events, cached 60 s. The key includes the newest
    stored report id and the count for these stations, so a new or corrected report (or another
    database's data at the same URL, as in CI) is never answered from the cache."""
    since = now - REPORTS_BACK
    window = (
        MetarReport.station_id.in_(list(ids)),
        MetarReport.observed_at >= since,
        MetarReport.observed_at <= now,
    )
    newest, count = session.execute(
        select(func.max(MetarReport.id), func.count(MetarReport.id)).where(*window)
    ).one()
    db = str(session.get_bind().engine.url)
    key = (db, tuple(sorted(ids)), now.replace(second=0, microsecond=0), newest, count)
    hit = _cache.get(key)
    if hit and time.monotonic() - hit[0] < CACHE_S:
        return hit[1]
    rows = session.scalars(
        select(MetarReport).where(*window).order_by(MetarReport.observed_at, MetarReport.id)
    ).all()
    by: dict[str, list[MetarReport]] = defaultdict(list)
    for r in rows:
        by[r.station_id].append(r)
    reports: dict[str, list[Facts]] = {}
    for sid, reps in by.items():
        out = []
        for r in effective_reports(reps):
            try:
                out.append(facts(sid, as_utc(r.observed_at), r.report_type, r.raw_text))
            except MetarParseError:
                continue  # an undecodable report adds nothing (its raw text stays stored)
        reports[sid] = out
    events = {sid: station_events(rs, now) for sid, rs in reports.items()}
    d = Decoded(reports, events, merge([e for ev in events.values() for e in ev]))
    for k in [k for k, v in _cache.items() if time.monotonic() - v[0] >= CACHE_S]:
        del _cache[k]
    _cache[key] = (time.monotonic(), d)
    return d


def event_out(e: Event) -> s.NearbyEventOut:
    return s.NearbyEventOut(
        at=e.at,
        station_ids=list(e.station_ids),
        kind=e.kind,
        text=e.text,
        report_type="SPECI" if e.report_type == "SPECI" else "METAR",
    )


def detail_out(st: Station, rs: list[Facts]) -> s.NearbyMetarDetailOut | None:
    if not rs:
        return None
    f = rs[-1]
    temp = None
    if f.temp_c is not None:
        temp = services._temp_out(
            metar_temp_value(
                f.temp_c, f.temp_precision, f.observed_at, native_unit=services._unit(st)
            )
        )
    c = ceiling(f.sky)
    p = f.pressure
    pc = pressure_change(rs[:-1], f)
    dew_exact = None if f.dewpt_c is None else round(float(f.dewpt_c * 9 / 5 + 32), 2)
    return s.NearbyMetarDetailOut(
        observed_at=f.observed_at,
        report_type="SPECI" if f.report_type == "SPECI" else "METAR",
        raw=f.raw,
        temp=temp,
        dewpt_f=f.dewpt_f,
        dewpt_f_exact=dew_exact,
        dewpt_precision=f.dewpt_precision,
        rh=f.rh,
        wind_dir_deg=f.wind_dir,
        wind_kt=f.wind_kt,
        gust_kt=f.gust_kt,
        wind_variable=f.wind_vrb,
        wind_var_from=f.wind_var_from,
        wind_var_to=f.wind_var_to,
        peak_wind=s.NearbyPeakWindOut(dir_deg=f.peak_dir, kt=f.peak_kt, at=f.peak_at)
        if f.peak_dir is not None and f.peak_kt is not None
        else None,
        vis_mi=float(f.vis_mi) if f.vis_mi is not None else None,
        weather=[s.NearbyWeatherOut(code=w, text=wx_words(w)) for w in f.wx],
        sky=[s.SkyLayerOut(cover=x.cover, base_ft=x.base_ft, type=x.cloud_type) for x in f.sky],
        clouds=s.NearbyCloudOut(
            cover=c.cover, base_ft=c.base_ft, kind="ceiling" if is_ceiling(c) else "lowest"
        )
        if c
        else None,
        pressure_hpa=float(p[0]) if p else None,
        pressure_source=p[1] if p else None,
        pressure_change_3h=s.NearbyPressureChangeOut(
            hpa=float(pc.hpa), source=pc.source, since=pc.since
        )
        if pc
        else None,
        precip_1h_in=float(f.precip_1h_in) if f.precip_1h_in is not None else None,
        precip_1h_trace=f.precip_1h_trace,
    )


def precip_now(sid: str, rs: list[Facts], now: datetime) -> s.NearbyPrecipNowOut | None:
    """Precipitation in the station's latest report (75 min), and since when (the first report
    of the run we have; None when the run started before our reports)."""
    if not rs or not has_precip(rs[-1].wx) or now - rs[-1].observed_at > timedelta(minutes=75):
        return None
    k = len(rs) - 1
    while k > 0 and has_precip(rs[k - 1].wx):
        k -= 1
    tok = next(w for w in rs[-1].wx if has_precip([w]))
    return s.NearbyPrecipNowOut(
        station_id=sid, text=wx_words(tok), since=rs[k].observed_at if k > 0 else None
    )


def series_out(
    ids: Sequence[str], pts: dict[str, list[Point]], now: datetime
) -> list[s.NearbySeriesOut]:
    """6 hours per station: 5-minute readings where we have them, else METAR/SPECI."""
    out = []
    for sid in ids:
        recent = [p for p in pts.get(sid, []) if now - p.reading.observed_at <= SERIES_SPAN]
        hf = [p for p in recent if p.reading.source == "hfmetar"]
        use = hf or recent
        out.append(
            s.NearbySeriesOut(
                station_id=sid,
                source="hfmetar" if hf else "metar",
                points=[
                    s.NearbySeriesPointOut(t=p.reading.observed_at, f=round(p.temp.f_exact, 2))
                    for p in use
                ],
            )
        )
    return out


def summary_out(
    rows: list[s.NearbyStationOut],
    basis: str,
    upwind: list[str],
    precip: list[s.NearbyPrecipNowOut],
) -> s.NearbySummaryOut:
    now_f = {
        r.station_id: r.latest.temp.f_rounded
        for r in rows
        if r.latest is not None and not r.no_recent_reading
    }
    home = next((r for r in rows if r.is_settlement), None)
    home_f = now_f.get(home.station_id) if home else None
    near = {k: v for k, v in now_f.items() if not (home and k == home.station_id)}
    top = max(near.values()) if near else None
    warmest = [k for k, v in near.items() if v == top]
    return s.NearbySummaryOut(
        range_lo=min(now_f.values()) if now_f else None,
        range_hi=max(now_f.values()) if now_f else None,
        range_count=len(now_f),
        warmest=warmest,
        warmest_f=top,
        warmest_vs_settlement=top - home_f if top is not None and home_f is not None else None,
        upwind=upwind,
        upwind_basis=cast(Literal["wind", "calm", "variable", "missing"], basis),
        precip=precip,
    )
