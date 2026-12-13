"""v4.1 Nearby detail (owner 2026-12-13, design design/v4/NearbyDetail.dc.html): what each nearby
station's latest METAR/SPECI says, decoded, and the "What changed" events of the last 3 hours.

Pure functions over decoded reports, so every rule is unit-tested without a database. Facts only:
event texts say what a report showed and when ("Light rain began"), never what comes next. A
value a report doesn't carry is None ("—"); nothing is filled in or interpolated.
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Literal

from edgefront_core.parsers.metar import Metar, parse_metar
from edgefront_core.units import round_half_up

HPA_PER_INHG = Decimal("33.8639")


@dataclass(frozen=True)
class EventRules:
    """Every "What changed" threshold, in one place (owner, v4.1)."""

    window: timedelta = timedelta(hours=3)
    gust_kt: int = 20  # gusts start: >= this where the previous report had no gust
    shift_deg: int = 45  # wind shift: direction change >= this ...
    shift_min_kt: int = 6  # ... with speed >= this in both reports
    temp_f: int = 2  # temperature: +-this whole °F ...
    temp_within: timedelta = timedelta(hours=1)  # ... within this time
    pressure_hpa: Decimal = Decimal("1.0")  # pressure: +-this over 3 hours
    pressure_span: timedelta = timedelta(hours=3)
    pressure_slack: timedelta = timedelta(minutes=15)  # the report ~3 h earlier, +-15 min
    ceiling_ft: int = 1000  # clouds lower to a ceiling below this
    vis_mi: Decimal = Decimal(3)  # visibility drops below this
    merge_within: timedelta = timedelta(minutes=10)  # same event at several stations


RULES = EventRules()

# ---------------------------------------------------------------- present weather in words

_INTENSITY = {"-": "Light", "+": "Heavy"}
_DESC = {
    "MI": "shallow", "PR": "partial", "BC": "patches of", "DR": "low drifting",
    "BL": "blowing", "FZ": "freezing",
}  # fmt: skip
_PHENOM = {
    "DZ": "drizzle", "RA": "rain", "SN": "snow", "SG": "snow grains", "IC": "ice crystals",
    "PL": "ice pellets", "GR": "hail", "GS": "small hail", "UP": "unknown precipitation",
    "BR": "mist", "FG": "fog", "FU": "smoke", "VA": "volcanic ash", "DU": "dust", "SA": "sand",
    "HZ": "haze", "PY": "spray", "PO": "dust whirls", "SQ": "squalls", "FC": "funnel cloud",
    "SS": "sandstorm", "DS": "duststorm",
}  # fmt: skip
PRECIP = ("DZ", "RA", "SN", "SG", "IC", "PL", "GR", "GS", "UP")
# event classes: rain, snow, drizzle, thunderstorm (owner list)
WX_CLASSES: dict[str, str] = {"TS": "Thunderstorm", "RA": "Rain", "SN": "Snow", "DZ": "Drizzle"}


def _codes(tok: str) -> tuple[str, str, list[str]]:
    t = tok
    pre = ""
    for p in ("VC", "-", "+"):
        if t.startswith(p):
            pre, t = p, t[len(p) :]
            break
    desc = ""
    if t[:2] in ("MI", "PR", "BC", "DR", "BL", "SH", "TS", "FZ"):
        desc, t = t[:2], t[2:]
    return pre, desc, [t[i : i + 2] for i in range(0, len(t), 2)]


def wx_words(tok: str) -> str:
    """Plain words for one present-weather group: "-RA" -> "Light rain", "TSRA" ->
    "Thunderstorm with rain", "BR" -> "Mist", "VCSH" -> "Showers in the vicinity"."""
    pre, desc, ph = _codes(tok)
    names = [_PHENOM.get(p, p) for p in ph]
    if desc == "TS":
        text = "thunderstorm" + (f" with {' and '.join(names)}" if names else "")
    elif desc == "SH":
        text = (" and ".join(names) + " showers") if names else "showers"
    elif desc:
        text = f"{_DESC[desc]} {' and '.join(names)}".strip()
    else:
        text = " and ".join(names)
    if pre == "VC":
        text = f"{text} in the vicinity"
    elif pre in _INTENSITY and (ph or desc in ("TS", "SH")):
        text = f"{_INTENSITY[pre].lower()} {text}"
    return text[:1].upper() + text[1:]


def wx_classes(wx: Sequence[str]) -> set[str]:
    """Which of rain / snow / drizzle / thunderstorm the groups report (not in the vicinity)."""
    out: set[str] = set()
    for tok in wx:
        pre, desc, ph = _codes(tok)
        if pre == "VC":
            continue
        if desc == "TS":
            out.add("TS")
        out |= {p for p in ph if p in ("RA", "SN", "DZ")}
    return out


def has_precip(wx: Sequence[str]) -> bool:
    """Precipitation or a thunderstorm at the station (not "in the vicinity")."""
    for tok in wx:
        pre, desc, ph = _codes(tok)
        if pre != "VC" and (desc == "TS" or any(p in PRECIP for p in ph)):
            return True
    return False


# ---------------------------------------------------------------- the decoded report


@dataclass(frozen=True)
class Layer:
    cover: str
    base_ft: int | None
    cloud_type: str | None = None


@dataclass(frozen=True)
class Facts:
    """One stored METAR/SPECI, decoded for the Nearby detail."""

    station_id: str
    observed_at: datetime
    report_type: str
    raw: str
    temp_c: Decimal | None
    temp_precision: Literal["tenths", "whole"] | None
    dewpt_c: Decimal | None
    dewpt_precision: Literal["tenths", "whole"] | None
    wind_dir: int | None  # None: calm, variable or missing
    wind_vrb: bool
    wind_kt: int | None
    gust_kt: int | None
    wind_var_from: int | None
    wind_var_to: int | None
    vis_mi: Decimal | None
    wx: tuple[str, ...]
    sky: tuple[Layer, ...]
    slp_hpa: Decimal | None
    altim_inhg: Decimal | None
    peak_dir: int | None
    peak_kt: int | None
    peak_at: datetime | None
    tendency_hpa: Decimal | None
    precip_1h_in: Decimal | None
    precip_1h_trace: bool
    extra: dict[str, object] = field(default_factory=dict, compare=False)

    @property
    def temp_f_exact(self) -> Decimal | None:
        return None if self.temp_c is None else self.temp_c * 9 / 5 + 32

    @property
    def temp_f(self) -> int | None:
        """Whole °F, NWS rounding of the exact value (B9)."""
        x = self.temp_f_exact
        return None if x is None else round_half_up(x)

    @property
    def dewpt_f(self) -> int | None:
        return None if self.dewpt_c is None else round_half_up(self.dewpt_c * 9 / 5 + 32)

    @property
    def rh(self) -> int | None:
        return rh_magnus(self.temp_c, self.dewpt_c)

    @property
    def ceiling(self) -> Layer | None:
        return ceiling(self.sky)

    @property
    def pressure(self) -> tuple[Decimal, Literal["slp", "altimeter"]] | None:
        return pressure_hpa(self.slp_hpa, self.altim_inhg)


def peak_time(observed_at: datetime, hour: int | None, minute: int | None) -> datetime | None:
    """PK WND (hh)mm in UTC: without hh, the report's hour (or the hour before, if the minute is
    after the report's)."""
    if minute is None:
        return None
    h = observed_at.hour if hour is None else hour
    t = observed_at.replace(hour=h, minute=minute, second=0, microsecond=0)
    if t > observed_at:
        t -= timedelta(hours=1) if hour is None else timedelta(days=1)
    return t


