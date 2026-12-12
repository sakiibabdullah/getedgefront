/**
 * v4 Part A: the watchlist's rules (owner 2026-12-12), shared by the routes and the page.
 * - At most WATCHLIST_MAX stations per account; checked on the server.
 * - Allowed: every settlement station and every nearby station we ingest (the registry and the
 *   reviewed neighbour list, both built in); anything else is refused.
 * - Empty watchlist: the 3 stations with the most venues, ties alphabetical.
 */
import nearby from "@/generated/nearby.json";
import registry from "@/generated/stations.json";
import venues from "@/generated/venues.json";
import { type CityVenues, VENUE_ORDER, venueStation } from "@/lib/venues";

export const WATCHLIST_MAX = 12;
export const STATION_ID = /^K[A-Z0-9]{3}$/;

export const SETTLEMENT = new Set(registry.stations.map((s) => s.id));
const NEARBY: Map<string, string> = new Map();
for (const rows of Object.values(
  nearby.stations as Record<string, { id: string; name: string }[]>,
)) {
  for (const r of rows) if (!SETTLEMENT.has(r.id) && !NEARBY.has(r.id)) NEARBY.set(r.id, r.name);
}

export function isAllowed(id: string): boolean {
  return STATION_ID.test(id) && (SETTLEMENT.has(id) || NEARBY.has(id));
}

/** Every station a user can add: id, name, whether it is a settlement station. */
export const ALLOWED: { id: string; name: string; settlement: boolean }[] = [
  ...registry.stations.map((s) => ({ id: s.id, name: s.name, settlement: true })),
  ...[...NEARBY].map(([id, name]) => ({ id, name, settlement: false })),
];

/** Venues per settlement station (registry venue view), in the site's venue order. */
export const VENUES_BY_STATION: Record<string, string[]> = (() => {
  const out: Record<string, Set<string>> = {};
  for (const c of venues.cities as unknown as CityVenues[]) {
    for (const v of VENUE_ORDER) {
      const sid = venueStation(c, v);
      if (sid) (out[sid] ??= new Set()).add(v);
    }
  }
  return Object.fromEntries(
    Object.entries(out).map(([k, s]) => [k, VENUE_ORDER.filter((v) => s.has(v))]),
  );
})();

/** The empty state's suggestions: most venues first, ties alphabetical. */
export const SUGGESTED: string[] = Object.entries(VENUES_BY_STATION)
  .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
  .slice(0, 3)
  .map(([id]) => id);

/** A new order is valid only if it lists exactly the stations already on the list. */
export function sameStations(current: string[], next: string[]): boolean {
  return (
    current.length === next.length &&
    new Set(next).size === next.length &&
    next.every((id) => current.includes(id))
  );
}
