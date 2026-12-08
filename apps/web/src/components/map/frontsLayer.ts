/**
 * Fronts on the live map (v3 Phase 16): WPC's latest surface analysis (every 3 hours) as lines with
 * the usual symbols, and highs and lows as H / L with their pressure. MapV3 draws a front as a navy
 * line (#1D4E89) with teeth; the other kinds use the design's palette in the same style:
 *   cold        navy line, triangles
 *   warm        red-brown line (#B2450D), half circles
 *   stationary  red-brown line with navy dashes; triangles and half circles on opposite sides
 *   occluded    purple line (#6B4C9A), triangles and half circles on the same side
 *   trough      dashed amber line (#A35F00), no symbols
 * WPC lists each front's points so its symbols go on the LEFT of the direction of the points; a
 * symbol drawn "up" in its icon lands there when MapLibre lays it along the line.
 *
 * Drawn on the map itself (GeoJSON + layers), so it moves with the map and costs one small request
 * per 10 minutes. A failure never touches the base map (LiveMap ignores errors from "ef-" sources).
 */
import type { GeoJSONSource, Map as MlMap } from "maplibre-gl";

import { onMissingImage } from "./mapImages";
import type { PictureStatus } from "./pictureLayer";

export const FRONT_COLORS = {
  cold: "#1D4E89",
  warm: "#B2450D",
  occluded: "#6B4C9A",
  trough: "#A35F00",
} as const;
const SOURCE_ID = "ef-fronts";
const LINE = "ef-fronts-line";
const TROUGH = "ef-fronts-trough";
const STN_DASH = "ef-fronts-stationary-dash";
const TEETH = "ef-fronts-teeth";
const CENTRES = "ef-fronts-centres";
const LAYERS = [LINE, TROUGH, STN_DASH, TEETH, CENTRES];
const REFRESH_MS = 10 * 60_000;
const RETRY_MS = 30_000;
const PR = 2; // icon pixel ratio

type GeoJson = { type: "FeatureCollection"; features: unknown[] };

export class FrontsLayer {
  private enabled = false;
  private data: GeoJson | null = null;
  private valid: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private retrying = false;
  private readonly onStyle = () => this.ensureLayers();
  private readonly stopImages: (() => void)[] = [];
  private readonly onError = (e: object) => {
    if ((e as { sourceId?: string }).sourceId === SOURCE_ID && this.enabled) this.fail();
  };

  constructor(
    private map: MlMap,
    private status: (s: PictureStatus) => void,
  ) {
    map.on("styledata", this.onStyle);
    this.stopImages.push(onMissingImage(map, "ef-tooth-", (id) => this.drawIcon(id)));
    this.stopImages.push(onMissingImage(map, "ef-hl-", (id) => this.drawIcon(id)));
    map.on("error", this.onError);
  }

