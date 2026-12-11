"use client";

/**
 * The station header's compact line (owner 2026-12-09, design StationTabs.dc.html): Now · High so
 * far · Low so far · updated, on every tab. The same values and sources as the Overview cards:
 * METAR for everyone in the HTML, then the 5-minute values for a Premium viewer (shared with the
 * cards' request, so no extra call). B9: whole °F as each card shows it.
 */
import { inFiveMinuteFeed } from "@/lib/coverage";
import { usePolling } from "@/lib/hooks";
import { usePremiumData, usePremiumTier } from "@/lib/premium/client";
import type { HfCurrentResponse } from "@/lib/premium/types";
import { formatLocalTime } from "@/lib/time";
import type { CurrentResponse } from "@/lib/types";

type Line = {
  now: number | null;
  high: number | null;
  low: number | null;
  at: string | null;
  source: "METAR" | "5-MIN";
};

export function StationHeadline({ initial, tz }: { initial: CurrentResponse; tz: string }) {
  const { premium } = usePremiumTier();
  const sid = initial.station_id;
  const hf = usePremiumData<HfCurrentResponse>(
    `/api/premium/stations/${sid}/hf-current`,
    premium && inFiveMinuteFeed(sid),
  );
  const { data } = usePolling<CurrentResponse>(`/api/stations/${sid}/current`, initial);
  const h = hf.data;
  const line: Line =
    premium && h && h.in_feed && h.latest
      ? { now: h.latest.temp?.f_rounded ?? null, high: h.so_far.high?.temp.f_rounded ?? null, low: h.so_far.low?.temp.f_rounded ?? null, at: h.latest.observed_at, source: "5-MIN" }
      : { now: data.latest?.temp_f ?? null, high: data.high_so_far ? (data.high_so_far.temp?.f_rounded ?? Math.round(data.high_so_far.value_f)) : null, low: data.low_so_far ? (data.low_so_far.temp?.f_rounded ?? Math.round(data.low_so_far.value_f)) : null, at: data.latest?.observed_at ?? null, source: "METAR" }; // prettier-ignore
  const v = (n: number | null) => (n === null ? "—" : `${n}°`);
  return (
    <p className="flex flex-wrap gap-x-[18px] gap-y-1 font-mono text-[14px]" data-testid="station-headline" data-source={line.source}>
      <span>Now <b>{v(line.now)}</b></span>
      <span className="text-temp">High <b>{v(line.high)}</b></span>
      <span className="text-[#1D4E89]">Low <b>{v(line.low)}</b></span>
      <span className="text-muted">{line.at ? `updated ${formatLocalTime(line.at, tz)}` : "no reading yet"} · {line.source === "5-MIN" ? "5-minute" : "METAR"}</span>
    </p>
  ); // prettier-ignore
}
