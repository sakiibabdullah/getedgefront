/**
 * °C → whole °F with the NWS rounding rule (FMH-1 §2.6.3): a dropped fraction of .5 or more
 * rounds up, and a negative number rounds down only when the fraction is more than .5, i.e.
 * floor(x + 0.5): 36.5 → 37, −8.5 → −8. Same rule as the API
 * (packages/core/src/edgefront_core/units.py `round_half_up` / `c_to_f_display`). Integer
 * arithmetic, so no floating-point drift at .5 boundaries. Missing stays missing (never 0).
 */
export function cToFDisplay(c: number | null | undefined): number | null {
  if (c === null || c === undefined || !Number.isFinite(c)) return null;
  // Work in 1/10000 °C so values like -20.25 are exact.
  const scaled = Math.round(c * 10000);
  // F = C*9/5 + 32  →  numerator / 50000  (all integers)
  const num = scaled * 9 + 32 * 50000;
  const den = 50000;
  const out = Math.floor((2 * num + den) / (2 * den)); // floor(x + 0.5)
  return out === 0 ? 0 : out; // never "-0"
}

export function fmtTempF(f: number | null | undefined): string {
  return f === null || f === undefined ? "—" : `${f}°`;
}

const COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE",
  "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"]; // prettier-ignore

export function compassPoint(deg: number | null | undefined): string | null {
  if (deg === null || deg === undefined) return null;
  return COMPASS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16] ?? null;
}

/**
 * Wind, knots, one format everywhere (owner v4.1): "110° 12 kt gust 21", "Calm", "Variable 4 kt",
 * "110° 12 kt, varying 080°–140°" (dddVddd), "—" (no wind group). Never "12G21".
 */
export function formatWind(w: {
  dir: number | null;
  kt: number | null;
  gust?: number | null;
  variable?: boolean;
  varFrom?: number | null;
  varTo?: number | null;
}): string {
  if (w.kt === null) return "—";
  const g = w.gust ? ` gust ${w.gust}` : "";
  if (w.kt === 0 && !w.gust) return "Calm";
  if (w.variable) return `Variable ${w.kt} kt${g}`;
  if (w.dir === null) return `${w.kt} kt${g}, direction not reported`;
  const range = w.varFrom != null && w.varTo != null ? `, varying ${pad3(w.varFrom)}°–${pad3(w.varTo)}°` : "";
  return `${pad3(w.dir)}° ${w.kt} kt${g}${range}`;
} // prettier-ignore

const pad3 = (n: number) => String(n).padStart(3, "0");

/** METAR wind (the report's columns): see formatWind. */
export function fmtMetarWind(
  dir: number | null,
  vrb: boolean,
  kt: number | null,
  gust: number | null,
): string {
  return formatWind({ dir, kt, gust, variable: vrb });
}

/** DSM/CLI wind, mph (labelled — never mixed with METAR knots). */
export function fmtMphWind(dir: number | null, mph: number | null): string {
  if (mph === null) return "—";
  return `${mph} mph${dir !== null ? ` from ${compassPoint(dir)} (${dir}°)` : ""}`;
}

export function fmtPrecip(inches: number | null, trace: boolean): string {
  if (trace) return "Trace";
  if (inches === null) return "—";
  return `${inches.toFixed(2)} in`;
}

export const COVER_RANK: Record<string, number> = {
  CLR: 0, SKC: 0, FEW: 1, SCT: 2, BKN: 3, OVC: 4, VV: 5,
}; // prettier-ignore

export function skyText(layers: { cover: string; base_ft: number | null }[]): string {
  if (!layers.length) return "—";
  return layers
    .map((l) =>
      l.cover === "CLR" || l.cover === "SKC"
        ? "Clear below 12,000 ft"
        : `${{ FEW: "Few", SCT: "Scattered", BKN: "Broken", OVC: "Overcast", VV: "Vertical vis." }[l.cover] ?? l.cover}${
            l.base_ft !== null ? ` ${l.base_ft.toLocaleString("en-US")} ft` : ""
          }`,
    )
    .join(", ");
}
