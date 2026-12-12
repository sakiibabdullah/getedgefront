import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageShell } from "@/components/Chrome";
import { Skeleton } from "@/components/states";
import { StationHeadline } from "@/components/station/StationHeadline";
import { SunLine } from "@/components/station/SunLine";
import { StationTabsNav } from "@/components/station/StationTabsNav";
import { WatchStar } from "@/components/station/WatchStar";
import registry from "@/generated/stations.json";
import { apiInternalUrl, getCurrent, getStation } from "@/lib/api";
import { formatLocalTime, tzAbbrev } from "@/lib/time";

const REGISTRY = registry.stations;
const KNOWN = new Set(REGISTRY.map((s) => s.id));

/** Every registry station is prerendered, with every tab. API first (2 s); if the build can't
 * reach it, the list copied from data/stations.yaml at build time (scripts/gen-stations.mjs). */
export async function generateStaticParams(): Promise<{ id: string }[]> {
  try {
    const res = await fetch(`${apiInternalUrl()}/api/v1/stations`, {
      signal: AbortSignal.timeout(2000),
    });
    if (res.ok) {
      const body = (await res.json()) as { stations: { id: string }[] };
      if (body.stations.length) return body.stations.map((s) => ({ id: s.id }));
    }
  } catch {
    // fall through to the registry copy
  }
  return REGISTRY.map((s) => ({ id: s.id }));
}

/**
 * Station pages with tabs (owner 2026-12-09, design StationTabs.dc.html): the station header and
 * tab bar on every tab; each tab is its own route below. Unknown ids get their 404 in proxy.ts
 * (before anything streams); the check here is the fallback.
 *
 * Sticky: on desktop the whole band (station line + tabs) sticks; on phones only the tab bar, so
 * the header doesn't take the small screen (the band's boxes are `display: contents` there, which
 * makes the page the tab bar's sticky container).
 */
export default async function StationLayout({ children, params }: LayoutProps<"/station/[id]">) {
  const { id } = await params;
  if (!KNOWN.has(id)) notFound();
  return (
    <PageShell active="stations" iem ecmwf>
      <div className="max-sm:contents sm:sticky sm:top-0 sm:z-20 sm:border-b sm:border-border sm:bg-surface" data-testid="station-band">
        <div className="max-sm:contents sm:mx-auto sm:flex sm:w-full sm:max-w-(--container-content) sm:flex-col sm:gap-2.5 sm:px-8 sm:pt-[18px]">
          <div className="bg-surface px-4 pt-5 pb-1 sm:bg-transparent sm:p-0">
            <Suspense fallback={<Skeleton className="h-[64px] w-full max-w-[720px]" label="Loading station" />}>
              <StationHead sid={id} />
            </Suspense>
          </div>
          <div className="sticky top-0 z-20 border-b border-border bg-surface px-4 sm:static sm:border-0 sm:bg-transparent sm:px-0" data-testid="station-tabs-bar">
            <StationTabsNav stationId={id} />
          </div>
        </div>
      </div>
      {children}
    </PageShell>
  ); // prettier-ignore
}

async function StationHead({ sid }: { sid: string }) {
  const [stRes, cur] = await Promise.all([getStation(sid), getCurrent(sid)]);
  const st = stRes.ok ? stRes.data.station : null;
  const name = REGISTRY.find((s) => s.id === sid)?.name ?? sid;
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2.5" data-testid="station-head">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 className="font-display text-[30px] font-bold tracking-[-0.03em] sm:text-[34px]">{sid}</h1>
        <span className="text-[17px] font-medium">{st ? `${st.name}${st.state ? `, ${st.state}` : ""}` : name}</span>
        <WatchStar stationId={sid} />
        {st ? (
          <span className="font-mono text-[12px] text-muted">
            ASOS · {tzAbbrev(st.local_time, st.tz)} · {formatLocalTime(st.local_time, st.tz)}
          </span>
        ) : null}
      </div>
      {st && cur.ok ? <StationHeadline initial={cur.data} tz={st.tz} /> : null}
      {st ? <div className="basis-full"><SunLine stationId={sid} tz={st.tz} lat={st.lat} lon={st.lon} stdOffsetMin={st.std_utc_offset_minutes} /></div> : null}
    </div>
  ); // prettier-ignore
}
