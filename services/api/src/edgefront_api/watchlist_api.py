"""v4 Part A: the watchlist cards (owner 2026-12-12, design design/v4/Watchlist.dc.html).

One card per station a user watches (settlement or nearby), built from the services the station
page already uses, so a card never disagrees with its station page:
- now, high/low so far (this climate day) and the 30-minute change: `nearby_api` (METAR + 5-minute
  readings, B9 temperatures), the same as the Nearby section and the map;
- the NBM range: `forecast_api.nbm_ranges` (the Forecasts tab), its most likely range;
- rain today: `precip_api.precip` (the Rain & snow tab), hourly METAR groups, trace flagged;
- the upwind badge: `nearby_api.station_nearby`'s notice (core `upwind_notice`, Phase 12).
Nearby stations have no NBM, rain view or venues: those stay empty ("—" on the page).
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Literal, cast

from sqlalchemy import select
from sqlalchemy.orm import Session

from edgefront_api import forecast_api, nearby_api, precip_api, services
from edgefront_api import schemas as s
from edgefront_core.models import Station

SERIES = timedelta(hours=6)
STALE = timedelta(minutes=90)
VENUE_ORDER = {"kalshi": 0, "polymarket_us": 1, "polymarket": 2, "robinhood": 3}
SOURCE = (
    "METAR (NOAA Aviation Weather Center) and 5-minute ASOS (FAA ASOS via NOAA MADIS); NBM "
    "(NOAA); rain from hourly METAR groups"
)


def _nbm(session: Session, st: Station, now: datetime) -> s.WatchNbmOut | None:
    r = forecast_api.nbm_ranges(session, st, now)
    day = next((d for d in r.days if d.kind == "high"), None)
    if day is None or not day.chances:
        return None
    best = max(day.chances, key=lambda c: c.percent)
    return s.WatchNbmOut(
        date=day.date, lo=best.lo, hi=best.hi, percent=best.percent, cycle_time=day.cycle_time
    )


def _upwind(session: Session, st: Station, now: datetime) -> s.WatchUpwindOut | None:
    n = nearby_api.station_nearby(session, st, now).notice
    if n is None:
        return None
    # upwind_notice writes "<ID> dropped N° …" for a drop, "<ID>'s wind turned …" for a turn
    kind: Literal["drop", "turn"] = "drop" if f"{n.station_id} dropped " in n.text else "turn"
    return s.WatchUpwindOut(kind=kind, station_id=n.station_id, text=n.text)


def watch_cards(session: Session, ids: list[str], now: datetime) -> s.WatchlistResponse:
    found = {
        x.id: x
        for x in session.scalars(
            select(Station).where(Station.id.in_(ids), Station.role.in_(("settlement", "nearby")))
        )
    }
    days = {sid: nearby_api._day(st, now) for sid, st in found.items()}
    since = min([d[0] for d in days.values()] + [now - SERIES]) if found else now - SERIES
    pts = nearby_api.points_for(session, found, since, now) if found else {}
    venues = services._venues_by_station(session)
    cards: list[s.WatchCardOut] = []
    for sid in ids:
        st = found.get(sid)
        if st is None:
            continue
        p = pts.get(sid, [])
        start, end = days[sid]
        cur = p[-1] if p else None
        settlement = st.role == "settlement"
        rain = precip_api.precip(session, st, now).today_metar if settlement else None
        cards.append(
            s.WatchCardOut(
                station_id=sid,
                name=st.official_name if not settlement and st.official_name else st.name,
                city=st.city,
                state=st.state,
                tz=st.tz,
                role=cast(Literal["settlement", "nearby"], st.role),
                venues=sorted(
                    {v.venue for v in venues.get(sid, [])},
                    key=lambda v: VENUE_ORDER[v],
                ),
                latest=nearby_api._reading_out(cur, now) if cur else None,
                high_so_far=nearby_api._extreme(p, start, end, high=True),
                low_so_far=nearby_api._extreme(p, start, end, high=False),
                change_30=nearby_api._change_out(p),
                series=[
                    s.WatchPointOut(
                        observed_at=q.reading.observed_at,
                        f_exact=q.temp.f_exact,
                        source=cast(Literal["metar", "speci", "hfmetar"], q.reading.source),
                    )
                    for q in p
                    if q.reading.observed_at >= now - SERIES
                ],
                nbm=_nbm(session, st, now) if settlement else None,
                rain_today=rain.amount if rain else None,
                rain_last_at=rain.last_at if rain else None,
                upwind=_upwind(session, st, now) if settlement else None,
                updated_at=cur.reading.observed_at if cur else None,
                stale=cur is None or now - cur.reading.observed_at > STALE,
                source=SOURCE,
            )
        )
    return s.WatchlistResponse(generated_at=now, cards=cards)
