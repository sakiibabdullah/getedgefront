"use client";

/**
 * v3 Phase 16 (Premium): the station page's satellite section, the GOES cloud loop (CloudLoop).
 * Free and signed-out visitors get a locked teaser and no request to /api/premium/*.
 */
import Link from "next/link";

import { usePremiumTier } from "@/lib/premium/client";

import { TrialButton } from "../billing/TrialButton";
import { Skeleton } from "../states";
import { CloudLoop } from "./CloudLoop";

export function SatelliteSection({ stationId, tz }: { stationId: string; tz: string }) {
  const { pending, premium } = usePremiumTier();
  return (
    <section aria-labelledby="h-satellite" data-testid="satellite" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 id="h-satellite" className="font-display text-[26px] font-bold tracking-[-0.02em]">Satellite</h2>
        <span className="text-[14px] text-text-2">Clouds around {stationId} over the last 3 hours, from the GOES weather satellites.</span>
      </div>
      {pending ? (
        <Skeleton className="h-[420px]" label="Loading satellite" />
      ) : !premium ? (
        <Lock />
      ) : (
        <div className="flex flex-col gap-3.5 rounded-[14px] border border-border bg-surface px-5 py-5">
          <CloudLoop stationId={stationId} tz={tz} />
          <p className="text-[12px] text-muted" data-testid="cloud-source">
            Satellite: NOAA nowCOAST, GOES East &amp; West infrared and visible imagery · a new picture about every 5 minutes, shown every 15 · a picture of clouds, not an official observation. Outline: U.S. Census Bureau (public domain). No autoplay.
          </p>
        </div>
      )}
    </section>
  ); // prettier-ignore
}

function Lock() {
  return (
    <div className="relative" data-testid="satellite-locked">
      <div aria-hidden className="h-[360px] rounded-[14px] border border-border bg-surface p-5 opacity-60"><div className="h-full rounded-[10px] bg-[#E7EAE6]" /></div>
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-[14px] bg-[rgba(244,245,242,.9)] p-6 text-center">
        <span className="font-display text-lg font-semibold">Satellite is Premium</span>
        <span className="max-w-md text-[14px] text-text-2">A 3-hour GOES cloud loop around every station, infrared day and night and visible by day.</span>
        <TrialButton />
        <Link href="/pricing" className="text-[13px]">See what Premium includes</Link>
      </div>
    </div>
  );
} // prettier-ignore
