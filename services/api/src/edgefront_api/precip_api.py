"""v3 Phase 15 (Premium, internal route): rain and snow today and month to date."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from edgefront_api import schemas as s
from edgefront_api import services
from edgefront_core.climate import climate_date, climate_day_bounds, effective_reports
from edgefront_core.models import ClimateNormal, CliProduct, MetarReport, Station
from edgefront_core.precip import (
    TRACE_RULE,
    Amount,
    HourlyGroup,
    month_to_date,
    today_so_far,
)
from edgefront_core.timeutil import as_utc


def _amt(a: Amount) -> s.AmountOut:
    return s.AmountOut(
        inches=None if a.inches is None else float(a.inches), trace=a.trace, shown=a.shown
    )


def _cli_precip(c: CliProduct) -> Amount:
    """The CLI's daily amount: T is 0 with the flag; MM (missing) stays missing."""
    if c.precip_trace:
        return Amount(Decimal(0), True)
    return Amount(c.precip_in)


def _cli_day(c: CliProduct) -> s.CliDayOut:
    snow = None
    if c.snow_in is not None or c.snow_trace:
        snow = _amt(Amount(c.snow_in, c.snow_trace))
    return s.CliDayOut(
        date=c.climate_date,
        kind=c.report_kind,
        issued_at=as_utc(c.issued_at),
        precip=_amt(
            Amount(
                c.precip_in if c.precip_in is not None or not c.precip_trace else Decimal(0),
                c.precip_trace,
            )
        ),
        snow=snow,
    )


def _depth(c: CliProduct) -> s.AmountOut | None:
    if c.snow_depth_trace:
        return s.AmountOut(inches=0, trace=True, shown="T")
    if c.snow_depth_in is None:
        return None
    return s.AmountOut(inches=c.snow_depth_in, trace=False, shown=str(c.snow_depth_in))


def _days(
    month_start: date,
    today: date,
    finals: dict[date, CliProduct],
    latest: dict[date, CliProduct],
    today_metar: s.AmountOut,
) -> list[s.PrecipDayOut]:
    out = []
    d = month_start
    while d <= today:
        c = finals.get(d) or latest.get(d)
        if d == today:
            precip = today_metar  # so far, from the hourly groups
        elif c is not None:
            precip = _cli_day(c).precip
        else:
            precip = s.AmountOut(inches=None, trace=False, shown="missing")
        out.append(
            s.PrecipDayOut(
                date=d,
                precip=precip,
                final=d in finals and d != today,
                snow=None if c is None else _cli_day(c).snow,
                snow_depth=None if c is None else _depth(c),
            )
        )
        d += timedelta(days=1)
    return out


def _normal(session: Session, st: Station, today: date) -> s.PrecipNormalOut | None:
    rows = session.execute(
        select(ClimateNormal.day, ClimateNormal.precip_in).where(
            ClimateNormal.station_id == st.id, ClimateNormal.month == today.month
        )
    ).all()
    vals = {d: v for d, v in rows if v is not None}
    if not vals:
        return None
    return s.PrecipNormalOut(
        to_date_in=round(float(sum(v for d, v in vals.items() if d <= today.day)), 2),
        month_in=round(float(sum(vals.values())), 2),
        source="NCEI 1991–2020 daily normals (RCC-ACIS)",  # noqa: RUF001
    )


def precip(session: Session, st: Station, now: datetime) -> s.PrecipResponse:
    basis = services.basis(st)
    today = climate_date(now, st.tz, basis)
    start, _ = climate_day_bounds(today, st.tz, basis)
    rows = session.scalars(
        select(MetarReport)
        .where(
            MetarReport.station_id == st.id, MetarReport.observed_at >= start - timedelta(hours=1)
        )
        .order_by(MetarReport.observed_at, MetarReport.id)
    ).all()
    groups = [
        HourlyGroup(
            as_utc(r.observed_at), r.report_type, r.precip_1h_in, r.precip_1h_trace,
            " PNO" in f" {r.raw_text}",
        )
        for r in effective_reports(rows)  # a corrected report replaces the original
    ]  # fmt: skip
    t = today_so_far(groups, start, now)
    month_start = today.replace(day=1)
    clis = session.scalars(
        select(CliProduct)
        .where(
            CliProduct.station_id == st.id,
            CliProduct.climate_date >= min(month_start, today - timedelta(days=1)),
        )
        .order_by(CliProduct.issued_at)
    ).all()
    finals: dict[date, CliProduct] = {}
    latest: dict[date, CliProduct] = {}
    for c in clis:  # oldest first: later issues win
        if c.climate_date is None:
            continue
        latest[c.climate_date] = c
        if c.report_kind == "final":
            finals[c.climate_date] = c
    mtd = month_to_date(
        {
            d: Amount(
                c.precip_in if c.precip_in is not None or not c.precip_trace else Decimal(0),
                c.precip_trace,
            )
            for d, c in finals.items()
        },
        {d: Amount(c.precip_mtd_in, c.precip_mtd_trace) for d, c in finals.items()},
        today,
    )
    # snowfall month to date: the newest CLI of this month that has a snowfall table (an
    # intraday report may have none)
    snow_mtd = None
    for c in sorted(latest.values(), key=lambda c: c.issued_at, reverse=True):
        in_month = c.climate_date is not None and c.climate_date >= month_start
        if in_month and (c.snow_mtd_in is not None or c.snow_mtd_trace):
            snow_mtd = _amt(Amount(c.snow_mtd_in, c.snow_mtd_trace))
            break
    yesterday = finals.get(today - timedelta(days=1))
    today_metar = s.PrecipTodayOut(
        amount=_amt(t.amount),
        reports=t.reports,
        with_group=t.with_group,
        last_at=t.last_at,
        source=(
            "Hourly METAR precipitation groups (routine reports); the official daily total is "
            "the NWS climate report's."
        ),
    )
    month = s.MonthToDateOut(
        through=mtd.through,
        ours=_amt(mtd.ours),
        days_counted=mtd.days_counted,
        days_missing=mtd.days_missing,
        cli=_amt(mtd.cli) if mtd.cli else None,
        matches=mtd.matches,
    )
    return s.PrecipResponse(
        generated_at=now,
        station_id=st.id,
        climate_date=today,
        today_metar=today_metar,
        today_cli=_cli_day(latest[today]) if today in latest else None,
        yesterday_cli=_cli_day(yesterday) if yesterday else None,
        month_precip=month,
        month_snow_cli=snow_mtd,
        trace_rule=TRACE_RULE,
        days=_days(month_start, today, finals, latest, today_metar.amount),
        normal=_normal(session, st, today),
    )
