/** The Overview's "At a glance" tiles (owner 2026-12-09): one value per Premium tab, each from
 * the same source as its tab (/api/premium/stations/{id}/glance). */
import type { Fetch } from "./sea-breeze";

export interface GlanceResponse {
  station_id: string;
  nearby: {
    top: {
      station_id: string;
      name: string;
      upwind: boolean;
      km: number;
      compass: string | null;
      temp_f: number;
      observed_at: string;
      source: string;
      change_f: number | null;
      change_minutes: number | null;
    } | null;
    count: number;
    basis: "wind" | "calm" | "variable" | "missing";
  } | null;
  forecast: { lo: number | null; hi: number | null; percent: number; date: string; today: boolean; cycle_time: string } | null; // prettier-ignore
  rain: { today: string; last_at: string | null; month: string | null; month_name: string; normal_to_date: number | null } | null; // prettier-ignore
  sky:
    | { kind: "coastal"; water: "sea" | "lake"; wind: { dir: number | null; kt: number | null; time: string; fetch: Fetch | null; share: number | null } | null; sea_f: number | null; sea_at: string | null; water_station: string } // prettier-ignore
    | { kind: "inland"; latest_frame: string | null }
    | null;
}

export function rangeText(lo: number | null, hi: number | null): string {
  if (lo === null && hi !== null) return `${hi}° or below`;
  if (hi === null && lo !== null) return `${lo}° or above`;
  return `${lo}–${hi}°`;
}

/** "0.12 in", "T", "M" (missing) as the Rain tab writes them. */
export function inchesText(shown: string): string {
  return shown === "missing" ? "M" : shown === "T" ? "T" : `${shown} in`;
}
