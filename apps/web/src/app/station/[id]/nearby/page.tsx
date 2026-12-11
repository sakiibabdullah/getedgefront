import { NearbyStations } from "@/components/station/NearbyStations";

import { TabMain, tabMetadata } from "../tab";

export const generateMetadata = ({ params }: PageProps<"/station/[id]/nearby">) =>
  tabMetadata(params, "nearby");

/** Nearby tab (Premium): the nearby stations section as built in Phase 12. Free and signed out:
 * its Phase 12 free view (names and distances, no readings, no request), then the locked box. */
export default async function NearbyPage({ params }: PageProps<"/station/[id]/nearby">) {
  const { id } = await params;
  return (
    <TabMain sid={id} tabKey="nearby" free={<NearbyStations stationId={id} />}>
      <NearbyStations stationId={id} />
    </TabMain>
  );
}
