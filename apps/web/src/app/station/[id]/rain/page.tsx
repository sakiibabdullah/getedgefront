import { notFound } from "next/navigation";
import { Suspense } from "react";

import { Skeleton, UpstreamDown } from "@/components/states";
import { Market, RainSection, TraceNote } from "@/components/station/RainSection";
import { getStation } from "@/lib/api";
import { BRAND_NAME } from "@/lib/brand";

import { TabMain, tabMetadata } from "../tab";

export const generateMetadata = ({ params }: PageProps<"/station/[id]/rain">) =>
  tabMetadata(params, "rain");

/** Rain & snow tab (Premium): the Phase 15 section. */
export default async function RainPage({ params }: PageProps<"/station/[id]/rain">) {
  const { id } = await params;
  return (
    <TabMain sid={id} tabKey="rain" free={<Suspense fallback={<Skeleton className="h-[120px]" label="Loading" />}><RainFree sid={id} /></Suspense>}>
      <Suspense fallback={<Skeleton className="h-[900px]" label="Loading rain and snow" />}>
        <Rain sid={id} />
      </Suspense>
    </TabMain>
  );
} // prettier-ignore

async function Rain({ sid }: { sid: string }) {
  const st = await getStation(sid);
  if (!st.ok && st.notFound) notFound();
  if (!st.ok) return <UpstreamDown what={`The ${BRAND_NAME} API`} />;
  const s = st.data.station;
  return (
    <RainSection stationId={sid} city={s.city} tz={s.tz} stdOffsetMin={s.std_utc_offset_minutes} />
  );
}

/** Free on this tab (what was free before the tabs): the rain-market line and the trace note. */
async function RainFree({ sid }: { sid: string }) {
  const st = await getStation(sid);
  const city = st.ok ? st.data.station.city : "";
  return (
    <>
      <Market stationId={sid} city={city} d={null} />
      <TraceNote />
    </>
  );
}
