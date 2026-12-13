"""v3 Phase 12 C: nearby-station endpoints (internal, X-Internal-Token)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine
from sqlalchemy.orm import Session, sessionmaker

from edgefront_api.main import create_app
from edgefront_core.db import session_scope
from edgefront_core.hf_store import HfReading, upsert_readings
from edgefront_core.models import MetarReport, NearbyLink
from edgefront_core.registry import load_nearby, load_registry
from edgefront_core.seed import seed, seed_nearby
from edgefront_core.settings import Settings

TOKEN = "s3cret-token"  # noqa: S105 - test value
H = {"X-Internal-Token": TOKEN}
NOW = datetime(2026, 12, 4, 20, 2, tzinfo=UTC)


def _hf(sid: str, at: datetime, c: int, wind: int, kt: int, gust: int | None = None) -> HfReading:
    return HfReading(
        sid, at, received_at=at + timedelta(minutes=2),
        temp_c=Decimal(c), temp_precision="whole_c", dewpt_c=Decimal(2),
        wind_dir_deg=wind, wind_kt=kt, gust_kt=gust, altim_inhg=Decimal("30.01"),
        vis_mi=Decimal(10), precip_in=Decimal(0), qc={"temperature": {"dd": "V"}},
    )  # fmt: skip


@pytest.fixture
def loaded(engine: Engine, session_factory: sessionmaker[Session]) -> Engine:
    with session_scope(session_factory) as s:
        seed(s, load_registry())
        seed_nearby(s, load_nearby())
        dto = s.get(NearbyLink, ("KDFW", "KDTO"))
        assert dto is not None
        brg = round(dto.bearing_deg)
    rows = []
    for k in range(0, 13):  # KDFW: every 5 min for an hour, wind straight from KDTO's direction
        rows.append(_hf("KDFW", NOW - timedelta(minutes=2 + 5 * k), 15, brg, 14))
    rows += [
        _hf("KDTO", NOW - timedelta(minutes=37), 21, 180, 8),  # 69.8 °F, wind from the south
        _hf("KDTO", NOW - timedelta(minutes=7), 16, 10, 22, 31),  # 60.8 °F: 9 °F lower, turned N
    ]
    with session_scope(session_factory) as s:
        upsert_readings(s, rows, source_file="f.gz", file_modified_at=NOW, fetched_at=NOW, now=NOW)
        s.add(MetarReport(
            station_id="KDAL", report_type="METAR", observed_at=NOW - timedelta(minutes=9),
            raw_text="METAR KDAL 041953Z 33010KT 10SM CLR 16/01 A3001 RMK AO2 T01610011",
            raw_hash="h1", temp_c=Decimal("16.1"), temp_precision="tenths", wind_dir_deg=330,
            wind_kt=10, source="t", fetched_at=NOW,
        ))  # fmt: skip
    return engine


def client(engine: Engine) -> TestClient:
    cfg = Settings(_env_file=None, app_env="test", internal_api_token=TOKEN)
    return TestClient(create_app(engine, now=lambda: NOW, settings=cfg))


def test_nearby_routes_need_the_internal_token(loaded: Engine) -> None:
    c = client(loaded)
    for p in (
        "/api/v1/internal/stations/KDFW/nearby",
        "/api/v1/internal/map/nearby?bbox=-98,32,-96,34",
    ):
        assert c.get(p).status_code == 403
        ok = c.get(p, headers=H)
        assert ok.status_code == 200, p
        assert ok.headers["Cache-Control"] == "private, no-store"


def test_station_nearby_upwind_first_with_notice(loaded: Engine) -> None:
    body = client(loaded).get("/api/v1/internal/stations/KDFW/nearby", headers=H).json()
    rows = body["stations"]
    assert rows[0]["station_id"] == "KDFW" and rows[0]["is_settlement"]  # noqa: PT018 - pinned
    assert body["order"]["basis"] == "wind"
    dto = next(r for r in rows if r["station_id"] == "KDTO")
    assert dto["upwind"] is True
    assert rows[1]["upwind"] is True  # upwind neighbours come right after the pinned row
    assert dto["latest"]["source"] == "hfmetar"
    assert dto["latest"]["temp"]["f_rounded"] == 61
    assert dto["change_30"]["f"] == pytest.approx(-9.0)
    assert dto["change_30"]["minutes"] == 30
    assert body["notice"]["station_id"] == "KDTO"
    assert body["notice"]["text"].startswith(
        "KDTO dropped 9° in 30 min with the wind turning north"
    )
    assert "upwind of KDFW" in body["notice"]["text"]
    dal = next(r for r in rows if r["station_id"] == "KDAL")
    assert dal["also_settlement"] is True
    assert dal["latest"]["source"] == "metar"
    assert dal["change_30"] is None  # one reading: nothing 20-40 min earlier
    silent = [r for r in rows if not r["is_settlement"] and r["latest"] is None]
    assert silent, "neighbours without data are listed, never filled"
    assert all(r["no_recent_reading"] and r["change_30"] is None for r in silent)
    assert all(r["high_so_far"] is None for r in silent)


def test_map_nearby_by_bbox_only(loaded: Engine) -> None:
    c = client(loaded)
    body = c.get("/api/v1/internal/map/nearby?bbox=-97.6,32.6,-96.6,33.4", headers=H).json()
    ids = {x["station_id"] for x in body["stations"]}
    assert "KDTO" in ids
    assert "KDAL" not in ids  # a settlement station: it has its own marker already
    assert all(-97.6 <= x["lon"] <= -96.6 and 32.6 <= x["lat"] <= 33.4 for x in body["stations"])
    assert c.get("/api/v1/internal/map/nearby?bbox=-130,20,-60,50", headers=H).status_code == 422
    assert c.get("/api/v1/internal/map/nearby?bbox=nonsense", headers=H).status_code == 422


def test_map_payload_carries_the_30_minute_change(loaded: Engine) -> None:
    body = client(loaded).get("/api/v1/internal/map", headers=H).json()
    dfw = next(x for x in body["stations"] if x["station_id"] == "KDFW")
    assert dfw["change_30"]["f"] == 0.0  # steady 15 °C
    assert len(body["stations"]) == 28  # neighbours never join the settlement map list


def test_status_counts_neighbours_reporting(
    loaded: Engine, session_factory: sessionmaker[Session]
) -> None:
    body = client(loaded).get("/api/v1/status").json()
    assert body["nearby"] == {"reporting_75m": 1, "total": 158}  # KDTO; KDAL is a settlement stn


# ---------------------------------------------------------------- v4 Part A: watchlist cards

WATCH_URL = "/api/v1/internal/watchlist"


def test_watchlist_needs_the_internal_token_and_valid_ids(loaded: Engine) -> None:
    c = client(loaded)
    assert c.get(f"{WATCH_URL}?ids=KDFW").status_code == 403
    ok = c.get(f"{WATCH_URL}?ids=KDFW", headers=H)
    assert ok.status_code == 200
    assert ok.headers["Cache-Control"] == "private, no-store"
    for bad in ("", "kdfw", "KDFW,", "KDFW;KDAL", ",".join(["KDFW"] * 13)):
        assert c.get(f"{WATCH_URL}?ids={bad}", headers=H).status_code == 422, bad


def test_watchlist_cards_in_order_from_the_station_services(loaded: Engine) -> None:
    body = client(loaded).get(f"{WATCH_URL}?ids=KDTO,KDFW,KZZZ,KDAL", headers=H).json()
    cards = body["cards"]
    assert [c["station_id"] for c in cards] == ["KDTO", "KDFW", "KDAL"]  # order kept, unknown out
    dto, dfw, dal = cards
    # a nearby station: readings, change, no NBM / rain / venues / upwind badge
    assert dto["role"] == "nearby"
    assert dto["latest"]["temp"]["f_rounded"] == 61
    assert dto["change_30"]["f_rounded"] == -9
    assert dto["nbm"] is None
    assert dto["rain_today"] is None
    assert dto["venues"] == []
    assert dto["upwind"] is None
    # the settlement station: KDTO is upwind and dropped 9 °F -> the Phase 12 notice, kind drop
    assert dfw["role"] == "settlement"
    assert dfw["venues"][0] == "kalshi"
    assert dfw["upwind"]["kind"] == "drop"
    assert dfw["upwind"]["station_id"] == "KDTO"
    assert dfw["upwind"]["text"].startswith("KDTO dropped 9° in 30 min")
    assert dfw["latest"]["source"] == "hfmetar"
    assert dfw["high_so_far"]["temp"]["f_rounded"] == 59
    assert dfw["stale"] is False
    assert len(dfw["series"]) == 13
    assert dfw["series"] == sorted(dfw["series"], key=lambda p: p["observed_at"])
    assert dfw["rain_today"] is not None  # the Rain tab's value (no groups yet: 0, trace False)
    # KDAL: one METAR 9 min old
    assert dal["latest"]["source"] == "metar"
    assert dal["updated_at"].startswith("2026-12-04T19:53")
    assert dal["change_30"] is None
    assert NOW.isoformat()[:13] in body["generated_at"]


# ---------------------------------------------------------------- v4.1: Nearby detail


def _metar(sid: str, at: datetime, body: str, rmk: str = "", kind: str = "METAR") -> MetarReport:
    raw = f"{kind} {sid} {at:%d%H%M}Z {body}" + (f" RMK AO2 {rmk}" if rmk else "")
    return MetarReport(
        station_id=sid, report_type=kind, observed_at=at, raw_text=raw, raw_hash=raw[:64],
        source="t", fetched_at=at,
    )  # fmt: skip


@pytest.fixture
def detailed(loaded: Engine, session_factory: sessionmaker[Session]) -> Engine:
    def t(h: int, m: int) -> datetime:
        return datetime(2026, 12, 4, h, m, tzinfo=UTC)

    with session_scope(session_factory) as s:
        s.add_all([
            _metar("KDAL", t(16, 53), "33010KT 10SM CLR 16/01 A3005"),
            _metar("KDAL", t(17, 53), "33010KT 10SM CLR 16/01 A3003"),
            _metar("KDAL", t(18, 53), "33012G24KT 10SM CLR 16/01 A3002"),
            _metar("KDAL", t(19, 12), "33012G24KT 8SM -RA CLR 16/01 A3001", kind="SPECI"),
            _metar("KDFW", t(17, 53), "31010KT 10SM CLR 15/02 A3001", "SLP165"),
            _metar("KDFW", t(18, 57), "31012G24KT 10SM CLR 15/02 A3001", "SLP165", kind="SPECI"),
            _metar("KDFW", t(19, 53), "31012G24KT 5SM -RA BR OVC009 15/02 A3001",
                   "PK WND 31030/1940 SLP163 P0003 T01500022 56014"),
        ])  # fmt: skip
    return loaded


def test_nearby_detail_fields(detailed: Engine) -> None:
    body = client(detailed).get("/api/v1/internal/stations/KDFW/nearby", headers=H).json()
    rows = {r["station_id"]: r for r in body["stations"]}
    d = rows["KDFW"]["detail"]
    assert d["report_type"] == "METAR"
    assert d["raw"].startswith("METAR KDFW 041953Z 31012G24KT")
    assert d["temp"]["precision"] == "tenths_c"
    assert d["temp"]["f_rounded"] == 59
    assert (d["dewpt_f"], d["dewpt_precision"], d["rh"]) == (36, "tenths", 42)
    assert (d["wind_dir_deg"], d["wind_kt"], d["gust_kt"], d["wind_variable"]) == (
        310,
        12,
        24,
        False,
    )
    assert d["peak_wind"] == {"dir_deg": 310, "kt": 30, "at": "2026-12-04T19:40:00Z"}
    assert d["vis_mi"] == 5.0
    assert d["weather"] == [{"code": "-RA", "text": "Light rain"}, {"code": "BR", "text": "Mist"}]
    assert d["clouds"] == {"cover": "OVC", "base_ft": 900, "kind": "ceiling"}
    assert (d["pressure_hpa"], d["pressure_source"]) == (1016.3, "slp")
    assert d["pressure_change_3h"] == {"hpa": -1.4, "source": "5appp", "since": None}
    assert (d["precip_1h_in"], d["precip_1h_trace"]) == (0.03, False)
    dal = rows["KDAL"]
    assert dal["detail"]["report_type"] == "METAR"  # the 19:53 METAR from the base fixture
    assert dal["detail"]["pressure_change_3h"]["source"] == "reports"
    assert dal["detail"]["pressure_change_3h"]["hpa"] == pytest.approx(-1.3)  # 1016.3 - 1017.6 hPa
    assert dal["detail"]["pressure_source"] == "altimeter"
    assert dal["vs_settlement"] == 2  # 61 vs 59
    assert rows["KDFW"]["vs_settlement"] is None
    assert rows["KDTO"]["detail"] is None  # 5-minute data only: no METAR to decode


def test_nearby_events_merged_and_per_station(detailed: Engine) -> None:
    body = client(detailed).get("/api/v1/internal/stations/KDFW/nearby", headers=H).json()
    ev = [(e["at"][11:16], e["station_ids"], e["text"]) for e in body["events"]]
    assert ("18:53", ["KDAL", "KDFW"], "Gusts above 20 kt started") in ev  # 4 min apart: merged
    assert ("19:12", ["KDAL"], "Light rain began") in ev
    assert ("19:53", ["KDAL"], "Rain stopped") in ev
    assert ("19:53", ["KDAL"], "Pressure falling, −1.3 hPa in 3 h") in ev  # noqa: RUF001
    assert ("19:53", ["KDFW"], "Light rain began") in ev
    assert ("19:53", ["KDFW"], "Clouds lowered to OVC 900 ft") in ev
    assert ("19:40", ["KDFW"], "Peak gust 30 kt from 310°") in ev
    assert [e["at"] for e in body["events"]] == sorted(
        (e["at"] for e in body["events"]), reverse=True
    )
    own = [
        e["text"] for e in next(r for r in body["stations"] if r["station_id"] == "KDAL")["events"]
    ]
    assert "Gusts above 20 kt started" in own
    dfw = next(r for r in body["stations"] if r["station_id"] == "KDFW")["events"]
    assert [e["at"] for e in dfw] == sorted((e["at"] for e in dfw), reverse=True)
    assert any(e["text"].startswith("Peak gust") for e in dfw)  # 19:40, between 19:53 and 18:57


def test_nearby_summary_and_series(detailed: Engine) -> None:
    body = client(detailed).get("/api/v1/internal/stations/KDFW/nearby", headers=H).json()
    sm = body["summary"]
    assert (sm["range_lo"], sm["range_hi"], sm["range_count"]) == (59, 61, 3)
    assert set(sm["warmest"]) == {"KDTO", "KDAL"}
    assert (sm["warmest_f"], sm["warmest_vs_settlement"]) == (61, 2)
    assert sm["upwind"] == ["KDTO"]
    assert sm["upwind_basis"] == "wind"
    assert sm["precip"] == [
        {"station_id": "KDFW", "text": "Light rain", "since": "2026-12-04T19:53:00Z"}
    ]
    series = {x["station_id"]: x for x in body["series"]}
    assert series["KDFW"]["source"] == "hfmetar"
    assert len(series["KDFW"]["points"]) == 13
    assert series["KDAL"]["source"] == "metar"
    assert [p["t"][11:16] for p in series["KDAL"]["points"]] == ["19:53"]  # METARs with a temp only
    assert all(series[k]["points"] == [] for k in series if k not in ("KDFW", "KDAL", "KDTO"))


def test_nearby_no_events(loaded: Engine) -> None:
    body = client(loaded).get("/api/v1/internal/stations/KDFW/nearby", headers=H).json()
    assert body["events"] == []
    assert body["summary"]["precip"] == []


def test_nearby_cache_sees_new_reports(
    loaded: Engine, session_factory: sessionmaker[Session]
) -> None:
    """CI regression: one database URL, the same stations and minute, new data in between (as
    when tests share a Postgres database). The 60 s cache must not answer with the old data."""
    c = client(loaded)
    first = c.get("/api/v1/internal/stations/KDFW/nearby", headers=H).json()
    assert next(r for r in first["stations"] if r["station_id"] == "KDFW")["detail"] is None
    with session_scope(session_factory) as s:
        s.add(_metar("KDFW", NOW - timedelta(minutes=9), "31012KT 5SM -RA OVC009 15/02 A3001"))
    again = c.get("/api/v1/internal/stations/KDFW/nearby", headers=H).json()
    dfw = next(r for r in again["stations"] if r["station_id"] == "KDFW")
    assert dfw["detail"]["weather"] == [{"code": "-RA", "text": "Light rain"}]
