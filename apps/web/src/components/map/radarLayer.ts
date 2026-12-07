/**
 * Radar on the live map (v3 Phase 15, owner 2026-12-07): NOAA nowCOAST's NEXRAD base reflectivity
 * mosaic as one picture of the current view (not tiles: one request per view, so panning can't
 * run into the per-IP limit). Fetched again when the map stops moving and every 5 minutes, always
 * at the newest time NOAA has. "A picture of rain, not an official measurement" (the caption).
 *
 * The browser only calls our Premium routes; the server fetches from NOAA. A failed picture never
 * touches the base map (LiveMap ignores errors from "ef-" sources).
 */
import type { ImageSource, Map as MlMap } from "maplibre-gl";

export const RADAR_SOURCE_ID = "ef-radar";
const LAYER_ID = "ef-radar-layer";
const REFRESH_MS = 5 * 60_000;
const OPACITY = 0.7;

export type RadarStatus = { state: "off" | "loading" | "ok" | "error"; time: string | null };

export class RadarLayer {
  private enabled = false;
  private time: string | null = null;
  private timeAt = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private debounce: ReturnType<typeof setTimeout> | null = null;
  private url: string | null = null;
  private retrying = false;
  private coords: [[number, number], [number, number], [number, number], [number, number]] | null =
    null;
  private readonly onMove = () => this.schedule(400);
  private readonly onStyle = () => this.ensureLayer();
  private readonly onError = (e: object) => {
    if ((e as { sourceId?: string }).sourceId === RADAR_SOURCE_ID && this.enabled)
      this.status({ state: "error", time: this.time });
  };
  private readonly onData = (e: { sourceId?: string; isSourceLoaded?: boolean }) => {
    if (e.sourceId === RADAR_SOURCE_ID && e.isSourceLoaded && this.enabled)
      this.status({ state: "ok", time: this.time });
  };

  constructor(
    private map: MlMap,
    private status: (s: RadarStatus) => void,
  ) {
    map.on("moveend", this.onMove);
    map.on("styledata", this.onStyle);
    map.on("error", this.onError);
    map.on("sourcedata", this.onData);
  }

  set(enabled: boolean) {
    if (enabled === this.enabled) return;
    this.enabled = enabled;
    this.map.getContainer().dataset.radar = enabled ? "on" : "off";
    if (!enabled) {
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
      this.remove();
      this.status({ state: "off", time: null });
      return;
    }
    this.timer = setInterval(() => this.schedule(0), REFRESH_MS);
    this.status({ state: "loading", time: this.time });
    this.schedule(0);
  }

  destroy() {
    this.enabled = false;
    if (this.timer) clearInterval(this.timer);
    if (this.debounce) clearTimeout(this.debounce);
    this.map.off("moveend", this.onMove);
    this.map.off("styledata", this.onStyle);
    this.map.off("error", this.onError);
    this.map.off("sourcedata", this.onData);
  }

  private schedule(ms: number) {
    if (!this.enabled) return;
    if (this.debounce) clearTimeout(this.debounce);
    this.debounce = setTimeout(() => void this.refresh(), ms);
  }

  private async refresh() {
    if (!this.enabled) return;
    if (!this.time || Date.now() - this.timeAt > REFRESH_MS - 10_000) {
      try {
        const res = await fetch("/api/premium/map/radar", { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        this.time = ((await res.json()) as { time: string }).time;
        this.timeAt = Date.now();
      } catch {
        this.status({ state: "error", time: this.time });
        return;
      }
    }
    if (!this.enabled) return;
    const b = this.map.getBounds();
    const clampLat = (v: number) => Math.max(-85, Math.min(85, v));
    const W = Math.max(-360, b.getWest());
    const E = Math.min(360, b.getEast());
    const S = clampLat(b.getSouth());
    const N = clampLat(b.getNorth());
    const canvas = this.map.getCanvas();
    const scale = Math.min(window.devicePixelRatio || 1, 1.5);
    const size = (px: number) => Math.max(64, Math.min(2048, Math.round(px * scale)));
    const w = size(canvas.clientWidth);
    const h = size(canvas.clientHeight);
    const r = (v: number) => v.toFixed(4);
    const q = new URLSearchParams({ bbox: [W, S, E, N].map(r).join(","), w: String(w), h: String(h), t: this.time! });
    this.url = `/api/premium/map/radar/image?${q.toString()}`;
    this.coords = [[W, N], [E, N], [E, S], [W, S]];
    this.ensureLayer(true);
  } // prettier-ignore

  private ensureLayer(update = false) {
    if (!this.enabled || !this.url || !this.coords) return;
    try {
      const src = this.map.getSource(RADAR_SOURCE_ID) as ImageSource | undefined;
      if (src) {
        if (update) src.updateImage({ url: this.url, coordinates: this.coords });
        return;
      }
      this.map.addSource(RADAR_SOURCE_ID, {
        type: "image",
        url: this.url,
        coordinates: this.coords,
      });
      // under the base map's place names, above its land and water
      const firstLabel = this.map.getStyle().layers?.find((l) => l.type === "symbol")?.id;
      this.map.addLayer(
        { id: LAYER_ID, type: "raster", source: RADAR_SOURCE_ID, paint: { "raster-opacity": OPACITY, "raster-fade-duration": 0 } },
        firstLabel,
      ); // prettier-ignore
    } catch {
      // The style is still being (re)built, e.g. while its tiles load or after the fallback
      // outline replaced it: try again once the map has settled.
      if (!this.retrying) {
        this.retrying = true;
        this.map.once("idle", () => {
          this.retrying = false;
          this.ensureLayer(true);
        });
      }
    }
  }

  private remove() {
    if (this.map.getLayer(LAYER_ID)) this.map.removeLayer(LAYER_ID);
    if (this.map.getSource(RADAR_SOURCE_ID)) this.map.removeSource(RADAR_SOURCE_ID);
  }
}
