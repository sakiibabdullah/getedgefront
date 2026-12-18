import type { Metadata } from "next";

import { PremiumGate } from "@/components/station/PremiumGate";
import registry from "@/generated/stations.json";
import { pageMeta } from "@/lib/site";
import { isCoastal, isLake, tab, type TabKey } from "@/lib/station-tabs";

const KNOWN = new Map(registry.stations.map((s) => [s.id, s]));

/** Each tab's search-result description (the station's name filled in). */
const DESCRIPTIONS: Record<Exclude<TabKey, "overview">, (id: string, name: string) => string> = {
  observations: (id, name) => `Hourly METAR reports and the observed temperature chart for ${id} (${name}), with 5-minute ASOS readings for Premium. Every value with its source and time.`,
  forecasts: (id, name) => `NBM forecast ranges, how much higher it can get today, NWS forecast changes, model accuracy and model guidance for ${id} (${name}).`,
  nearby: (id, name) => `Every airport station within 50 km of ${id} (${name}), upwind first, with 30-minute changes.`,
  climate: (id, name) => `Normal and record highs and lows for ${id} (${name}), how often it gets this warm on this date, the warmest months and the year so far, from NOAA RCC-ACIS.`,
  rain: (id, name) => `Rain and snow at ${id} (${name}): today so far, month to date vs the NWS climate report, normals, a radar loop and snowfall.`,
  satellite: (id, name) => `A GOES satellite cloud loop around ${id} (${name})${isCoastal(id) ? `, and whether the wind is coming off the ${isLake(id) ? "lake" : "water"}` : ""}.`,
  history: (id, name) => `Any past day at ${id} (${name}): the official NWS climate report high and low, every METAR and 5-minute reading, and what the forecasts said.`,
}; // prettier-ignore

/** A tab's title ("KMIA Forecasts", then the site's " | Soraventiq"), description and canonical URL. */
export async function tabMetadata(params: Promise<{ id: string }>, key: Exclude<TabKey, "overview">): Promise<Metadata> {
  const { id } = await params;
  const st = KNOWN.get(id.toUpperCase());
  if (!st) return { title: "Station not found", robots: { index: false } };
  const t = tab(st.id, key);
  return pageMeta({ title: `${st.id} ${t.label}`, description: DESCRIPTIONS[key](st.id, st.name), path: `/station/${st.id}/${t.slug}`, defaultImage: false });
} // prettier-ignore

/** A tab's <main>; Premium tabs go through the gate. Free and signed-out visitors get `free` (what
 * was free before the tabs: never less, owner 2026-12-10) and then the locked box. */
export function TabMain({
  sid,
  tabKey,
  free,
  children,
}: {
  sid: string;
  tabKey: Exclude<TabKey, "overview">;
  free?: React.ReactNode;
  children: React.ReactNode;
}) {
  const t = tab(sid, tabKey);
  return (
    <main id="main" data-testid={`tab-${t.key}`} className="mx-auto flex w-full max-w-(--container-content) flex-col gap-6 px-4 pt-6 pb-14 sm:px-8">
      {t.premium && t.lock ? (
        <PremiumGate title={t.label} lock={t.lock} testId={`tab-${t.key}`} free={free}>
          {children}
        </PremiumGate>
      ) : (
        children
      )}
    </main>
  ); // prettier-ignore
}
