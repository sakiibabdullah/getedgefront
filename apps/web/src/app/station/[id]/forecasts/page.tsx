import { notFound } from "next/navigation";
import { Suspense } from "react";

import { Skeleton, UpstreamDown } from "@/components/states";
import { ForecastSections } from "@/components/station/ForecastSections";
import { ModelGuidance } from "@/components/station/ModelGuidance";
import { getModels, getStation } from "@/lib/api";
import { BRAND_NAME } from "@/lib/brand";
import { tzAbbrev } from "@/lib/time";

import { TabMain, tabMetadata } from "../tab";

export const generateMetadata = ({ params }: PageProps<"/station/[id]/forecasts">) =>
  tabMetadata(params, "forecasts");

/** Forecasts tab (Premium): NBM ranges, how much higher today, NWS forecast changes, model accuracy
 * (Phase 14) and the model guidance chart, moved here from the one-page station page. */
export default async function ForecastsPage({ params }: PageProps<"/station/[id]/forecasts">) {
  const { id } = await params;
  return (
    <TabMain sid={id} tabKey="forecasts">
      <Suspense fallback={<Skeleton className="h-[1200px]" label="Loading forecasts" />}>
        <Forecasts sid={id} />
      </Suspense>
    </TabMain>
  );
} // prettier-ignore

async function Forecasts({ sid }: { sid: string }) {
  const st = await getStation(sid);
  if (!st.ok && st.notFound) notFound();
  if (!st.ok) return <UpstreamDown what={`The ${BRAND_NAME} API`} />;
  const s = st.data.station;
  const models = await getModels(sid);
  return (
    <>
      <ForecastSections stationId={sid} stdOffsetMin={s.std_utc_offset_minutes} zone={tzAbbrev("2026-01-15T12:00:00Z", s.tz)} />
      <ModelGuidance initial={models.ok ? models.data : null} stationId={sid} stationName={s.name} tz={s.tz} />
    </>
  );
} // prettier-ignore
