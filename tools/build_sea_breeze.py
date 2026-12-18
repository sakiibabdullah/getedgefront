"""Build the sea-breeze table for coastal settlement stations (v3 Phase 16, station page panel).

For each coastal station:
- the NOAA water station whose readings the panel shows (picked by hand below, each with its
  reason; checked against NDBC's station list: it must be a NOAA station);
- the nearest NOAA offshore buoy (owner 2026-12-11, the tab's buoy readings): the closest NDBC
  buoy within 150 km whose own realtime file reported sea temperature and waves in the last day
  (most water stations above are tide gauges, which don't measure waves). None when no such buoy
  reports at build time (Great Lakes buoys are taken out for the winter: re-run in spring);
- the "water share" for every 10° of wind direction: how much of the 50 km upwind of the station
  is water, sampled every 1 km on Natural Earth's 1:10m land and lakes (public domain). The panel
  calls a wind "off the water" when at least half of that stretch is water. This says where the
  air has come from, not whether a sea breeze has formed.

Sources:
- station coordinates: NWS station metadata (api.weather.gov/stations/{id});
- water stations: NDBC activestations.xml (name, owner, position);
- coastline: Natural Earth v5.1.2 ne_10m_land + ne_10m_lakes (naturalearthdata.com, public domain).

Usage: uv run python tools/build_sea_breeze.py   (writes data/sea_breeze.json; downloads about
15 MB of Natural Earth GeoJSON into a temporary folder and deletes it afterwards).
"""

from __future__ import annotations

import json
import math
import re
import tempfile
import urllib.request
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

REPO = Path(__file__).resolve().parents[1]
OUT = REPO / "data" / "sea_breeze.json"
UA = "Soraventiq/1.0 (soraventiq.com; support@soraventiq.com)"
NE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/{}.geojson"
NDBC_META = "https://www.ndbc.noaa.gov/activestations.xml"
UPWIND_KM = 50
STEP_DEG = 10
R_EARTH_KM = 6371.0088

# Settlement station → (kind of water, NOAA water station, why this one). The nearest NOAA
# station that reports water temperature in its NDBC realtime file, on the water the station's
# breeze comes from (checked 2026-12-08). KDCA, KPHL and KDTW are left out: no direction has
# at least half of its 50 km upwind over water (rivers and a distant lake only).
COASTAL: dict[str, tuple[str, str, str]] = {
    "KBOS": (
        "sea",
        "44013",
        "Boston Harbor's tide gauges don't report water temperature; the NDBC buoy 30 km east does",
    ),
    "KNYC": (
        "sea",
        "BATN6",
        "The Battery, the nearest NOAA station with water temperature (New York Harbor)",
    ),
    "KLGA": (
        "sea",
        "BATN6",
        "The Battery, the nearest NOAA station with water temperature (New York Harbor)",
    ),
    "KMIA": ("sea", "VAKF1", "Virginia Key, on Biscayne Bay at the ocean inlet"),
    "KJAX": (
        "sea",
        "MYPF1",
        "Mayport, at the St. Johns River mouth on the Atlantic (nearer gauges are up the river)",
    ),
    "KHOU": ("sea", "GTOT2", "Galveston Pier 21, the nearest NOAA station with water temperature"),
    "KLAX": ("sea", "ICAC1", "Santa Monica Pier, the nearest NOAA station with water temperature"),
    "KSFO": (
        "sea",
        "AAMC1",
        "Alameda, the nearest NOAA station with water temperature (San Francisco Bay)",
    ),
    "KSEA": (
        "sea",
        "TCNW1",
        "Tacoma, the nearest NOAA station with water temperature (Puget Sound)",
    ),
    "KMDW": (
        "lake",
        "CNII2",
        "Northerly Isle on Lake Michigan (wind and air only; no NOAA lake temperature nearby)",
    ),
    "KORD": (
        "lake",
        "CNII2",
        "Northerly Isle on Lake Michigan (wind and air only; no NOAA lake temperature nearby)",
    ),
}

NOAA_OWNERS = {"NDBC", "NOS", "NOAA NOS PORTS", "GLERL"}

Ring = tuple[float, float, float, float, list[list[float]]]


def get(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA})  # noqa: S310
    with urllib.request.urlopen(req, timeout=60) as res:  # noqa: S310 (fixed https URLs)
        data: bytes = res.read()
        return data


def rings(path: Path) -> list[Ring]:
    out: list[Ring] = []
    for f in json.loads(path.read_text(encoding="utf-8"))["features"]:
        g = f["geometry"]
        polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
        for poly in polys:
            for r in poly:
                xs = [c[0] for c in r]
                ys = [c[1] for c in r]
                out.append((min(xs), min(ys), max(xs), max(ys), r))
    return out


def inside(x: float, y: float, rs: list[Ring]) -> bool:
    """Even-odd rule over every ring (holes included), so lakes inside land count as water."""
    n = 0
    for a, b, c, d, r in rs:
        if x < a or x > c or y < b or y > d:
            continue
        hit = False
        j = len(r) - 1
        for i in range(len(r)):
            xi, yi = r[i][0], r[i][1]
            xj, yj = r[j][0], r[j][1]
            if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
                hit = not hit
            j = i
        n += hit
    return n % 2 == 1


