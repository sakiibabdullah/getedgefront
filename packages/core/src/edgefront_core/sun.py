"""Sunrise for a place and date (NOAA's general solar position formulas, about a minute's accuracy
away from the poles). Used for "how often the daily high came before sunrise"."""

from __future__ import annotations

import math
from datetime import date


def sunrise_utc_minutes(day: date, lat: float, lon: float) -> float | None:
    """Minutes after 00:00 UTC of `day` when the sun rises (may be < 0 or > 1440 for far west/east
    longitudes), or None when it doesn't rise or set that day."""
    n = day.timetuple().tm_yday
    g = 2 * math.pi / 365 * (n - 1)  # fractional year at 00 UTC (close enough for sunrise)
    eqtime = 229.18 * (
        0.000075
        + 0.001868 * math.cos(g)
        - 0.032077 * math.sin(g)
        - 0.014615 * math.cos(2 * g)
        - 0.040849 * math.sin(2 * g)
    )
    decl = (
        0.006918
        - 0.399912 * math.cos(g)
        + 0.070257 * math.sin(g)
        - 0.006758 * math.cos(2 * g)
        + 0.000907 * math.sin(2 * g)
        - 0.002697 * math.cos(3 * g)
        + 0.00148 * math.sin(3 * g)
    )
    phi = math.radians(lat)
    cos_ha = math.cos(math.radians(90.833)) / (math.cos(phi) * math.cos(decl)) - math.tan(
        phi
    ) * math.tan(decl)
    if not -1 <= cos_ha <= 1:
        return None
    ha = math.degrees(math.acos(cos_ha))
    return 720 - 4 * (lon + ha) - eqtime


def sunrise_local_minutes(day: date, lat: float, lon: float, std_offset_min: int) -> float | None:
    """Sunrise in minutes after local standard midnight."""
    m = sunrise_utc_minutes(day, lat, lon)
    return None if m is None else (m + std_offset_min) % 1440
