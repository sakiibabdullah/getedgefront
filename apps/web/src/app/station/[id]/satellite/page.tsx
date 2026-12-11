import { notFound } from "next/navigation";
import { Suspense } from "react";

import { Skeleton, UpstreamDown } from "@/components/states";
import { SatelliteSection } from "@/components/station/SatelliteSection";
import { SeaBreezeSection } from "@/components/station/SeaBreezeSection";
import { getStation } from "@/lib/api";
import { isCoastal } from "@/lib/station-tabs";

import { TabMain, tabMetadata } from "../tab";

export const generateMetadata = ({ params }: PageProps<"/station/[id]/satellite">) =>
  tabMetadata(params, "satellite");

/** Satellite & sea tab (Premium, Phase 16): the GOES cloud loop, plus the sea-breeze panel for
 * coastal stations (data/sea_breeze.json); inland stations get the tab named "Satellite". */
export default async function SatellitePage({ params }: PageProps<"/station/[id]/satellite">) {
  const { id } = await params;
  return (
    <TabMain sid={id} tabKey="satellite">
      <Suspense fallback={<Skeleton className="h-[900px]" label="Loading satellite" />}>
        <Satellite sid={id} />
      </Suspense>
    </TabMain>
  );
} // prettier-ignore

async function Satellite({ sid }: { sid: string }) {
  const st = await getStation(sid);
  if (!st.ok && st.notFound) notFound();
  if (!st.ok) return <UpstreamDown what="The EdgeFront API" />;
  const tz = st.data.station.tz;
  return (
    <>
      <SatelliteSection stationId={sid} tz={tz} />
      {isCoastal(sid) ? <SeaBreezeSection stationId={sid} tz={tz} /> : null}
    </>
  );
}