def dest(lat: float, lon: float, brg: float, km: float) -> tuple[float, float]:
    d = km / R_EARTH_KM
    b = math.radians(brg)
    p1 = math.radians(lat)
    l1 = math.radians(lon)
    p2 = math.asin(math.sin(p1) * math.cos(d) + math.cos(p1) * math.sin(d) * math.cos(b))
    l2 = l1 + math.atan2(
        math.sin(b) * math.sin(d) * math.cos(p1), math.cos(d) - math.sin(p1) * math.sin(p2)
    )
    return math.degrees(p2), math.degrees(l2)


def km_brg(lat1: float, lon1: float, lat2: float, lon2: float) -> tuple[float, int]:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dl = math.radians(lon2 - lon1)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    km = 2 * R_EARTH_KM * math.asin(math.sqrt(a))
    y = math.sin(dl) * math.cos(p2)
    x = math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(dl)
    return round(km, 1), round(math.degrees(math.atan2(y, x))) % 360


def ndbc_stations() -> dict[str, dict[str, str]]:
    xml = get(NDBC_META).decode("utf-8")
    out = {}
    for m in re.finditer(r"<station\s[^>]*>", xml):
        attrs = dict(re.findall(r'\s(\w+)="([^"]*)"', m.group(0)))
        out[attrs.get("id", "").upper()] = attrs
    return out


BUOY_KM = 150
REALTIME = "https://www.ndbc.noaa.gov/data/realtime2/{}.txt"


def reports_sea_and_waves(bid: str) -> bool:
    """The buoy's realtime file has a sea temperature and a wave height in its last ~day of rows."""
    try:
        lines = get(REALTIME.format(bid)).decode("utf-8", "replace").splitlines()
    except Exception:  # a 404 or a timeout: not reporting
        return False
    head = lines[0].lstrip("#").split() if lines else []
    if "WTMP" not in head or "WVHT" not in head:
        return False
    wt, wv = head.index("WTMP"), head.index("WVHT")
    rows = [r.split() for r in lines[2:150]]
    ok = [r for r in rows if len(r) > max(wt, wv)]
    return any(r[wt] != "MM" for r in ok) and any(r[wv] != "MM" for r in ok)


def offshore_buoy(lat: float, lon: float, meta: dict[str, dict[str, str]]) -> dict[str, Any] | None:
    cands = []
    for bid, m in meta.items():
        if m.get("type") != "buoy" or m.get("owner") != "NDBC":
            continue
        try:
            km, brg = km_brg(lat, lon, float(m["lat"]), float(m["lon"]))
        except (KeyError, ValueError):
            continue
        if km <= BUOY_KM:
            cands.append((km, brg, bid, m))
    for km, brg, bid, m in sorted(cands)[:8]:
        if reports_sea_and_waves(bid):
            return {
                "id": bid,
                "name": m.get("name", bid),
                "owner": m.get("owner", ""),
                "lat": float(m["lat"]),
                "lon": float(m["lon"]),
                "km": km,
                "bearing": brg,
            }
    return None


def main() -> None:
    meta = ndbc_stations()
    with tempfile.TemporaryDirectory() as tmp:
        for name in ("ne_10m_land", "ne_10m_lakes"):
            (Path(tmp) / f"{name}.geojson").write_bytes(get(NE.format(name)))
        land = rings(Path(tmp) / "ne_10m_land.geojson")
        lakes = rings(Path(tmp) / "ne_10m_lakes.geojson")

    stations: dict[str, Any] = {}
    for sid, (kind, wid, why) in COASTAL.items():
        p = json.loads(get(f"https://api.weather.gov/stations/{sid}"))["geometry"]["coordinates"]
        lon, lat = float(p[0]), float(p[1])
        pad = 0.8  # degrees: comfortably more than 50 km
        near_land = [
            t
            for t in land
            if t[0] < lon + pad and t[2] > lon - pad and t[1] < lat + pad and t[3] > lat - pad
        ]
        near_lakes = [
            t
            for t in lakes
            if t[0] < lon + pad and t[2] > lon - pad and t[1] < lat + pad and t[3] > lat - pad
        ]
        share = []
        for k in range(360 // STEP_DEG):
            water = 0
            for s in range(1, UPWIND_KM + 1):
                y, x = dest(lat, lon, k * STEP_DEG, s)
                if not inside(x, y, near_land) or inside(x, y, near_lakes):
                    water += 1
            share.append(round(100 * water / UPWIND_KM))
        w = meta[wid]
        owner = w.get("owner", "")
        if owner not in NOAA_OWNERS and not owner.startswith("NWS "):
            raise SystemExit(f"{wid} is not a NOAA station ({owner})")
        wlat, wlon = float(w["lat"]), float(w["lon"])
        km, brg = km_brg(lat, lon, wlat, wlon)
        stations[sid] = {
            "kind": kind,
            "lat": lat,
            "lon": lon,
            "water": {
                "id": wid,
                "name": w.get("name", wid),
                "owner": owner,
                "lat": wlat,
                "lon": wlon,
                "km": km,
                "bearing": brg,
                "why": why,
            },
            "buoy": offshore_buoy(lat, lon, meta),
            "water_share": share,
        }
        b = stations[sid]["buoy"]
        print(sid, wid, f"{km} km", "buoy", b and b["id"], b and b["km"], flush=True)

    out = {
        "generated_at": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "upwind_km": UPWIND_KM,
        "step_deg": STEP_DEG,
        "coastline": "Natural Earth v5.1.2, 1:10m land and lakes (public domain)",
        "buoys_checked": datetime.now(UTC).strftime("%Y-%m-%d"),
        "stations": stations,
    }
    OUT.write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(f"wrote {OUT.relative_to(REPO)}: {len(stations)} stations")


if __name__ == "__main__":
    main()