  set(enabled: boolean) {
    if (enabled === this.enabled) return;
    this.enabled = enabled;
    this.map.getContainer().dataset.fronts = enabled ? "on" : "off";
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!enabled) {
      this.remove();
      this.status({ state: "off", time: null });
      return;
    }
    this.status({ state: "loading", time: this.valid });
    void this.load();
  }

  destroy() {
    this.enabled = false;
    if (this.timer) clearTimeout(this.timer);
    this.map.off("styledata", this.onStyle);
    this.stopImages.forEach((stop) => stop());
    this.map.off("error", this.onError);
  }

  private next(ms: number) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.load(), ms);
  }

  private fail() {
    this.status({ state: "error", time: this.valid });
    this.next(RETRY_MS);
  }

  private async load() {
    if (!this.enabled) return;
    try {
      const res = await fetch("/api/premium/map/fronts", { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as { valid: string; geojson: GeoJson };
      if (!this.enabled) return;
      this.data = body.geojson;
      this.valid = body.valid;
    } catch {
      if (this.enabled) this.fail();
      return;
    }
    this.ensureLayers(true);
    this.status({ state: "ok", time: this.valid });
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
      // under the base map's place names; the H and L on top of everything
      const firstLabel = map.getStyle().layers?.find((l) => l.type === "symbol" && !l.id.startsWith("ef-"))?.id;
      const isLine = ["==", ["geometry-type"], "LineString"] as never;
      const kind = (...k: string[]) => ["in", ["get", "kind"], ["literal", k]] as never;
      map.addLayer({
        id: LINE, type: "line", source: SOURCE_ID, filter: ["all", isLine, kind("cold", "warm", "stationary", "occluded")] as never,
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-width": 2.5, "line-color": ["match", ["get", "kind"], "cold", FRONT_COLORS.cold, "occluded", FRONT_COLORS.occluded, FRONT_COLORS.warm] as never },
      }, firstLabel);
      map.addLayer({
        id: STN_DASH, type: "line", source: SOURCE_ID, filter: ["all", isLine, kind("stationary")] as never,
        paint: { "line-width": 2.5, "line-color": FRONT_COLORS.cold, "line-dasharray": [5, 5] },
      }, firstLabel);
      map.addLayer({
        id: TROUGH, type: "line", source: SOURCE_ID, filter: ["all", isLine, kind("trough")] as never,
        paint: { "line-width": 1.6, "line-color": FRONT_COLORS.trough, "line-dasharray": [3, 2] },
      }, firstLabel);
      map.addLayer({
        id: TEETH, type: "symbol", source: SOURCE_ID, filter: ["all", isLine, kind("cold", "warm", "stationary", "occluded")] as never,
        layout: {
          "symbol-placement": "line", "symbol-spacing": 64, "icon-image": ["concat", "ef-tooth-", ["get", "kind"]] as never,
          "icon-rotation-alignment": "map", "icon-keep-upright": false, "icon-allow-overlap": true, "icon-ignore-placement": true,
        },
      }, firstLabel);
      map.addLayer({
        id: CENTRES, type: "symbol", source: SOURCE_ID, filter: ["==", ["geometry-type"], "Point"] as never,
        layout: { "icon-image": ["concat", "ef-hl-", ["get", "kind"], "-", ["to-string", ["get", "hPa"]]] as never, "icon-allow-overlap": true },
      });
    } catch {
      // the style is still being (re)built: try again once the map has settled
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
    for (const id of LAYERS) if (this.map.getLayer(id)) this.map.removeLayer(id);
    if (this.map.getSource(SOURCE_ID)) this.map.removeSource(SOURCE_ID);
  }

  /** Front symbols and H / L labels, drawn when the map first needs them. */
  private drawIcon(id: string) {
    if (this.map.hasImage(id)) return;
    let img: ImageData | null = null;
    if (id.startsWith("ef-tooth-")) img = tooth(id.slice("ef-tooth-".length));
    else if (id.startsWith("ef-hl-")) {
      const [, , kind, hPa] = id.split("-");
      if ((kind === "high" || kind === "low") && hPa) img = centre(kind, hPa);
    }
    if (img) this.map.addImage(id, img, { pixelRatio: PR });
  }
}

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w * PR;
  c.height = h * PR;
  const ctx = c.getContext("2d")!;
  ctx.scale(PR, PR);
  return { ctx, done: () => ctx.getImageData(0, 0, c.width, c.height) };
}

/** The line runs through the icon's middle (y = 10); "up" is the left of the line's direction. */
function tooth(kind: string): ImageData | null {
  const tri = (ctx: CanvasRenderingContext2D, x: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x - 7, 10);
    ctx.lineTo(x, 1);
    ctx.lineTo(x + 7, 10);
    ctx.closePath();
    ctx.fill();
  };
  const half = (ctx: CanvasRenderingContext2D, x: number, color: string, down = false) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, 10, 6.5, down ? 0 : Math.PI, down ? Math.PI : 2 * Math.PI);
    ctx.closePath();
    ctx.fill();
  };
  if (kind === "cold" || kind === "warm") {
    const { ctx, done } = canvas(20, 20);
    if (kind === "cold") tri(ctx, 10, FRONT_COLORS.cold);
    else half(ctx, 10, FRONT_COLORS.warm);
    return done();
  }
  if (kind === "stationary" || kind === "occluded") {
    const { ctx, done } = canvas(40, 20);
    const st = kind === "stationary";
    tri(ctx, 10, st ? FRONT_COLORS.cold : FRONT_COLORS.occluded);
    half(ctx, 30, st ? FRONT_COLORS.warm : FRONT_COLORS.occluded, st);
    return done();
  }
  return null;
}

/** "H" or "L" with the pressure under it, in the page's font, with a white halo. */
function centre(kind: "high" | "low", hPa: string): ImageData {
  const { ctx, done } = canvas(40, 36);
  const font = getComputedStyle(document.body).fontFamily || "sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "rgba(255,255,255,.92)";
  ctx.fillStyle = kind === "high" ? FRONT_COLORS.cold : FRONT_COLORS.warm;
  for (const [text, size, y] of [
    [kind === "high" ? "H" : "L", 20, 19],
    [hPa, 11, 32],
  ] as const) {
    ctx.font = `700 ${size}px ${font}`;
    ctx.lineWidth = 3;
    ctx.strokeText(text, 20, y);
    ctx.fillText(text, 20, y);
  }
  return done();
}
