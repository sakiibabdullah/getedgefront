/**
 * Buoys & coast on the live map (v3 Phase 16): NOAA buoys and coastal stations with their latest
 * reading. MapV3: a white triangle with a #1C6E9A outline, the station id beside it when zoomed in,
 * and the line "Sea 68° · air 66° · SE 12 kt". Click or tap a triangle for the station's name,
 * reading and time.
 *
 * Drawn on the map (GeoJSON + symbol layers), so it moves with the map; one small request per 10
 * minutes. Where triangles would overlap, MapLibre shows fewer (buoys first) until you zoom in.
 */
import type { GeoJSONSource, Map as MlMap, MapLayerMouseEvent, Popup } from "maplibre-gl";

import { formatZulu } from "@/lib/time";

import { onMissingImage } from "./mapImages";
import type { PictureStatus } from "./pictureLayer";

type Ml = typeof import("maplibre-gl");

export const BUOY_BLUE = "#1C6E9A";
export const BUOY_LABEL_ZOOM = 5;
const SOURCE_ID = "ef-buoys";
const ICONS = "ef-buoys-icons";
const ICON = "ef-buoy";
const REFRESH_MS = 10 * 60_000;
const RETRY_MS = 30_000;
const PR = 2;

type Props = {
  id: string;
  name: string;
  kind: "buoy" | "coast";
  owner: string;
  time: string;
  text: string;
};
type GeoJson = { type: "FeatureCollection"; features: { properties: Props }[] };
export type BuoysStatus = PictureStatus & { count: number };

export class BuoysLayer {
  private enabled = false;
  private data: GeoJson | null = null;
  private latest: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private retrying = false;
  private popup: Popup | null = null;
  private readonly onStyle = () => this.ensureLayers();
  private readonly stopImages: (() => void)[] = [];
  private readonly onError = (e: object) => {
    if ((e as { sourceId?: string }).sourceId === SOURCE_ID && this.enabled) this.fail();
  };
  private readonly onClick = (e: MapLayerMouseEvent) => {
    const f = e.features?.[0];
    if (f)
      this.open(
        f.properties as Props,
        (f.geometry as unknown as { coordinates: [number, number] }).coordinates,
      );
  };
  private readonly onEnter = () => (this.map.getCanvas().style.cursor = "pointer");
  private readonly onLeave = () => (this.map.getCanvas().style.cursor = "");

  constructor(
    private map: MlMap,
    private ml: Ml,
    private status: (s: BuoysStatus) => void,
  ) {
    map.on("styledata", this.onStyle);
    this.stopImages.push(onMissingImage(map, "ef-buoy", (id) => this.drawIcon(id)));
    map.on("error", this.onError);
    map.on("click", ICONS, this.onClick);
    map.on("mouseenter", ICONS, this.onEnter);
    map.on("mouseleave", ICONS, this.onLeave);
  }

