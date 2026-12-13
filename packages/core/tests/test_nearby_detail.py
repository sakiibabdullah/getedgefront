"""v4.1 Nearby detail: decoded report facts and the "What changed" rules (one test per rule)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest

from edgefront_core.nearby_detail import (
    FORBIDDEN,
    NO_EVENTS,
    RULES,
    Event,
    Layer,
    ceiling,
    facts,
    has_precip,
    merge,
    pressure_change,
    pressure_hpa,
    rh_magnus,
    station_events,
    wind_text,
    wx_words,
)

NOW = datetime(2026, 12, 13, 10, 5, tzinfo=UTC)


def at(h: int, m: int) -> datetime:
    return datetime(2026, 12, 13, h, m, tzinfo=UTC)


def rep(t: datetime, body: str, rmk: str = "", sid: str = "KFLL", kind: str = "METAR"):  # type: ignore[no-untyped-def]
    raw = f"{sid} {t:%d%H%M}Z {body}" + (f" RMK AO2 {rmk}" if rmk else "")
    return facts(sid, t, kind, raw)


BASE = "11008KT 10SM SCT030 24/20 A2998"


def texts(events: list[Event]) -> list[str]:
    return [e.text for e in events]


# ---------------------------------------------------------------- decoding


@pytest.mark.parametrize(
    ("args", "want"),
    [
        ((0, 0), "Calm"),  # 00000KT
        ((None, 4, None, True), "Variable 4 kt"),  # VRB04KT
        ((110, 12, 21), "110° 12 kt gust 21"),  # 11012G21KT
        ((110, 12, None, False, 80, 140), "110° 12 kt, varying 080°–140°"),  # noqa: RUF001
        ((None, None), "—"),  # no wind group
    ],
)
def test_wind_text(args: tuple[object, ...], want: str) -> None:
    assert wind_text(*args) == want  # type: ignore[arg-type]


def test_wind_from_raw_groups() -> None:
    f = rep(at(9, 53), "11012G21KT 080V140 10SM CLR 24/20 A2998")
    assert wind_text(
        f.wind_dir, f.wind_kt, f.gust_kt, f.wind_vrb, f.wind_var_from, f.wind_var_to
    ) == (
        "110° 12 kt gust 21, varying 080°–140°"  # noqa: RUF001
    )
    calm = rep(at(9, 53), "00000KT 10SM CLR 24/20 A2998")
    assert (calm.wind_dir, wind_text(calm.wind_dir, calm.wind_kt)) == (None, "Calm")
    vrb = rep(at(9, 53), "VRB04KT 10SM CLR 24/20 A2998")
    assert wind_text(vrb.wind_dir, vrb.wind_kt, vrb.gust_kt, vrb.wind_vrb) == "Variable 4 kt"


@pytest.mark.parametrize(
    ("tok", "want"),
    [
        ("-RA", "Light rain"), ("RA", "Rain"), ("+RA", "Heavy rain"),
        ("TSRA", "Thunderstorm with rain"), ("-TSRA", "Light thunderstorm with rain"),
        ("BR", "Mist"), ("FG", "Fog"), ("FZFG", "Freezing fog"),
        ("VCSH", "Showers in the vicinity"),
        ("-SHRA", "Light rain showers"), ("-SNRA", "Light snow and rain"), ("TS", "Thunderstorm"),
        ("HZ", "Haze"), ("-FZDZ", "Light freezing drizzle"),
    ],
)  # fmt: skip
def test_weather_in_words(tok: str, want: str) -> None:
    assert wx_words(tok) == want


def test_precip_now() -> None:
    assert has_precip(["-RA", "BR"]) is True
    assert has_precip(["VCTS"]) is False  # in the vicinity, not at the station
    assert has_precip(["BR"]) is False


def test_rh_ceiling_pressure() -> None:
    assert rh_magnus(Decimal("23.9"), Decimal("20.0")) == 79
    assert rh_magnus(None, Decimal(20)) is None
    sky = [Layer("FEW", 1500), Layer("BKN", 2500), Layer("OVC", 9000)]
    assert ceiling(sky) == Layer("BKN", 2500)
    assert ceiling([Layer("FEW", 1500), Layer("SCT", 3000)]) == Layer("FEW", 1500)
    assert ceiling([Layer("CLR", None)]) == Layer("CLR", None)
    assert pressure_hpa(Decimal("1015.2"), Decimal("29.98")) == (Decimal("1015.2"), "slp")
    assert pressure_hpa(None, Decimal("29.98")) == (Decimal("1015.2"), "altimeter")
    assert pressure_hpa(None, None) is None


def test_exact_temperature_and_fallback() -> None:
    t = rep(at(9, 53), BASE, "SLP152 T02390200")
    assert (t.temp_precision, t.temp_f_exact, t.temp_f, t.dewpt_f, t.rh) == (
        "tenths", Decimal("75.02"), 75, 68, 79,
    )  # fmt: skip
    w = rep(at(9, 53), BASE)
    assert (w.temp_precision, w.temp_f, w.dewpt_precision) == ("whole", 75, "whole")


def test_peak_wind_time_and_trace() -> None:
    f = rep(at(9, 53), BASE, "PK WND 11028/31 P0000")
    assert f.peak_at == at(9, 31)
    assert (f.precip_1h_in, f.precip_1h_trace) == (Decimal(0), True)


def test_pressure_change_from_reports_then_5appp() -> None:
    old = rep(at(6, 53), BASE, "SLP160")
    cur = rep(at(9, 53), BASE, "SLP148 51004")
    pc = pressure_change([old], cur)
    assert pc is not None
    assert (pc.hpa, pc.source, pc.since) == (Decimal("-1.2"), "reports", at(6, 53))
    alone = pressure_change([], cur)
    assert alone is not None
    assert (alone.hpa, alone.source) == (Decimal("0.4"), "5appp")
    assert pressure_change([rep(at(6, 20), BASE, "SLP160")], rep(at(9, 53), BASE, "SLP148")) is None


# ---------------------------------------------------------------- one test per event rule


def test_no_events() -> None:
    rs = [rep(at(h, 53), BASE, "SLP152") for h in (6, 7, 8, 9)]
    assert station_events(rs, NOW) == []
    assert NO_EVENTS == "No changes beyond routine readings"


def test_rain_starts_and_stops() -> None:
    rs = [
        rep(at(7, 53), BASE),
        rep(at(8, 12), "11008KT 7SM -RA SCT030 24/21 A2998", kind="SPECI"),
        rep(at(8, 53), "11008KT 10SM SCT030 24/21 A2998"),
    ]
    ev = station_events(rs, NOW)
    assert texts(ev) == ["Light rain began", "Rain stopped"]
    assert ev[0].at == at(8, 12)
    assert ev[0].report_type == "SPECI"
    assert ev[0].kind == "precip"


def test_thunderstorm_with_rain_is_one_line() -> None:
    rs = [rep(at(8, 53), BASE), rep(at(9, 20), "11008KT 5SM TSRA BKN040CB 24/21 A2998")]
    assert texts(station_events(rs, NOW)) == ["Thunderstorm with rain began"]


def test_gusts_start_and_peak_wind() -> None:
    rs = [
        rep(at(8, 53), "11012KT 10SM SCT030 24/20 A2998"),
        rep(at(9, 53), "11016G24KT 10SM SCT030 24/20 A2998", "PK WND 11028/31"),
    ]
    ev = station_events(rs, NOW)
    assert texts(ev) == ["Gusts above 20 kt started", "Peak gust 28 kt from 110°"]
    assert ev[1].at == at(9, 31)
    # a gust below 20 kt, or gusts already blowing, is not a start
    assert station_events([rs[1], rep(at(9, 58), "11016G25KT 10SM SCT030 24/20 A2998")], NOW) == []


def test_wind_shift() -> None:
    rs = [
        rep(at(8, 53), "11008KT 10SM CLR 24/20 A2998"),
        rep(at(9, 53), "20010KT 10SM CLR 24/20 A2998"),
    ]
    assert texts(station_events(rs, NOW)) == ["Wind shifted from 110° to 200°"]
    weak = [
        rep(at(8, 53), "11005KT 10SM CLR 24/20 A2998"),
        rep(at(9, 53), "20010KT 10SM CLR 24/20 A2998"),
    ]
    assert station_events(weak, NOW) == []  # 5 kt before: below 6 kt


def test_temperature_two_degrees_within_an_hour() -> None:
    rs = [
        rep(at(8, 53), BASE, "T02390200"),  # 75 °F
        rep(at(9, 20), "11008KT 10SM SCT030 25/20 A2998", "T02500200"),  # 77 °F
        rep(at(9, 53), "11008KT 10SM SCT030 25/20 A2998", "T02560200"),  # 78 °F, same hour
    ]
    ev = station_events(rs, NOW)
    assert texts(ev) == ["Warmed 2° to 77°"]  # once per hour
    cool = [rep(at(8, 53), BASE, "T02390200"), rep(at(9, 53), BASE, "T02280200")]  # 75 -> 73
    assert texts(station_events(cool, NOW)) == ["Cooled 2° to 73°"]
    slow = [rep(at(7, 0), BASE, "T02280200"), rep(at(9, 53), BASE, "T02390200")]  # 2° in 3 h
    assert station_events(slow, NOW) == []


def test_pressure_over_three_hours() -> None:
    rs = [
        rep(at(6, 53), BASE, "SLP160"),
        rep(at(7, 53), BASE, "SLP157"),
        rep(at(8, 53), BASE, "SLP153"),
        rep(at(9, 53), BASE, "SLP148"),  # -1.2 vs 06:53
    ]
    assert texts(station_events(rs, NOW)) == ["Pressure falling, −1.2 hPa in 3 h"]  # noqa: RUF001
    small = [rep(at(6, 53), BASE, "SLP160"), rep(at(9, 53), BASE, "SLP152")]
    assert station_events(small, NOW) == []  # -0.8


def test_clouds_lower_and_visibility_drops() -> None:
    rs = [
        rep(at(8, 53), "11008KT 10SM BKN020 24/20 A2998"),
        rep(at(9, 53), "11008KT 2 1/2SM BR OVC008 24/22 A2998"),
    ]
    assert texts(station_events(rs, NOW)) == [
        "Clouds lowered to OVC 800 ft",
        "Visibility 10 → 2.5 mi",
    ]


def test_window_is_three_hours() -> None:
    rs = [rep(at(6, 0), BASE), rep(at(6, 30), "11008KT 7SM -RA SCT030 24/21 A2998")]
    assert station_events(rs, NOW) == []  # 06:30 is more than 3 h before 10:05


def test_merge_across_stations() -> None:
    a = Event(at(8, 53), ("KFLL",), "wind", "Gusts above 20 kt started")
    b = Event(at(8, 58), ("KFXE",), "wind", "Gusts above 20 kt started")
    c = Event(at(9, 20), ("KOPF",), "wind", "Gusts above 20 kt started")  # 27 min later
    d = Event(at(9, 0), ("KHST",), "precip", "Light rain began")
    out = merge([a, b, c, d])
    assert [(e.station_ids, e.text) for e in out] == [
        (("KOPF",), "Gusts above 20 kt started"),
        (("KHST",), "Light rain began"),
        (("KFLL", "KFXE"), "Gusts above 20 kt started"),
    ]
    assert out[2].at == at(8, 53)


def test_texts_are_facts_only() -> None:
    rs = [
        rep(at(7, 53), "11008KT 10SM BKN020 24/20 A2998", "SLP160 T02390200"),
        rep(
            at(8, 53), "20016G24KT 2SM -TSRA OVC008 22/21 A2998", "SLP150 PK WND 20030/40 T02170206"
        ),
    ]
    for e in station_events(rs, NOW):
        assert not any(w in e.text.lower().split() for w in FORBIDDEN), e.text
    assert RULES.gust_kt == 20
    assert timedelta(hours=3) == RULES.window
