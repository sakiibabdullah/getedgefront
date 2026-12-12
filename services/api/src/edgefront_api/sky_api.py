"""v4 Part B: the Sun & sky timeline (owner 2026-12-12, design design/v4/SunSky.dc.html).

Through the station's climate day (local standard time, the CLI day), hour by hour:
- the past: the sky of the last METAR/SPECI in the hour (its highest-coverage layer, as
  reported); an hour with no report is empty, never filled in;
- the future: NBM hourly sky cover and temperature from the newest NBM run that has this
  station (the model guidance chart's run, same display rounding);
- the usual time of the daily high (usual_high_times, 10 years of IEM ASOS reports).
Sun times are not here: the page computes them (NOAA equations, free).
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Literal, cast

from sqlalchemy import select
from sqlalchemy.orm import Session

from edgefront_api import schemas as s
from edgefront_api import services
from edgefront_api.model_guidance import _latest_rows, display_value
from edgefront_core.climate import climate_date, climate_day_bounds, effective_reports
from edgefront_core.model_catalog import BY_ID
from edgefront_core.models import ModelValue, Station, UsualHighTime
from edgefront_core.timeutil import as_utc
from edgefront_core.units import metar_temp_value

RANK = {"CLR": 0, "SKC": 0, "FEW": 1, "SCT": 2, "BKN": 3, "OVC": 4, "VV": 5}
Cover = Literal["CLR", "FEW", "SCT", "BKN", "OVC", "VV"]
SOURCE = "Sky: METAR (NOAA Aviation Weather Center) and NBM hourly (NOAA National Blend of Models)"
IEM = "IEM ASOS archive (Iowa Environmental Mesonet), routine hourly reports"


def group(layer: dict[str, object]) -> str:
    """The METAR group back from a stored layer: FEW025, BKN040CB, VV002, CLR."""
    cover = str(layer.get("cover"))
    if cover in ("CLR", "SKC"):
        return cover
    base = layer.get("base_ft")
    h = f"{int(base) // 100:03d}" if isinstance(base, int | float) else "///"
    kind = layer.get("type")
    return f"{cover}{h}{kind if isinstance(kind, str) else ''}"


def highest_cover(sky: object) -> tuple[Cover, str] | None:
    """The layer with the most coverage (the lowest one if two tie), as (cover, group)."""
    if not isinstance(sky, list):
        return None
    layers = [x for x in sky if isinstance(x, dict) and x.get("cover") in RANK]
    if not layers:
        return None
    top = max(layers, key=lambda x: (RANK[str(x["cover"])], -layers.index(x)))
    c = str(top["cover"])
    return cast(Cover, "CLR" if c == "SKC" else c), group(top)


def _cover_out(r: services.RV) -> s.SkyCoverOut | None:
    h = highest_cover(r.row.sky)
    if h is None:
        return None
    return s.SkyCoverOut(
        cover=h[0],
        group=h[1],
        observed_at=r.observed_at,
        report_type=cast(Literal["METAR", "SPECI"], r.report_type),
    )


def sky(session: Session, st: Station, now: datetime) -> s.SkyResponse:
    basis = services.basis(st)
    day = climate_date(now, st.tz, basis)
    start, end = climate_day_bounds(day, st.tz, basis)
    reps = [
        r
        for r in effective_reports(services._reports(session, [st.id], start))
        if start <= r.observed_at < end and r.observed_at <= now
    ]
    with_sky = [r for r in reps if highest_cover(r.row.sky) is not None]
    latest = _latest_rows(session, st, BY_ID["nbm"])
    nbm: dict[datetime, dict[str, float | None]] = {}
    cycle = None
    if latest is not None and latest[1] is not None and latest[1].status == "ok":
        run = latest[0]
        cycle = as_utc(run.cycle_time)
        for v in session.scalars(
            select(ModelValue).where(
                ModelValue.run_id == run.id,
                ModelValue.station_id == st.id,
                ModelValue.variable.in_(("cloud", "temp")),
                ModelValue.valid_time >= start,
                ModelValue.valid_time < end,
            )
        ):
            nbm.setdefault(as_utc(v.valid_time), {})[v.variable] = display_value(
                v.variable, v.value, v.category, "nbm"
            )
    hours: list[s.SkyHourOut] = []
    n = int((end - start).total_seconds() // 3600)
    for h in range(n):
        hs = start + timedelta(hours=h)
        he = hs + timedelta(hours=1)
        past = hs <= now
        last = (
            next((r for r in reversed(with_sky) if hs <= r.observed_at < he), None)
            if past
            else None
        )
        f = nbm.get(hs, {}) if not past else {}
        sky_v, temp_v = f.get("cloud"), f.get("temp")
        hours.append(
            s.SkyHourOut(
                start=hs,
                observed=_cover_out(last) if last else None,
                nbm_sky_pct=round(sky_v) if sky_v is not None else None,
                nbm_temp_f=round(temp_v) if temp_v is not None else None,
            )
        )
    rest = [
        (t, v["cloud"]) for t, v in sorted(nbm.items()) if t > now and v.get("cloud") is not None
    ]
    rest_out = None
    if rest:
        vals = [round(v) for _, v in rest if v is not None]
        peak = next(t for t, v in rest if v is not None and round(v) == max(vals))
        rest_out = s.NbmSkyRangeOut(min_pct=min(vals), max_pct=max(vals), peak_at=peak)
    unit = services._unit(st)
    temps = [
        s.SkyTempOut(
            observed_at=r.observed_at,
            temp=services._temp_out(
                metar_temp_value(r.temp_c, r.temp_precision, r.observed_at, native_unit=unit)
            ),
        )
        for r in reps
        if r.temp_c is not None
    ]
    uh = session.get(UsualHighTime, (st.id, day.month))
    return s.SkyResponse(
        generated_at=now,
        station_id=st.id,
        climate_day_start=start,
        climate_day_end=end,
        sky_now=_cover_out(with_sky[-1]) if with_sky else None,
        hours=hours,
        observed_temps=temps,
        nbm_rest_of_day=rest_out,
        nbm_cycle=cycle,
        usual_high=s.UsualHighOut(
            month=uh.month, start_minute=uh.start_minute, end_minute=uh.end_minute, days=uh.days,
            first_year=uh.first_year, last_year=uh.last_year, source=IEM,
        )
        if uh
        else None,
        source=SOURCE,
    )  # fmt: skip
