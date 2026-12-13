/**
 * The station page's tabs (owner 2026-12-09, design StationTabs.dc.html): an Overview plus
 * sub-pages, each its own URL. Lock texts are the design's, word for word.
 *
 * "Coastal" (the Satellite & sea tab with its sea-breeze panel) is the sea-breeze registry,
 * data/sea_breeze.json: a station is coastal when it has a NOAA water station there; its `kind`
 * "lake" (KMDW, KORD) names the tab "Satellite & lake" (owner 2026-12-10).
 */
import nearby from "@/generated/nearby.json";
import sea from "@/generated/sea-breeze.json";

export type TabKey = "overview" | "observations" | "forecasts" | "nearby" | "climate" | "rain" | "satellite" | "history"; // prettier-ignore

export interface Tab {
  key: TabKey;
  /** path after /station/{id}; "" for the Overview */
  slug: string;
  label: string;
  premium: boolean;
  /** the design's locked box for free and signed-out visitors (Premium tabs only) */
  lock?: { title: string; text: string };
}

const WATER = sea.stations as Record<string, { kind: string }>;

export const isCoastal = (sid: string) => sid in WATER;
/** How many reviewed nearby stations a settlement station has (data/nearby.yaml). */
export const nearbyCount = (sid: string) =>
  ((nearby.stations as Record<string, unknown[]>)[sid] ?? []).length;
/** KMDW and KORD: Lake Michigan (lake-breeze panel). */
export const isLake = (sid: string) => WATER[sid]?.kind === "lake";

export function tabsFor(sid: string): Tab[] {
  const coastal = isCoastal(sid);
  const lake = isLake(sid);
  return [
    { key: "overview", slug: "", label: "Overview", premium: false },
    { key: "observations", slug: "observations", label: "Observations", premium: false },
    { key: "forecasts", slug: "forecasts", label: "Forecasts", premium: true, lock: { title: "Forecast tools are Premium", text: "NBM ranges, how much higher it can get today, NWS forecast changes and model accuracy." } },
    // v4.1 (design NearbyDetail.dc.html): the lock box's words, with the station and its count
    { key: "nearby", slug: "nearby", label: "Nearby", premium: true, lock: { title: `See what's happening around ${sid}`, text: `Live readings, gusts, rain and pressure changes at ${nearbyCount(sid)} nearby stations, with a 6-hour comparison chart. Free: station names and distances only.` } },
    { key: "climate", slug: "climate", label: "Climate", premium: true, lock: { title: "Climate charts are Premium", text: "Today's normals and records stay free on Overview. Charts and decades of history are Premium." } },
    { key: "rain", slug: "rain", label: "Rain & snow", premium: true, lock: { title: "Rain tracking is Premium", text: "Today so far, month to date vs the CLI, normals, radar loop and snowfall." } },
    lake
      ? { key: "satellite", slug: "satellite", label: "Satellite & lake", premium: true, lock: { title: "Satellite & lake are Premium", text: "Satellite cloud loop and the lake-breeze panel." } }
      : coastal
      ? { key: "satellite", slug: "satellite", label: "Satellite & sea", premium: true, lock: { title: "Satellite & sea are Premium", text: "Satellite cloud loop and the sea-breeze panel." } }
      : { key: "satellite", slug: "satellite", label: "Satellite", premium: true, lock: { title: "Satellite is Premium", text: "Satellite cloud loop." } },
    // v4 Part C (design History.dc.html): one past climate day, replayed
    { key: "history", slug: "history", label: "History", premium: true, lock: { title: "Replay any past day", text: "Every reading of the day, the 5-minute peak vs the hourly METARs, what each forecast said, and the official reports." } },
  ]; // prettier-ignore
}

export const TAB_SLUGS = new Set(
  tabsFor("KDFW")
    .map((t) => t.slug)
    .filter(Boolean),
);

export function tabHref(sid: string, slug: string): string {
  return slug ? `/station/${sid}/${slug}` : `/station/${sid}`;
}

export function tab(sid: string, key: TabKey): Tab {
  return tabsFor(sid).find((t) => t.key === key)!;
}

/** Old in-page anchors of the one-page station page → the tab that now holds that section. */
const ANCHORS: Record<string, string> = {
  observations: "observations", observed: "observations", metar: "observations", metars: "observations", "five-minute": "observations", "hf-readings": "observations",
  forecast: "forecasts", forecasts: "forecasts", "forecast-sections": "forecasts", models: "forecasts", "model-guidance": "forecasts",
  nearby: "nearby", "h-nearby": "nearby",
  climate: "climate", "h-climate": "climate",
  rain: "rain", "h-rain": "rain", radar: "rain", snow: "rain",
  satellite: "satellite", "h-satellite": "satellite", "sea-breeze": "satellite", "h-sea-breeze": "satellite", clouds: "satellite",
}; // prettier-ignore

export function tabForAnchor(hash: string): string | null {
  const key = decodeURIComponent(hash.replace(/^#/, "")).toLowerCase();
  return Object.hasOwn(ANCHORS, key) ? ANCHORS[key]! : null;
}
