import { notFound } from "next/navigation";
import { Suspense } from "react";

import { NoData, Skeleton, UpstreamDown } from "@/components/states";
import { HfReadings } from "@/components/station/HfReadings";
import { MetarReports } from "@/components/station/MetarReports";
import { ObservedChart } from "@/components/station/ObservedChart";
import { getMetars, getObserved, getStation } from "@/lib/api";
import { BRAND_NAME } from "@/lib/brand";

import { TabMain, tabMetadata } from "../tab";

export const generateMetadata = ({ params }: PageProps<"/station/[id]/observations">) =>
  tabMetadata(params, "observations");

/** Observations tab: the observed chart (5-minute | hourly METAR), the 5-minute readings and the
 * METAR reports, each with its CSV button. Free: the METAR parts; 5-minute parts show their locks. */
export default async function ObservationsPage({ params }: PageProps<"/station/[id]/observations">) {
  const { id } = await params;
  return (
    <TabMain sid={id} tabKey="observations">
      <Suspense fallback={<Skeleton className="h-[1200px]" label="Loading observations" />}>
        <Observations sid={id} />
      </Suspense>
    </TabMain>
  );
} // prettier-ignore

async function Observations({ sid }: { sid: string }) {
  const st = await getStation(sid);
  if (!st.ok && st.notFound) notFound();
  if (!st.ok) return <UpstreamDown what={`The ${BRAND_NAME} API`} />;
  const tz = st.data.station.tz;
  const [obs, metars] = await Promise.all([getObserved(sid), getMetars(sid)]);
  return (
    <>
      {obs.ok ? (
        <ObservedChart data={obs.data} tz={tz} />
      ) : (
        <section className="rounded-[14px] border border-border bg-surface p-5">
          <h2 className="mb-3 font-display text-xl font-semibold">Observed conditions</h2>
          {obs.notFound ? <NoData what="METAR reports" /> : <UpstreamDown what={`The ${BRAND_NAME} API`} />}
        </section>
      )}
      <HfReadings stationId={sid} tz={tz} />
      <MetarReports data={metars.ok ? metars.data : null} stationId={sid} tz={tz} failed={!metars.ok} />
    </>
  );
} // prettier-ignore
