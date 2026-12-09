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

import { type BuoyDetailResponse, detailLines, newestTime } from "@/lib/buoy-detail";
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
      return el;
    };
    line(`${p.id} · ${p.kind === "buoy" ? "buoy" : "coastal station"}`, "font-mono text-[11px] font-semibold text-[#1C6E9A]");
    line(p.name.replace(/^\d+\s+-\s+/, ""), "font-semibold"); // NOS names start with the gauge number
    const summary = line(p.text, "");
    const owner = p.owner.startsWith("NOAA") ? p.owner : `NOAA ${p.owner}`;
    const foot = line(`${formatZulu(p.time)} · ${owner}`, "text-[11px] text-muted");
    void this.fillDetail(p.id, box, summary, foot, owner);
    // a short map (phones): move the station up first so the whole panel fits below it (never animated)
    const h = this.map.getContainer().clientHeight;
    const y = this.map.project(at).y;
    if (h < 420 && y > h * 0.3) this.map.panBy([0, y - h * 0.22], { duration: 0 });
    // z-10: above the station markers (z-index 2–5)
    this.popup = new this.ml.Popup({ closeButton: true, maxWidth: "260px", offset: 10, className: "z-10" }).setLngLat(at).setDOMContent(box).addTo(this.map);
  } // prettier-ignore

  /** Everything the station reported (its own NDBC file), in place of the one-line summary, and
   * 24 hours of sea and air temperature. If it can't be fetched the summary stays. */
  private async fillDetail(id: string, box: HTMLElement, summary: HTMLElement, foot: HTMLElement, owner: string) {
    let d: BuoyDetailResponse;
    try {
      const res = await fetch(`/api/premium/map/buoys/${encodeURIComponent(id)}`, { cache: "no-store" });
      if (!res.ok) return;
      d = (await res.json()) as BuoyDetailResponse;
    } catch {
      return;
    }
    if (!box.isConnected) return;
    const lines = detailLines(d);
    if (!lines.length) return;
    box.dataset.detail = "on";
    const list = document.createElement("span");
    list.className = "flex flex-col gap-0.5";
    list.dataset.testid = "buoy-detail";
    for (const t of lines) {
      const el = document.createElement("span");
      el.textContent = t;
      list.append(el);
    }
    summary.replaceWith(list);
    // short maps (phones): no chart, so the panel fits on screen
    const short = this.map.getContainer().clientHeight < 420;
    const chart = short ? null : tempChart(d.series);
    if (chart) box.insertBefore(chart, foot);
    const t = newestTime(d);
    foot.textContent = `${t ? `Latest ${formatZulu(t)} · ` : ""}${owner} · values from the last 3 h`;
    this.fitPopup();
  } // prettier-ignore

  /** Moves the map (never animated) so the whole popup is inside it, after it grew. */
  private fitPopup() {
    const el = this.popup?.getElement();
    if (!el) return;
    const box = el.getBoundingClientRect();
    const map = this.map.getContainer().getBoundingClientRect();
    const pad = 8;
    const down = box.bottom + pad - map.bottom;
    const up = map.top + pad - box.top;
    const dy = down > 0 ? Math.min(down, Math.max(0, -up)) : up > 0 ? -up : 0;
    if (dy) this.map.panBy([0, dy], { duration: 0 });
  }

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

/** A small chart of sea (blue) and air (grey) temperature over 24 hours, with its range in words. */
function tempChart(series: BuoyDetailResponse["series"]): HTMLElement | null {
  const pts = series.filter((r) => r.sea_f !== null || r.air_f !== null);
  if (pts.length < 2) return null;
  const NS = "http://www.w3.org/2000/svg";
  const W = 230, H = 48, P = 3; // prettier-ignore
  const vals = pts.flatMap((r) => [r.sea_f, r.air_f]).filter((v): v is number => v !== null);
  const lo = Math.min(...vals), hi = Math.max(...vals); // prettier-ignore
  const t0 = Date.parse(pts[0]!.time), t1 = Date.parse(pts.at(-1)!.time); // prettier-ignore
  const x = (t: string) => P + ((Date.parse(t) - t0) / Math.max(1, t1 - t0)) * (W - 2 * P);
  const y = (v: number) => P + (1 - (v - lo) / Math.max(1, hi - lo)) * (H - 2 * P);
  const wrap = document.createElement("span");
  wrap.className = "mt-1 flex flex-col gap-0.5";
  wrap.dataset.testid = "buoy-chart";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("width", String(W));
  svg.setAttribute("height", String(H));
  svg.setAttribute("aria-hidden", "true");
  const words: string[] = [];
  for (const [k, colour, name] of [["sea_f", "#1C6E9A", "sea"], ["air_f", "#A39A88", "air"]] as const) {
    const s = pts.filter((r) => r[k] !== null);
    if (s.length < 2) continue;
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", s.map((r, i) => `${i ? "L" : "M"}${x(r.time).toFixed(1)},${y(r[k]!).toFixed(1)}`).join(""));
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", colour);
    path.setAttribute("stroke-width", "2");
    svg.append(path);
    const v = s.map((r) => r[k]!);
    words.push(`${name} ${Math.min(...v)}–${Math.max(...v)}°F`);
  }
  if (!words.length) return null;
  const cap = document.createElement("span");
  cap.className = "text-[11px] text-muted";
  cap.textContent = `Last 24 h: ${words.join(", ")} (blue sea, grey air)`;
  wrap.append(svg, cap);
  return wrap;
} // prettier-ignore
