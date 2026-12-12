"""v4 Part C: the History tab (owner 2026-12-12, design design/v4/History.dc.html).

One past (or today's) climate day of a station: local standard time midnight to midnight (1-1 AM
clock time during DST), the CLI day. Everything comes from what we stored: METARs, CLI and DSM
(kept forever), 5-minute readings (kept FIVE_MIN_RETENTION_DAYS) and the forecast archive
(forecast_dailies, NBM percentiles; kept 120 days). A part we no longer have, or never had, is
empty with the reason; nothing is filled in.
"""

from __future__ import annotations

import math
from datetime import date, datetime, timedelta
from itertools import pairwise
from typing import Literal
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from edgefront_api import daily, services
from edgefront_api import schemas as s
from edgefront_api.forecast_api import NBM_CAVEAT, _label
from edgefront_api.premium import _extreme, _hf_temp, _in_feed
from edgefront_core.climate import (
    climate_date,
    climate_day_bounds,
    effective_reports,
    standard_offset,
)
from edgefront_core.forecast_archive import KEEP_DAYS as FORECAST_KEEP_DAYS
from edgefront_core.forecast_stats import nbm_period_date
from edgefront_core.hf_store import hf_day_summary, hf_rows, qc_failed
from edgefront_core.models import (
    CliProduct,
    DsmProduct,
    ForecastDaily,
    HfObservation,
    MetarReport,
    NbmPercentile,
    Station,
)
from edgefront_core.nbm_ranges import Percentiles, range_chances
from edgefront_core.settings import Settings
from edgefront_core.timeutil import as_utc

# forecasts in the table's order (the design's): the NWS first, then the models
ORDER = ("nws", "nbm", "hrrr", "gfs", "ecmwf", "nam", "lamp")


def nws_round(x: float) -> int:
    """NWS rounding (.5 up), as everywhere on the site."""
    return math.floor(x + 0.5)


def which(day: date, today: date) -> Literal["today", "yesterday", "earlier"]:
    return (
        "today" if day == today else "yesterday" if day == today - timedelta(days=1) else "earlier"
    )


def bounds(st: Station, day: date) -> tuple[datetime, datetime]:
    b = services.basis(st)
    return climate_day_bounds(day, st.tz, b)


def today_of(st: Station, now: datetime) -> date:
    return climate_date(now, st.tz, services.basis(st))


def _cli_row(session: Session, st: Station, day: date, now: datetime) -> s.DailySummaryRow:
    rows = list(
        session.scalars(
            select(CliProduct).where(CliProduct.station_id == st.id, CliProduct.climate_date == day)
        )
    )
    return daily._cli_row(st, day, which(day, today_of(st, now)), rows)


def history_free(session: Session, st: Station, day: date, now: datetime) -> s.HistoryFreeResponse:
    row = _cli_row(session, st, day, now)
    # free: the official high and low with their times; the product text stays Premium
    row = row.model_copy(update={"raw_text": None, "decode_errors": []})
    return s.HistoryFreeResponse(
        station_id=st.id, date=day, is_today=day == today_of(st, now), tz=st.tz, cli=row
    )


def _products(session: Session, st: Station, day: date) -> list[s.HistoryProductOut]:
    clis = session.scalars(
        select(CliProduct).where(CliProduct.station_id == st.id, CliProduct.climate_date == day)
    ).all()
    dsms = session.scalars(
        select(DsmProduct).where(DsmProduct.station_id == st.id, DsmProduct.climate_date == day)
    ).all()
    rows: list[tuple[Literal["CLI", "DSM"], CliProduct | DsmProduct]] = [
        *(("CLI", r) for r in clis),
        *(("DSM", r) for r in dsms),
    ]
    rows.sort(key=lambda x: (x[0], -as_utc(x[1].issued_at).timestamp(), -x[1].id))
    return [
        s.HistoryProductOut(
            product=name,
            kind=r.report_kind,
            issued_at=as_utc(r.issued_at),
            is_correction=r.is_correction,
            product_id=r.product_id,
            raw_text=r.raw_text,
        )
        for name, r in rows
    ]


def _forecasts(
    session: Session, st: Station, day: date, start: datetime
) -> list[s.HistoryForecastOut]:
    rows = session.scalars(
        select(ForecastDaily).where(
            ForecastDaily.station_id == st.id,
            ForecastDaily.target_date == day,
            ForecastDaily.kind == "high",
            ForecastDaily.issued_at < start,
        )
    ).all()
    last: dict[str, ForecastDaily] = {}
    for r in rows:
        if r.source not in last or as_utc(r.issued_at) > as_utc(last[r.source].issued_at):
            last[r.source] = r
    rank = {k: i for i, k in enumerate(ORDER)}
    return [
        s.HistoryForecastOut(
            source=r.source,
            label=_label(r.source),
            value_f=nws_round(r.value_f),
            issued_at=as_utc(r.issued_at),
        )
        for r in sorted(last.values(), key=lambda r: (rank.get(r.source, 99), r.source))
    ]


