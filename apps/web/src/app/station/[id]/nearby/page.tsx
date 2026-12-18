import { notFound } from "next/navigation";
import { Suspense } from "react";

import { Skeleton, UpstreamDown } from "@/components/states";
import { NearbyFree, NearbyStations } from "@/components/station/NearbyStations";
import { getStation } from "@/lib/api";
import { BRAND_NAME } from "@/lib/brand";

import { TabMain, tabMetadata } from "../tab";

export const generateMetadata = ({ params }: PageProps<"/station/[id]/nearby">) =>
  tabMetadata(params, "nearby");

/** Nearby tab (Premium; v4.1 detail, design NearbyDetail.dc.html). Free and signed out: station
 * names and distances only (no readings, no request), then the tab's lock box. */
export default async function NearbyPage({ params }: PageProps<"/station/[id]/nearby">) {
  const { id } = await params;
  return (
    <TabMain sid={id} tabKey="nearby" free={<NearbyFree stationId={id} />}>
      <Suspense fallback={<Skeleton className="h-[900px]" label="Loading nearby stations" />}>
        <Loader sid={id} />
      </Suspense>
    </TabMain>
  );
}

async function Loader({ sid }: { sid: string }) {
  const st = await getStation(sid);
  if (!st.ok && st.notFound) notFound();
  if (!st.ok) return <UpstreamDown what={`The ${BRAND_NAME} API`} />;
  return <NearbyStations stationId={sid} tz={st.data.station.tz} />;
}
