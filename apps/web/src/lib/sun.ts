/**
 * v4 Part B: sun times computed in our own code with the NOAA solar calculator equations
 * (NOAA Global Monitoring Laboratory, gml.noaa.gov/grad/solcalc: "Astronomical Algorithms",
 * Jean Meeus). No outside API. Ported from the calculator's own functions; the one change is
 * that times are not wrapped to 0-1440 minutes UTC, so a western station's sunset after 00:00 UTC
 * stays on its local day. Civil twilight: the sun 6° below the horizon (zenith 96°); sunrise and
 * sunset: zenith 90.833° (refraction and the sun's radius), as NOAA uses.
 *
 * Tested against NOAA's calculator script and the US Naval Observatory (src/lib/__fixtures__/
 * sun-reference.json): within 1 minute and 0.2°.
 */

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
const DAY_MS = 86_400_000;
const JD_UNIX = 2440587.5; // Julian day of 1970-01-01 00:00 UTC

const centuries = (jd: number) => (jd - 2451545.0) / 36525.0;

function geomMeanLong(t: number): number {
  let l0 = 280.46646 + t * (36000.76983 + t * 0.0003032);
  while (l0 > 360) l0 -= 360;
  while (l0 < 0) l0 += 360;
  return l0;
}
const geomMeanAnomaly = (t: number) => 357.52911 + t * (35999.05029 - 0.0001537 * t);
const eccentricity = (t: number) => 0.016708634 - t * (0.000042037 + 0.0000001267 * t);

function eqOfCenter(t: number): number {
  const m = rad(geomMeanAnomaly(t));
  return Math.sin(m) * (1.914602 - t * (0.004817 + 0.000014 * t)) + Math.sin(2 * m) * (0.019993 - 0.000101 * t) + Math.sin(3 * m) * 0.000289; // prettier-ignore
}
const trueLong = (t: number) => geomMeanLong(t) + eqOfCenter(t);
const apparentLong = (t: number) =>
  trueLong(t) - 0.00569 - 0.00478 * Math.sin(rad(125.04 - 1934.136 * t));
const meanObliquity = (t: number) =>
  23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
const obliquity = (t: number) => meanObliquity(t) + 0.00256 * Math.cos(rad(125.04 - 1934.136 * t));

function declination(t: number): number {
  return deg(Math.asin(Math.sin(rad(obliquity(t))) * Math.sin(rad(apparentLong(t)))));
}

/** Equation of time, minutes. */
function equationOfTime(t: number): number {
  const e = obliquity(t);
  const l0 = geomMeanLong(t);
  const ecc = eccentricity(t);
  const m = geomMeanAnomaly(t);
  let y = Math.tan(rad(e) / 2);
  y *= y;
  const v = y * Math.sin(2 * rad(l0)) - 2 * ecc * Math.sin(rad(m)) + 4 * ecc * y * Math.sin(rad(m)) * Math.cos(2 * rad(l0)) - 0.5 * y * y * Math.sin(4 * rad(l0)) - 1.25 * ecc * ecc * Math.sin(2 * rad(m)); // prettier-ignore
  return deg(v) * 4;
}

/** Hour angle (radians) when the sun's centre is at `zenith` degrees; NaN if it never gets there. */
function hourAngle(lat: number, dec: number, zenith: number): number {
  return Math.acos(Math.cos(rad(zenith)) / (Math.cos(rad(lat)) * Math.cos(rad(dec))) - Math.tan(rad(lat)) * Math.tan(rad(dec))); // prettier-ignore
}

/** Minutes after 00:00 UTC of `jd` (a 0h UT Julian day) when the sun crosses `zenith`; one
 * refinement step at the first estimate, as NOAA does. Not wrapped. */
