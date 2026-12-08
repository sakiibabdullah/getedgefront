/**
 * Icons our map layers draw themselves (front symbols, H / L, buoy triangles and ids), supplied
 * when MapLibre first needs them. MapLibre waits for its one resolver per map before laying out
 * symbols; the "styleimagemissing" event came too late, so a layer could be laid out without its
 * icon and stay blank at that zoom. Each layer registers the id prefix it draws.
 */
import type { Map as MlMap } from "maplibre-gl";

type Draw = (id: string) => void;
const registries = new WeakMap<MlMap, Map<string, Draw>>();

/** Draw icons whose id starts with `prefix`; returns the function that stops it. */
export function onMissingImage(map: MlMap, prefix: string, draw: Draw): () => void {
  let r = registries.get(map);
  if (!r) {
    const handlers = new Map<string, Draw>();
    r = handlers;
    registries.set(map, handlers);
    map.setMissingStyleImageResolver((id) => {
      if (map.hasImage(id)) return;
      for (const [p, f] of handlers) {
        if (id.startsWith(p)) return f(id);
      }
    });
  }
  r.set(prefix, draw);
  return () => r.delete(prefix);
}
