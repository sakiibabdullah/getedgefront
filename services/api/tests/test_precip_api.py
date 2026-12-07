"""v3 Phase 15: /internal/stations/{id}/precip (rain and snow today and month to date)."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine
from sqlalchemy.orm import Session, sessionmaker

from edgefront_api.main import create_app
from edgefront_core.db import session_scope
from edgefront_core.models import ClimateNormal, CliProduct, MetarReport
from edgefront_core.registry import load_registry
from edgefront_core.seed import seed
from edgefront_core.settings import Settings

TOKEN = "precip-test-token"  # noqa: S105 - test value
H = {"X-Internal-Token": TOKEN}
CFG = Settings(_env_file=None, app_env="test", internal_api_token=TOKEN)
NOW = datetime(2026, 12, 5, 18, 0, tzinfo=UTC)  # noon CST, Dec 5
URL = "/api/v1/internal/stations/KDFW/precip"


def metar(s: Session, at: datetime, kind: str, p: str | None, trace: bool = False) -> None:
    rmk = "" if p is None else f" P{p}"
    s.add(
        MetarReport(
            station_id="KDFW",
            report_type=kind,
            observed_at=at,
            raw_text=f"{kind} KDFW {at:%d%H%M}Z 18008KT 10SM RA OVC010 10/09 A3000 RMK AO2{rmk}",
            raw_hash=f"{kind}{at}",
            temp_c=Decimal(10),
            temp_precision="whole",
            precip_1h_in=None if p is None else Decimal(int(p)) / 100,
            precip_1h_trace=trace,
            source="t",
            fetched_at=at,
        )
    )


def cli(
    s: Session,
    d: date,
    kind: str,
    precip: str | None,
    ptrace: bool,
    mtd: str | None,
    snow_mtd: str | None = None,
    snow_trace: bool = False,
    depth: int | None = None,
) -> None:
    at = datetime.combine(d + timedelta(days=1), datetime.min.time(), tzinfo=UTC) + timedelta(
        hours=7
    )
    if kind == "preliminary":
        at = datetime.combine(d, datetime.min.time(), tzinfo=UTC) + timedelta(hours=16)
    s.add(
        CliProduct(
            product_id=f"{d}{kind}",
            station_id="KDFW",
            issued_at=at,
            climate_date=d,
            report_kind=kind,
            precip_in=None if precip is None else Decimal(precip),
            precip_trace=ptrace,
            precip_mtd_in=None if mtd is None else Decimal(mtd),
            snow_mtd_in=None if snow_mtd is None else Decimal(snow_mtd),
            snow_mtd_trace=snow_trace,
            snow_depth_in=depth,
            raw_text="x",
            raw_hash=f"{d}{kind}",
            source="s",
            fetched_at=at,
        )
    )


@pytest.fixture
def loaded(engine: Engine, session_factory: sessionmaker[Session]) -> Engine:
    with session_scope(session_factory) as s:
        seed(s, load_registry())
        start = datetime(2026, 12, 5, 6, tzinfo=UTC)
        metar(s, start - timedelta(minutes=7), "METAR", "0050")  # yesterday (11:53 PM CST)
        metar(s, start + timedelta(minutes=53), "METAR", "0012")
        metar(s, start + timedelta(hours=1, minutes=20), "SPECI", "0008")  # skipped
        metar(s, start + timedelta(hours=1, minutes=53), "METAR", "0000", trace=True)
        metar(s, start + timedelta(hours=2, minutes=53), "METAR", "0003")
        metar(s, start + timedelta(hours=3, minutes=53), "METAR", None)
        for d, p, t, m in [
            (1, "0.10", False, "0.10"),
            (2, None, True, "0.10"),
            (3, "0.25", False, "0.35"),
            (4, "0.00", False, "0.35"),
        ]:
            cli(s, date(2026, 12, d), "final", p, t, m, "0.0", True, depth=0 if d == 4 else None)
        for day in range(1, 32):
            s.add(
                ClimateNormal(
                    station_id="KDFW", month=12, day=day, max_f=57, min_f=37,
                    precip_in=Decimal("0.10"), source_sid="x", updated_at=start,
                )
            )  # fmt: skip
        cli(s, date(2026, 12, 5), "preliminary", "0.15", False, "0.50")
    return engine


def test_precip_today_and_month(loaded: Engine) -> None:
    c = TestClient(create_app(loaded, now=lambda: NOW, settings=CFG))
    assert c.get(URL).status_code == 403
    b = c.get(URL, headers=H).json()
    assert b["climate_date"] == "2026-12-05"
    t = b["today_metar"]
    assert (t["amount"]["shown"], t["reports"], t["with_group"]) == ("0.15", 4, 3)
    assert b["today_cli"]["precip"]["shown"] == "0.15"
    assert (b["yesterday_cli"]["date"], b["yesterday_cli"]["precip"]["shown"]) == (
        "2026-12-04",
        "0.00",
    )
    m = b["month_precip"]
    assert (
        m["through"],
        m["ours"]["shown"],
        m["cli"]["shown"],
        m["matches"],
        m["days_missing"],
    ) == ("2026-12-04", "0.35", "0.35", True, [])
    assert b["month_snow_cli"]["shown"] == "T"
    assert "counts as 0" in b["trace_rule"]
    days = [(d["date"][-2:], d["precip"]["shown"], d["final"]) for d in b["days"]]
    assert days == [
        ("01", "0.10", True),
        ("02", "T", True),
        ("03", "0.25", True),
        ("04", "0.00", True),
        ("05", "0.15", False),  # today: so far, from the hourly groups
    ]
    assert b["days"][3]["snow_depth"]["shown"] == "0"
    assert b["days"][0]["snow_depth"] is None
    n = b["normal"]
    assert (n["to_date_in"], n["month_in"]) == (0.5, 3.1)
    assert "1991" in n["source"]
