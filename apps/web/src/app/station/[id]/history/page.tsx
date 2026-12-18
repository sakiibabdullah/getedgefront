import { notFound } from "next/navigation";
import { Suspense } from "react";

import { Skeleton, UpstreamDown } from "@/components/states";
import { HistoryDay, HistoryFree } from "@/components/station/History";
import { getStation } from "@/lib/api";
import { BRAND_NAME } from "@/lib/brand";

import { TabMain, tabMetadata } from "../tab";

export const generateMetadata = ({ params }: PageProps<"/station/[id]/history">) =>
  tabMetadata(params, "history");

/** History tab (v4 Part C): one climate day, ?date=YYYY-MM-DD. Free: the date and the CLI high/low. */
export default async function HistoryPage({ params }: PageProps<"/station/[id]/history">) {
  const { id } = await params;
  return (
    <TabMain sid={id} tabKey="history" free={<Suspense fallback={<Skeleton className="h-[160px]" label="Loading" />}><Loader sid={id} free /></Suspense>}>
      <Suspense fallback={<Skeleton className="h-[900px]" label="Loading history" />}>
        <Loader sid={id} />
      </Suspense>
    </TabMain>
  );
} // prettier-ignore

async function Loader({ sid, free = false }: { sid: string; free?: boolean }) {
  const st = await getStation(sid);
  if (!st.ok && st.notFound) notFound();
  if (!st.ok) return <UpstreamDown what={`The ${BRAND_NAME} API`} />;
  const s = st.data.station;
  const props = { stationId: sid, tz: s.tz, stdOffsetMin: s.std_utc_offset_minutes };
  return free ? <HistoryFree {...props} /> : <HistoryDay {...props} />;
}