def facts(station_id: str, observed_at: datetime, report_type: str, raw: str) -> Facts:
    m: Metar = parse_metar(raw)
    return Facts(
        station_id=station_id,
        observed_at=observed_at,
        report_type=report_type,
        raw=raw,
        temp_c=m.temp_c,
        temp_precision=m.temp_precision,
        dewpt_c=m.dewpt_c,
        dewpt_precision=m.dewpt_precision,
        wind_dir=None if m.wind_vrb or not m.wind_kt else m.wind_dir_deg,
        wind_vrb=m.wind_vrb,
        wind_kt=m.wind_kt,
        gust_kt=m.gust_kt,
        wind_var_from=m.wind_var_from,
        wind_var_to=m.wind_var_to,
        vis_mi=m.vis_mi,
        wx=tuple(m.present_wx),
        sky=tuple(Layer(x.cover, x.base_ft, x.cloud_type) for x in m.sky),
        slp_hpa=m.slp_hpa,
        altim_inhg=m.altim_inhg,
        peak_dir=m.peak_wind_dir,
        peak_kt=m.peak_wind_kt,
        peak_at=peak_time(observed_at, m.peak_wind_hour, m.peak_wind_minute),
        tendency_hpa=m.tendency_hpa,
        precip_1h_in=m.precip_1h_in,
        precip_1h_trace=m.precip_1h_trace,
    )


def rh_magnus(t_c: Decimal | None, td_c: Decimal | None) -> int | None:
    """Relative humidity, % (Magnus formula, Alduchov & Eskridge coefficients)."""
    if t_c is None or td_c is None:
        return None
    a, b = 17.625, 243.04
    t, td = float(t_c), float(td_c)
    rh = 100 * math.exp(a * td / (b + td) - a * t / (b + t))
    return min(100, round(rh))