  set(enabled: boolean) {
    if (enabled === this.enabled) return;
    this.enabled = enabled;
    this.map.getContainer().dataset.buoys = enabled ? "on" : "off";
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!enabled) {
      this.remove();
      this.status({ state: "off", time: null, count: 0 });
      return;
    }
    this.status({ state: "loading", time: this.latest, count: this.count() });
    void this.load();
  }

  destroy() {
    this.enabled = false;
    if (this.timer) clearTimeout(this.timer);
    this.popup?.remove();
    this.map.off("styledata", this.onStyle);
    this.stopImages.forEach((stop) => stop());
    this.map.off("error", this.onError);
    this.map.off("click", ICONS, this.onClick);
    this.map.off("mouseenter", ICONS, this.onEnter);
    this.map.off("mouseleave", ICONS, this.onLeave);
  }

  private count() {
    return this.data?.features.length ?? 0;
  }

  private next(ms: number) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.load(), ms);
  }

  private fail() {
    this.status({ state: "error", time: this.latest, count: this.count() });
    this.next(RETRY_MS);
  }

  private async load() {
    if (!this.enabled) return;
    try {
      const res = await fetch("/api/premium/map/buoys", { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as { latest: string | null; geojson: GeoJson };
      if (!this.enabled) return;
      this.data = body.geojson;
      this.latest = body.latest;
    } catch {
      if (this.enabled) this.fail();
      return;
    }
    this.ensureLayers(true);
    this.status({ state: "ok", time: this.latest, count: this.count() });
    this.next(REFRESH_MS);
  }

  private ensureLayers(update = false) {
    if (!this.enabled || !this.data) return;
    const map = this.map;
    try {
      const src = map.getSource(SOURCE_ID) as GeoJSONSource | undefined;
      if (src) {
        if (update) src.setData(this.data as never);
        return;
      }
      map.addSource(SOURCE_ID, { type: "geojson", data: this.data as never });
      const buoysFirst = ["match", ["get", "kind"], "buoy", 0, 1] as never;
      // one icon per station: the triangle, and from zoom 5 the triangle with its id beside it, so
      // the two always show or hide together; anchored so the triangle's middle is the station
      map.addLayer({
        id: ICONS, type: "symbol", source: SOURCE_ID,
        layout: {
          "icon-image": ["step", ["zoom"], ICON, BUOY_LABEL_ZOOM, ["concat", "ef-buoyid-", ["get", "id"]]] as never,
          "icon-anchor": "left", "icon-offset": [-8, 0], "icon-padding": 1, "symbol-sort-key": buoysFirst,
        },
      });
    } catch {
      if (!this.retrying) {
        this.retrying = true;
        map.once("idle", () => {
          this.retrying = false;
          this.ensureLayers(true);
        });
      }
    }
  } // prettier-ignore

  private remove() {
    this.popup?.remove();
    if (this.map.getLayer(ICONS)) this.map.removeLayer(ICONS);
    if (this.map.getSource(SOURCE_ID)) this.map.removeSource(SOURCE_ID);
  }

  /** The station's name, MapV3's reading line and its time (text only: no HTML from the feed). */
  private open(p: Props, at: [number, number]) {
    this.popup?.remove();
    const box = document.createElement("div");
    box.dataset.testid = "buoy-popup";
    box.className = "flex max-w-[240px] flex-col gap-0.5 text-[12.5px] text-ink";
    const line = (text: string, cls: string) => {
      const el = document.createElement("span");
      el.className = cls;
      el.textContent = text;
      box.append(el);
    };
    line(`${p.id} · ${p.kind === "buoy" ? "buoy" : "coastal station"}`, "font-mono text-[11px] font-semibold text-[#1C6E9A]");
    line(p.name, "font-semibold");
    line(p.text, "");
    line(`${formatZulu(p.time)} · ${p.owner.startsWith("NOAA") ? p.owner : `NOAA ${p.owner}`}`, "text-[11px] text-muted");
    // a short map (phones): move the station up first so the whole panel fits below it (never animated)
    const h = this.map.getContainer().clientHeight;
    const y = this.map.project(at).y;
    if (h < 420 && y > h * 0.3) this.map.panBy([0, y - h * 0.22], { duration: 0 });
    // z-10: above the station markers (z-index 2–5)
    this.popup = new this.ml.Popup({ closeButton: true, maxWidth: "260px", offset: 10, className: "z-10" }).setLngLat(at).setDOMContent(box).addTo(this.map);
  } // prettier-ignore

  private drawIcon(id: string) {
    if (this.map.hasImage(id)) return;
    if (id === ICON) this.map.addImage(id, icon(null), { pixelRatio: PR });
    else if (id.startsWith("ef-buoyid-"))
      this.map.addImage(id, icon(id.slice("ef-buoyid-".length)), { pixelRatio: PR });
  }
}

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = Math.ceil(w * PR);
  c.height = Math.ceil(h * PR);
  const ctx = c.getContext("2d")!;
  ctx.scale(PR, PR);
  return { ctx, done: () => ctx.getImageData(0, 0, c.width, c.height) };
}

/** MapV3's buoy: a white triangle with a #1C6E9A outline (16 px); with an id, MapV3's id tag
 * beside it (600 10px mono, buoy blue, on a light rounded box). */
function icon(id: string | null): ImageData {
  const mono = getComputedStyle(document.body).getPropertyValue("--font-mono").trim() || "monospace";
  let w = 16;
  if (id) {
    const probe = document.createElement("canvas").getContext("2d")!;
    probe.font = `600 10px ${mono}`;
    w = 19 + Math.ceil(probe.measureText(id).width) + 6;
  }
  const c = canvas(w, 16);
  const ctx = c.ctx;
  ctx.beginPath();
  ctx.moveTo(8, 1.5);
  ctx.lineTo(14.5, 13.5);
  ctx.lineTo(1.5, 13.5);
  ctx.closePath();
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.lineJoin = "round";
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = BUOY_BLUE;
  ctx.stroke();
  if (id) {
    ctx.fillStyle = "rgba(255,255,255,.85)";
    ctx.beginPath();
    ctx.roundRect(19, 1, w - 19, 14, 3);
    ctx.fill();
    ctx.font = `600 10px ${mono}`;
    ctx.fillStyle = BUOY_BLUE;
    ctx.textBaseline = "middle";
    ctx.fillText(id, 22, 8.5);
  }
  return c.done();
} // prettier-ignore