function crossingUtc(
  rising: boolean,
  jd: number,
  lat: number,
  lon: number,
  zenith: number,
): number {
  const once = (j: number) => {
    const t = centuries(j);
    const ha = hourAngle(lat, declination(t), zenith) * (rising ? 1 : -1);
    return 720 - 4 * (lon + deg(ha)) - equationOfTime(t);
  };
  const first = once(jd);
  return once(jd + first / 1440);
}

function solarNoonUtc(jd: number, lon: number): number {
  const first = 720 - lon * 4 - equationOfTime(centuries(jd - lon / 360));
  return 720 - lon * 4 - equationOfTime(centuries(jd - 0.5 + first / 1440)); // as NOAA
}

/** NOAA's atmospheric refraction correction, degrees, for a true elevation. */
function refraction(elev: number): number {
  if (elev > 85) return 0;
  const te = Math.tan(rad(elev));
  let c: number;
  if (elev > 5) c = 58.1 / te - 0.07 / (te * te * te) + 0.000086 / (te * te * te * te * te);
  else if (elev > -0.575)
    c = 1735 + elev * (-518.2 + elev * (103.4 + elev * (-12.79 + elev * 0.711)));
  else c = -20.774 / te;
  return c / 3600;
}

/** The sun's elevation above the horizon (degrees, refraction included) at an instant. */
export function sunElevation(lat: number, lon: number, atMs: number): number {
  const jd = atMs / DAY_MS + JD_UNIX;
  const t = centuries(jd);
  const minutesUtc = (((atMs % DAY_MS) + DAY_MS) % DAY_MS) / 60_000;
  let solarTime = minutesUtc + equationOfTime(t) + 4 * lon;
  while (solarTime > 1440) solarTime -= 1440;
  while (solarTime < 0) solarTime += 1440;
  let ha = solarTime / 4 - 180;
  if (ha < -180) ha += 360;
  const dec = declination(t);
  const csz = Math.min(1, Math.max(-1, Math.sin(rad(lat)) * Math.sin(rad(dec)) + Math.cos(rad(lat)) * Math.cos(rad(dec)) * Math.cos(rad(ha)))); // prettier-ignore
  const elev = 90 - deg(Math.acos(csz));
  return elev + refraction(elev);
}

export interface SunDay {
  /** epoch ms; null when the sun doesn't reach that height that day */
  civilDawn: number | null;
  sunrise: number | null;
  solarNoon: number;
  sunset: number | null;
  civilDusk: number | null;
  /** the day's highest elevation (at solar noon), degrees */
  peakElevation: number;
}

/** The sun on a local calendar date (y, m 1-12, d) at a place. Times are UTC epoch ms. */
export function sunDay(lat: number, lon: number, y: number, m: number, d: number): SunDay {
  const jd = Date.UTC(y, m - 1, d) / DAY_MS + JD_UNIX;
  const base = Date.UTC(y, m - 1, d);
  const at = (min: number) => (Number.isFinite(min) ? Math.round(base + min * 60_000) : null);
  const noon = at(solarNoonUtc(jd, lon))!;
  return {
    civilDawn: at(crossingUtc(true, jd, lat, lon, 96)),
    sunrise: at(crossingUtc(true, jd, lat, lon, 90.833)),
    solarNoon: noon,
    sunset: at(crossingUtc(false, jd, lat, lon, 90.833)),
    civilDusk: at(crossingUtc(false, jd, lat, lon, 96)),
    peakElevation: sunElevation(lat, lon, noon),
  };
}

/** The station's local calendar date at an instant, in its IANA time zone. */
export function localDate(tz: string, atMs: number): [number, number, number] {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(new Date(atMs)); // prettier-ignore
  const n = (t: string) => Number(p.find((x) => x.type === t)!.value);
  return [n("year"), n("month"), n("day")];
}

/** "3 h 34 min" / "42 min". */
export function durationText(ms: number): string {
  const min = Math.max(0, Math.round(ms / 60_000));
  const h = Math.floor(min / 60);
  return h ? `${h} h ${min % 60} min` : `${min} min`;
}
