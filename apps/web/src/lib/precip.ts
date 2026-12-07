/** v3 Phase 15: rain figures shown on the station page, from /api/premium/stations/{id}/precip. */
import type { PrecipResponse } from "./premium/types";

/** The day before `iso` ("YYYY-MM-DD"). */
export const dayBefore = (iso: string) =>
  new Date(Date.parse(`${iso}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/** Month to date: the CLI finals through yesterday plus today so far. Only when every day is in:
 * a missing day is missing, never zero. */
export function monthTotal(d: PrecipResponse): string | null {
  const m = d.month_precip;
  const first = d.climate_date.endsWith("-01");
  if (m.days_missing.length) return null;
  if (!first && m.through !== dayBefore(d.climate_date)) return null;
  const a = first ? 0 : m.ours.inches;
  const t = d.today_metar.amount.inches;
  if (a === null || t === null) return null;
  const sum = a + t;
  const trace = sum === 0 && ((!first && m.ours.trace) || d.today_metar.amount.trace);
  return trace ? "T" : `${sum.toFixed(2)} in`;
}