def ceiling(sky: Sequence[Layer]) -> Layer | None:
    """The lowest BKN/OVC/VV layer (the ceiling); without one, the lowest layer reported."""
    ceil = [x for x in sky if x.cover in ("BKN", "OVC", "VV") and x.base_ft is not None]
    if ceil:
        return min(ceil, key=lambda x: x.base_ft or 0)
    based = [x for x in sky if x.base_ft is not None]
    if based:
        return min(based, key=lambda x: x.base_ft or 0)
    return sky[0] if sky else None  # CLR / SKC


def is_ceiling(x: Layer | None) -> bool:
    return x is not None and x.cover in ("BKN", "OVC", "VV") and x.base_ft is not None


def low_ceiling(f: Facts, rules: EventRules) -> Layer | None:
    """The report's ceiling when it is below the rule's height, else None."""
    c = f.ceiling
    if c is not None and is_ceiling(c) and (c.base_ft or 0) < rules.ceiling_ft:
        return c
    return None


def pressure_hpa(
    slp: Decimal | None, altim: Decimal | None
) -> tuple[Decimal, Literal["slp", "altimeter"]] | None:
    """Sea-level pressure (SLP group) if reported, else the altimeter setting in hPa."""
    if slp is not None:
        return slp, "slp"
    if altim is not None:
        return (altim * HPA_PER_INHG).quantize(Decimal("0.1")), "altimeter"
    return None


@dataclass(frozen=True)
class PressureChange:
    hpa: Decimal
    source: Literal["reports", "5appp"]
    since: datetime | None  # the earlier report (reports only)


def pressure_change(
    reports: Sequence[Facts], cur: Facts, rules: EventRules = RULES
) -> PressureChange | None:
    """Change over 3 hours: vs the report closest to 3 h earlier (+-15 min), same pressure kind
    in both; else the 5appp group of the latest report; else None."""
    target = cur.observed_at - rules.pressure_span
    now_p = cur.pressure
    if now_p is not None:
        window = [
            r
            for r in reports
            if abs(r.observed_at - target) <= rules.pressure_slack
            and r.pressure is not None
            and r.pressure[1] == now_p[1]
        ]
        if window:
            before = min(window, key=lambda r: (abs(r.observed_at - target), r.observed_at))
            assert before.pressure is not None  # noqa: S101 - filtered above
            return PressureChange(now_p[0] - before.pressure[0], "reports", before.observed_at)
    if cur.tendency_hpa is not None:
        return PressureChange(cur.tendency_hpa, "5appp", None)
    return None


# ---------------------------------------------------------------- wind text (one format)


def wind_text(
    dir_deg: int | None,
    kt: int | None,
    gust: int | None = None,
    variable: bool = False,
    var_from: int | None = None,
    var_to: int | None = None,
) -> str:
    """ "110° 12 kt gust 21", "Calm", "Variable 4 kt", "—" (owner v4.1, the site-wide format)."""
    if kt is None:
        return "—"
    g = f" gust {gust}" if gust else ""
    if kt == 0 and not gust:
        return "Calm"
    if variable or dir_deg is None:
        return f"Variable {kt} kt{g}"
    rng = ""
    if var_from is not None and var_to is not None:
        rng = f", varying {var_from:03d}°–{var_to:03d}°"  # noqa: RUF001
    return f"{dir_deg:03d}° {kt} kt{g}{rng}"


# ---------------------------------------------------------------- events


Kind = Literal["precip", "wind", "temp", "pressure", "sky"]


@dataclass(frozen=True)
class Event:
    at: datetime
    station_ids: tuple[str, ...]
    kind: Kind
    text: str
    report_type: str = "METAR"


def _angle(a: int, b: int) -> int:
    d = abs(a - b) % 360
    return min(d, 360 - d)


def _ft(n: int) -> str:
    return f"{n:,}"


def _mi(v: Decimal) -> str:
    q = v.normalize()
    return f"{q:f}"


