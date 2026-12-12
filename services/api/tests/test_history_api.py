"""v4 Part C: the History tab's day (Premium, internal) and its free part (CLI high and low)."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine
from sqlalchemy.orm import Session, sessionmaker

from edgefront_api.main import create_app
from edgefront_core.db import session_scope
from edgefront_core.hf_store import HfReading, upsert_readings
from edgefront_core.models import (
    CliProduct,
    DsmProduct,
    ForecastDaily,
    MetarReport,
    NbmPercentile,
)
from edgefront_core.registry import load_registry
from edgefront_core.seed import seed
from edgefront_core.settings import Settings

TOKEN = "hist-token"  # noqa: S105 - test value
H = {"X-Internal-Token": TOKEN}
NOW = datetime(2026, 12, 12, 15, 0, tzinfo=UTC)
CFG = Settings(_env_file=None, app_env="test", internal_api_token=TOKEN)
DAY = "2026-12-10"  # KDFW climate day: 2026-12-10 06:00Z → 2026-12-11 06:00Z


def z(d: int, h: int, m: int = 0) -> datetime:
    return datetime(2026, 12, d, h, m, tzinfo=UTC)


def _metar(at: datetime, c: str, kind: str = "METAR") -> MetarReport:
    raw = f"{kind} KDFW {at:%d%H%M}Z 18008KT 10SM CLR"
    return MetarReport(
        station_id="KDFW", report_type=kind, observed_at=at, raw_text=raw,
        raw_hash=raw.ljust(64, "0")[:64], temp_c=Decimal(c), temp_precision="tenths",
        dewpt_c=Decimal("5.0"), wind_dir_deg=180, wind_kt=8, sky=[], source="test",
        fetched_at=at,
    )  # fmt: skip


def _cli(issued: datetime, kind: str, hi: int, pid: str) -> CliProduct:
    return CliProduct(
        station_id="KDFW", product_id=pid, issuer="KFWD", issued_at=issued,
        climate_date=date(2026, 12, 10), report_kind=kind, max_temp_f=hi, max_time_local="14:41",
        min_temp_f=40, min_time_local="06:58", raw_text=f"CLIDFW {kind} {hi}",
        raw_hash=pid.ljust(64, "0"), source="nws_api", fetched_at=issued,
    )  # fmt: skip


def _fd(source: str, issued: datetime, value: float, kind: str = "high") -> ForecastDaily:
    return ForecastDaily(
        station_id="KDFW", source=source, issued_at=issued, target_date=date(2026, 12, 10),
        kind=kind, value_f=value, steps=1, lead_days=0, created_at=issued,
    )  # fmt: skip


def _nbp() -> NbmPercentile:
    return NbmPercentile(
        station_id="KDFW", cycle_time=z(9, 13), valid_end=z(11, 0), kind="max", fhr=35,
        mean_f=62, sd_f=3, p10_f=58, p25_f=60, p50_f=62, p75_f=64, p90_f=66, fetched_at=z(9, 15),
    )  # fmt: skip


def _hf(at: datetime, c: str, dd: str = "V") -> HfReading:
    return HfReading(
        "KDFW", at, received_at=at + timedelta(minutes=2), temp_c=Decimal(c),
        temp_precision="tenths_c", dewpt_c=Decimal(5), wind_dir_deg=180, wind_kt=9, gust_kt=None,
        altim_inhg=Decimal("30.01"), vis_mi=Decimal(10), precip_in=Decimal(0),
        qc={"temperature": {"dd": dd, "qca": 1, "qcr": 0 if dd == "V" else 16}},
    )  # fmt: skip


@pytest.fixture
def loaded(engine: Engine, session_factory: sessionmaker[Session]) -> Engine:
    with session_scope(session_factory) as s:
        seed(s, load_registry())
    with session_scope(session_factory) as s:
        temps = {6: "8.0", 12: "10.0", 18: "15.0", 20: "16.1", 23: "14.0"}
        for h in range(6, 30):
            at = z(10, 6, 53) + timedelta(hours=h - 6)
            s.add(_metar(at, temps.get(h, "9.0")))
        s.add(_metar(z(10, 21, 10), "17.0", "SPECI"))  # SPECIs are not the hourly METAR
        s.add(_metar(z(9, 23, 53), "30.0"))  # the day before: not in this day
        s.add_all([
            _cli(z(10, 22, 30), "preliminary", 60, "cli-a"),
            _cli(z(11, 7, 10), "final", 62, "cli-b"),
            DsmProduct(
                station_id="KDFW", product_id="dsm-a", source="iem", issuer="KZFW",
                issued_at=z(11, 6, 16), climate_date=date(2026, 12, 10), report_kind="final",
                issue_key="FINAL", max_temp_f=62, raw_text="DSM DFW", raw_hash="d".ljust(64, "0"),
                fetched_at=z(11, 6, 20),
            ),
            _fd("nws", z(10, 3), 61.5, "high"),
            _fd("nws", z(10, 9), 70.0, "high"),
            _fd("nbm", z(9, 1), 58.0, "high"),
            _fd("nbm", z(9, 13), 63.4, "high"),
            _fd("nws", z(10, 3), 39.0, "low"),
            _nbp(),
        ])  # fmt: skip
        hf = [
            _hf(z(10, 20, 40), "16.7"),
            _hf(z(10, 20, 45), "30.0", dd="Q"),
            _hf(z(10, 21), "16.0"),
        ]
        upsert_readings(
            s,
            hf,
            source_file="hfmetar.x.gz", file_modified_at=NOW, fetched_at=NOW, now=NOW,
        )  # fmt: skip
    return engine


def client(engine: Engine) -> TestClient:
    return TestClient(create_app(engine, now=lambda: NOW, settings=CFG))


def premium(engine: Engine, sid: str = "KDFW", day: str = DAY) -> dict[str, Any]:
    r = client(engine).get(f"/api/v1/internal/stations/{sid}/history?date={day}", headers=H)
    assert r.status_code == 200, r.text
    body: dict[str, Any] = r.json()
    return body


def test_history_day(loaded: Engine) -> None:
    b = premium(loaded)
    assert b["day_start"] == "2026-12-10T06:00:00Z"
    assert b["day_end"] == "2026-12-11T06:00:00Z"
    assert b["is_today"] is False
    cli = b["cli"]
    assert (cli["max_f"], cli["covers"]["kind"], cli["max_time_local"]) == (62, "final", "14:41")
    assert [(p["product"], p["kind"]) for p in b["products"]] == [
        ("CLI", "final"), ("CLI", "preliminary"), ("DSM", "final"),
    ]  # fmt: skip
    assert b["products"][0]["raw_text"] == "CLIDFW final 62"
    assert len(b["metars"]) == 25  # 24 hourly + 1 SPECI, nothing from the day before
    hm = b["highest_metar"]
    assert hm["observed_at"] == "2026-12-10T20:53:00Z"
    assert hm["report_type"] == "METAR"
    assert hm["temp"]["f_rounded"] == 61  # 16.1 °C = 60.98 °F
    h5 = b["highest_five_minute"]
    assert (h5["value_c"], h5["observed_at"]) == (16.7, "2026-12-10T20:40:00Z")  # QC spike left out
    assert b["five_minute"] == "ok"
    pts = b["readings"]
    assert [p["qc_failed"] for p in pts] == [False, True, False]
    assert pts[1]["temp"] is None
    fc = {f["source"]: f for f in b["forecasts"]}
    assert set(fc) == {"nws", "nbm"}
    assert fc["nws"]["value_f"] == 62  # 61.5 rounds up; the 09Z one came after the day began
    assert fc["nws"]["issued_at"] == "2026-12-10T03:00:00Z"
    assert fc["nbm"]["value_f"] == 63  # the later of the two runs before the day
    assert [f["source"] for f in b["forecasts"]] == ["nws", "nbm"]
    nbm = b["nbm"]
    assert nbm["cycle_time"] == "2026-12-09T13:00:00Z"
    assert nbm["percent"] > 0
    r = b["retention"]
    assert (r["metar"], r["cli_dsm"], r["five_minute_days"], r["forecast_days"]) == (
        "forever", "forever", 7, 120,
    )  # fmt: skip
    assert r["collecting_since"] == "2026-12-09"


def test_history_without_data(loaded: Engine) -> None:
    old = premium(loaded, day="2026-12-01")
    assert old["five_minute"] == "not_kept"
    assert old["readings"] == []
    assert old["highest_metar"] is None
    assert old["cli"]["status"] == "not_issued_yet"
    assert old["forecasts"] == []
    assert old["nbm"] is None
    assert premium(loaded, sid="KNYC", day="2026-12-11")["five_minute"] == "not_in_feed"
    assert premium(loaded, day="2026-12-11")["five_minute"] == "none"


def test_history_today_is_partial(loaded: Engine) -> None:
    b = premium(loaded, day="2026-12-12")
    assert b["is_today"] is True
    assert b["cli"]["day"] == "today"


def test_history_validation_and_token(loaded: Engine) -> None:
    c = client(loaded)
    base = "/api/v1/internal/stations/KDFW/history"
    assert c.get(f"{base}?date={DAY}").status_code == 403
    assert c.get(f"{base}?date=2026-12-13", headers=H).status_code == 422  # future
    assert c.get(f"{base}?date=2025-12-31", headers=H).status_code == 422  # before collecting
    assert c.get(f"{base}?date=12/10/2026", headers=H).status_code == 422
    assert c.get(f"{base}?date=2026-02-30", headers=H).status_code == 422
    assert c.get(f"{base}", headers=H).status_code == 422
    assert c.get(f"/api/v1/internal/stations/KZZZ/history?date={DAY}", headers=H).status_code == 404


def test_history_free(loaded: Engine) -> None:
    r = client(loaded).get(f"/api/v1/stations/KDFW/history-free?date={DAY}")
    assert r.status_code == 200, r.text
    b = r.json()
    assert set(b) == {"station_id", "date", "is_today", "tz", "cli"}
    assert (b["cli"]["max_f"], b["cli"]["min_f"]) == (62, 40)
    assert b["cli"]["raw_text"] is None  # the product text stays Premium
    text = r.text
    for m in ("readings", "metars", "forecasts", "highest_five_minute", "DSM DFW"):
        assert m not in text
    assert (
        client(loaded).get("/api/v1/stations/KDFW/history-free?date=2027-01-01").status_code == 422
    )
