"use client";

/**
 * v4 Part B: the compact sun line in the station header, on every tab:
 * "☀ 7:03 AM – 5:31 PM · 3 h 34 min daylight left · FEW". Sun times are free (NOAA equations,
 * computed here); the sky cover is Premium (the Sun & sky response, shared with the Overview card).
 */
import { useNow } from "@/lib/hooks";
import { usePremiumData, usePremiumTier } from "@/lib/premium/client";
import type { SkyResponse } from "@/lib/premium/types";
import { COVER_TEXT, sunLine, sunNow, t } from "@/lib/sky";

export function SunLine(props: { stationId: string; tz: string; lat: number | null; lon: number | null; stdOffsetMin: number }) {
  const now = useNow(60_000);
  const { premium } = usePremiumTier();
  const res = usePremiumData<SkyResponse>(`/api/premium/stations/${props.stationId}/sky`, premium);
  if (props.lat === null || props.lon === null || now === null) return null;
  const s = sunNow(props.lat, props.lon, now, props.stdOffsetMin);
  const n = premium ? res.data?.sky_now : null;
  return (
    <p className="font-mono text-[12px] text-muted" data-testid="sun-line" title="Sun times: NOAA solar calculation">
      {sunLine(s, props.tz)}
      {n ? (
        <span data-testid="sun-line-sky" title={`${COVER_TEXT[n.cover]}: ${n.group}, ${n.report_type} ${t(Date.parse(n.observed_at), props.tz)}`}>
          {" "}· {n.cover}
        </span>
      ) : null}
    </p>
  );
} // prettier-ignore