def station_events(
    reports: Sequence[Facts], now: datetime, rules: EventRules = RULES
) -> list[Event]:
    """Events for one station from its reports (oldest first, corrections already applied),
    compared report to report. Only events inside the window (last 3 h) are returned; reports
    just before it serve as the baseline."""
    out: list[Event] = []
    rs = sorted(reports, key=lambda r: r.observed_at)
    start = now - rules.window
    last_temp: datetime | None = None
    last_pres: datetime | None = None
    for i in range(1, len(rs)):
        prev, cur = rs[i - 1], rs[i]
        if cur.observed_at < start or cur.observed_at > now:
            continue
        sid, t, typ = cur.station_id, cur.observed_at, cur.report_type

        def add(kind: Kind, text: str, at: datetime = t) -> None:
            out.append(Event(at, (sid,), kind, text, typ))  # noqa: B023 - used at once

        # precipitation / thunderstorms start and stop
        before, after = wx_classes(prev.wx), wx_classes(cur.wx)
        said: set[str] = set()
        for c in sorted(after - before, key=list(WX_CLASSES).index):
            tok = next((w for w in cur.wx if c in _codes(w)[2] or _codes(w)[1] == c), c)
            if tok not in said:  # "+TSRA" starts both TS and RA: one line
                said.add(tok)
                add("precip", f"{wx_words(tok)} began")
        for c in sorted(before - after, key=list(WX_CLASSES).index):
            add("precip", f"{WX_CLASSES[c]} stopped")
        # gusts start; peak wind reported
        if cur.gust_kt is not None and cur.gust_kt >= rules.gust_kt and prev.gust_kt is None:
            add("wind", f"Gusts above {rules.gust_kt} kt started")
        if cur.peak_kt is not None and cur.peak_dir is not None:
            add("wind", f"Peak gust {cur.peak_kt} kt from {cur.peak_dir:03d}°", cur.peak_at or t)
        # wind shift
        if (
            prev.wind_dir is not None and cur.wind_dir is not None
            and (prev.wind_kt or 0) >= rules.shift_min_kt
            and (cur.wind_kt or 0) >= rules.shift_min_kt
            and _angle(prev.wind_dir, cur.wind_dir) >= rules.shift_deg
        ):  # fmt: skip
            add("wind", f"Wind shifted from {prev.wind_dir:03d}° to {cur.wind_dir:03d}°")
        # temperature: +-2 °F (whole, B9) against the reports of the hour before; once per hour
        if cur.temp_f is not None and (last_temp is None or t - last_temp >= rules.temp_within):
            hour = [
                r for r in rs[:i] if t - r.observed_at <= rules.temp_within and r.temp_f is not None
            ]
            if hour:
                lo = min(hour, key=lambda r: r.temp_f or 0)
                hi = max(hour, key=lambda r: r.temp_f or 0)
                if cur.temp_f - (lo.temp_f or 0) >= rules.temp_f:
                    add("temp", f"Warmed {cur.temp_f - (lo.temp_f or 0)}° to {cur.temp_f}°")
                    last_temp = t
                elif (hi.temp_f or 0) - cur.temp_f >= rules.temp_f:
                    add("temp", f"Cooled {(hi.temp_f or 0) - cur.temp_f}° to {cur.temp_f}°")
                    last_temp = t
        # pressure: +-1.0 hPa over 3 hours, once per 3-hour window
        if last_pres is None or t - last_pres >= rules.pressure_span:
            pc = pressure_change(rs[:i], cur, rules)
            if pc is not None and abs(pc.hpa) >= rules.pressure_hpa:
                word = "rising" if pc.hpa > 0 else "falling"
                sign = "+" if pc.hpa > 0 else "−"  # noqa: RUF001
                add("pressure", f"Pressure {word}, {sign}{abs(pc.hpa):.1f} hPa in 3 h")
                last_pres = t
        # clouds lower to a ceiling below 1,000 ft; visibility below 3 mi
        low_now, low_before = low_ceiling(cur, rules), low_ceiling(prev, rules)
        if low_now is not None and low_before is None:
            add("sky", f"Clouds lowered to {low_now.cover} {_ft(low_now.base_ft or 0)} ft")
        if (
            cur.vis_mi is not None and cur.vis_mi < rules.vis_mi
            and (prev.vis_mi is None or prev.vis_mi >= rules.vis_mi)
        ):  # fmt: skip
            was = f"{_mi(prev.vis_mi)} → " if prev.vis_mi is not None else "to "
            add("sky", f"Visibility {was}{_mi(cur.vis_mi)} mi")
    return [e for e in out if start <= e.at <= now]


def merge(events: Sequence[Event], rules: EventRules = RULES) -> list[Event]:
    """One line for the same event at several stations within 10 min ("KFLL · KFXE"), at the
    earliest time; newest first."""
    out: list[Event] = []
    for e in sorted(events, key=lambda e: (e.at, e.station_ids)):
        hit = next(
            (
                k
                for k, x in enumerate(out)
                if x.text == e.text and x.kind == e.kind and e.at - x.at <= rules.merge_within
                and not set(e.station_ids) & set(x.station_ids)
            ),
            None,
        )  # fmt: skip
        if hit is None:
            out.append(e)
        else:
            x = out[hit]
            out[hit] = Event(x.at, (*x.station_ids, *e.station_ids), x.kind, x.text, x.report_type)
    return sorted(out, key=lambda e: e.at, reverse=True)


NO_EVENTS = "No changes beyond routine readings"
FORBIDDEN = ("approaching", "will", "expect", "likely", "should", "forecast")