def _nbm(session: Session, st: Station, day: date, start: datetime) -> s.HistoryNbmOut | None:
    """The NBM daytime-max period for the day from the last cycle before the day began."""
    off = standard_offset(ZoneInfo(st.tz), start)
    rows = session.scalars(
        select(NbmPercentile)
        .where(
            NbmPercentile.station_id == st.id,
            NbmPercentile.kind == "max",
            NbmPercentile.cycle_time < start,
            NbmPercentile.cycle_time >= start - timedelta(days=3),
        )
        .order_by(NbmPercentile.cycle_time.desc())
    ).all()
    for r in rows:
        if nbm_period_date(as_utc(r.valid_end), r.kind, off) != day:
            continue
        q = (r.p10_f, r.p25_f, r.p50_f, r.p75_f, r.p90_f)
        if any(v is None for v in q) or not all(a <= b for a, b in pairwise(q)):  # type: ignore[operator]
            return None  # incomplete: no chances rather than made-up ones
        p10, p25, p50, p75, p90 = (int(v) for v in q)  # type: ignore[arg-type]
        chances = range_chances(Percentiles(p10, p25, p50, p75, p90, r.sd_f))
        if not chances:
            return None
        best = max(chances, key=lambda c: c.percent)
        return s.HistoryNbmOut(
            lo=best.lo,
            hi=best.hi,
            percent=best.percent,
            cycle_time=as_utc(r.cycle_time),
            caveat=NBM_CAVEAT,
        )
    return None


def _point(o: HfObservation, st: Station) -> s.HistoryPointOut:
    at = as_utc(o.observed_at)
    bad = qc_failed(o.qc)
    return s.HistoryPointOut(
        observed_at=at,
        temp=None if bad else _hf_temp(o.temp_c, o.temp_precision, at, st),
        temp_c=float(o.temp_c) if o.temp_c is not None else None,
        qc_failed=bad,
        dewpt_c=float(o.dewpt_c) if o.dewpt_c is not None else None,
        wind_dir_deg=o.wind_dir_deg,
        wind_kt=o.wind_kt,
        gust_kt=o.gust_kt,
        raw_message=o.raw_message,
    )


def collecting_since(session: Session, st: Station) -> date | None:
    first = session.scalar(
        select(func.min(MetarReport.observed_at)).where(MetarReport.station_id == st.id)
    )
    return climate_date(as_utc(first), st.tz, services.basis(st)) if first else None


def history(
    session: Session, st: Station, day: date, now: datetime, cfg: Settings
) -> s.HistoryResponse:
    start, end = bounds(st, day)
    stop = min(end, now)
    native = services._unit(st)
    reps = [r for r in services._reports(session, [st.id], start) if r.observed_at < stop]
    eff = {r.id for r in effective_reports(reps)}
    routine = [r for r in reps if r.id in eff and r.report_type == "METAR" and r.temp_c is not None]
    top = max(routine, key=lambda r: (r.temp_c, -r.observed_at.timestamp()), default=None)
    rows = hf_rows(session, st.id, start, stop)
    kept_from = now - timedelta(days=cfg.five_min_retention_days)
    if rows:
        five: Literal["ok", "not_kept", "not_in_feed", "none"] = "ok"
    elif end <= kept_from:
        five = "not_kept"
    elif st.id not in _in_feed(session, [st.id]):
        five = "not_in_feed"  # KNYC, KBKF: no 5-minute data kept at all
    else:
        five = "none"
    summary = hf_day_summary(rows, start, stop)
    return s.HistoryResponse(
        generated_at=now,
        station_id=st.id,
        date=day,
        is_today=day == today_of(st, now),
        tz=st.tz,
        day_start=start,
        day_end=end,
        cli=_cli_row(session, st, day, now),
        products=_products(session, st, day),
        highest_metar=services.metar_brief(top, now, native) if top else None,
        highest_five_minute=_extreme(summary.high, st),
        five_minute=five,
        metars=[
            services.metar_out(r, now, superseded=r.id not in eff, native=native) for r in reps
        ],
        readings=[_point(r, st) for r in rows],
        forecasts=_forecasts(session, st, day, start),
        nbm=_nbm(session, st, day, start),
        retention=s.RetentionOut(
            five_minute_days=cfg.five_min_retention_days,
            forecast_days=FORECAST_KEEP_DAYS,
            collecting_since=collecting_since(session, st),
        ),
    )
