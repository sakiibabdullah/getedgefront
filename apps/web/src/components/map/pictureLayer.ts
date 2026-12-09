/**
 * NOAA pictures on the live map: radar (v3 Phase 15) and clouds (v3 Phase 16), both from NOAA
 * nowCOAST, each as one picture of the current view (not tiles: one request per view, so panning
 * can't run into the per-IP limit). Fetched again when the map stops moving and every 5 minutes,
 * always at the newest time NOAA has.
 *
 * The browser only calls our Premium routes; the server fetches from NOAA. A failed picture never
 * touches the base map (LiveMap ignores errors from "ef-" sources).
 */
import type { ImageSource, Map as MlMap } from "maplibre-gl";

import { cloudsToAlpha } from "@/lib/clouds";

export type PictureKey = "radar" | "clouds";

export interface PictureConfig {
  key: PictureKey;
  /** our Premium route: GET → {time}; `${api}/image?bbox&w&h&t` → PNG */
  api: string;
  opacity: number;
  /** recolours the picture's pixels in the browser before it goes on the map */
  transform?: (px: Uint8ClampedArray, width: number) => void;
}

export const RADAR: PictureConfig = { key: "radar", api: "/api/premium/map/radar", opacity: 0.7 };
/** Clouds: infrared turned into the design's cloud grey, clear sky see-through (lib/clouds.ts). */
export const CLOUDS: PictureConfig = {
  key: "clouds",
  api: "/api/premium/map/clouds",
  opacity: 1,
  transform: cloudsToAlpha,
};

const REFRESH_MS = 5 * 60_000;
/** After a failed picture: try again soon (the caption says "retrying"), not in 5 minutes. */
const RETRY_MS = 30_000;

export type PictureStatus = { state: "off" | "loading" | "ok" | "error"; time: string | null };

export class PictureLayer {
  private enabled = false;
  private time: string | null = null;
  private timeAt = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private debounce: ReturnType<typeof setTimeout> | null = null;
  private url: string | null = null;
  private objectUrls: string[] = [];
  private seq = 0;
  private retrying = false;
  private coords: [[number, number], [number, number], [number, number], [number, number]] | null =
    null;
  readonly sourceId: string;
  readonly layerId: string;
  private readonly onMove = () => this.schedule(400);
  private readonly onStyle = () => this.ensureLayer();
  private readonly onError = (e: object) => {
    if ((e as { sourceId?: string }).sourceId === this.sourceId && this.enabled) this.fail();
  };
  private readonly onData = (e: { sourceId?: string; isSourceLoaded?: boolean }) => {
    if (e.sourceId === this.sourceId && e.isSourceLoaded && this.enabled)
      this.status({ state: "ok", time: this.time });
  };

  constructor(
    private map: MlMap,
    private cfg: PictureConfig,
    private status: (s: PictureStatus) => void,
  ) {
    this.sourceId = `ef-${cfg.key}`;
    this.layerId = `ef-${cfg.key}-layer`;
    map.on("moveend", this.onMove);
    map.on("styledata", this.onStyle);
    map.on("error", this.onError);
    map.on("sourcedata", this.onData);
  }

  set(enabled: boolean) {
    if (enabled === this.enabled) return;
    this.enabled = enabled;
    this.map.getContainer().dataset[this.cfg.key] = enabled ? "on" : "off";
    if (!enabled) {
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
      this.seq++;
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
    this.seq++;
    if (this.timer) clearInterval(this.timer);
    if (this.debounce) clearTimeout(this.debounce);
    this.map.off("moveend", this.onMove);
    this.map.off("styledata", this.onStyle);
    this.map.off("error", this.onError);
    this.map.off("sourcedata", this.onData);
    this.revoke(0);
  }

  private fail() {
    this.status({ state: "error", time: this.time });
    this.schedule(RETRY_MS);
  }

  private schedule(ms: number) {
    if (!this.enabled) return;
    if (this.debounce) clearTimeout(this.debounce);
    this.debounce = setTimeout(() => void this.refresh(), ms);
  }

  private async refresh() {
    if (!this.enabled) return;
    const seq = ++this.seq;
    if (!this.time || Date.now() - this.timeAt > REFRESH_MS - 10_000) {
      try {
        const res = await fetch(this.cfg.api, { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        this.time = ((await res.json()) as { time: string }).time;
        this.timeAt = Date.now();
      } catch {
        if (seq === this.seq) this.fail();
        return;
      }
    }
    if (!this.enabled || seq !== this.seq) return;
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
    let url = `${this.cfg.api}/image?${q.toString()}`;
    if (this.cfg.transform) {
      try {
        url = await this.recolour(url, this.cfg.transform);
      } catch {
        if (seq === this.seq) this.fail();
        return;
      }
      if (!this.enabled || seq !== this.seq) {
        URL.revokeObjectURL(url);
        return;
      }
      this.objectUrls.push(url);
    }
    this.url = url;
    this.coords = [[W, N], [E, N], [E, S], [W, S]];
    this.ensureLayer(true);
    this.revoke(2); // keep the shown picture and the one MapLibre may still be loading
  } // prettier-ignore

  /** Fetches the PNG, recolours its pixels, and returns a blob: URL of the result. */
  private async recolour(
    url: string,
    transform: (px: Uint8ClampedArray, width: number) => void,
  ): Promise<string> {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error(String(res.status));
    const bmp = await createImageBitmap(await res.blob());
    const c = document.createElement("canvas");
    c.width = bmp.width;
    c.height = bmp.height;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("no canvas");
    ctx.drawImage(bmp, 0, 0);
    bmp.close();
    const img = ctx.getImageData(0, 0, c.width, c.height);
    transform(img.data, c.width);
    ctx.putImageData(img, 0, 0);
    const out = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/png"));
    if (!out) throw new Error("no blob");
    return URL.createObjectURL(out);
  }

  private revoke(keep: number) {
    while (this.objectUrls.length > keep) URL.revokeObjectURL(this.objectUrls.shift()!);
  }

  private ensureLayer(update = false) {
    if (!this.enabled || !this.url || !this.coords) return;
    try {
      const src = this.map.getSource(this.sourceId) as ImageSource | undefined;
      if (src) {
        if (update) src.updateImage({ url: this.url, coordinates: this.coords });
        return;
      }
      this.map.addSource(this.sourceId, { type: "image", url: this.url, coordinates: this.coords });
      // above the base map's land and water, under its place names; bottom to top:
      // clouds, radar, fronts (v3 Phase 16)
      const layers = this.map.getStyle().layers ?? [];
      const before =
        (this.cfg.key === "clouds" && layers.find((l) => l.id === "ef-radar-layer")?.id) ||
        layers.find((l) => l.id.startsWith("ef-fronts"))?.id ||
        layers.find((l) => l.type === "symbol" && !l.id.startsWith("ef-"))?.id;
      this.map.addLayer(
        { id: this.layerId, type: "raster", source: this.sourceId, paint: { "raster-opacity": this.cfg.opacity, "raster-fade-duration": 0 } },
        before,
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
    if (this.map.getLayer(this.layerId)) this.map.removeLayer(this.layerId);
    if (this.map.getSource(this.sourceId)) this.map.removeSource(this.sourceId);
    this.url = null;
    this.revoke(0);
  }
}
