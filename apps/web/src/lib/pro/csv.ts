/**
 * CSV downloads (v3 Phase 17 part 2; Premium and Pro + API, 50 a day per account). Pure: the
 * station page's data, flattened to one row per report / reading / day. Each file starts with
 * one `#` line naming the station, the data, the generation time and the sources (with their
 * credits, e.g. "public domain"), then a header row. RFC 4180: CRLF, quotes doubled. Text that
 * a spreadsheet would run as a formula (= + - @ at the start) gets a leading apostrophe.
 */
import { BRAND_NAME } from "@/lib/brand";

import { credit, ENDPOINTS } from "./routes";

type Row = Record<string, unknown>;
interface Column {
  header: string;
  get: (r: Row) => unknown;
}

const at = (r: Row, path: string): unknown =>
  path
    .split(".")
    .reduce<unknown>((v, k) => (v && typeof v === "object" ? (v as Row)[k] : undefined), r);
const col = (header: string, path = header): Column => ({ header, get: (r) => at(r, path) });

export interface Dataset {
  /** the Pro + API endpoint it is built from (same upstream, params and sources) */
  pattern: string;
  label: (params: URLSearchParams) => string;
  rows: (data: Row) => Row[];
  columns: Column[];
}

export const DATASETS: Record<string, Dataset> = {
  metars: {
    pattern: "stations/:id/metars",
    label: (p) => `METAR and SPECI reports, last ${p.get("hours")} hours, newest first`,
    rows: (d) => (d.reports as Row[]) ?? [],
    columns: [
      col("observed_at"), col("report_type"), col("temp_c"), col("temp_f"), col("dewpt_c"),
      col("dewpt_f"), col("rh_computed"), col("wind_dir_deg"), col("wind_kt"), col("gust_kt"),
      col("vis_mi"), col("altim_inhg"), col("slp_hpa"), col("is_correction"), col("superseded"),
      col("raw_text"),
    ],
  },
  "five-minute": {
    pattern: "stations/:id/five-minute",
    label: (p) => `5-minute ASOS readings (not official METARs), last ${p.get("hours")} hours, oldest first`,
    rows: (d) => (d.readings as Row[]) ?? [],
    columns: [
      col("observed_at"), col("temp_c"), col("temp_f", "temp.f_rounded"), col("temp_precision"),
      col("dewpt_c"), col("wind_dir_deg"), col("wind_kt"), col("gust_kt"), col("vis_mi"),
      col("altim_inhg"), col("precip_in"), col("qc_temp"), col("qc_failed"),
    ],
  },
  "daily-summaries": {
    pattern: "stations/:id/daily-history",
    label: (p) => `Daily Climate Reports (CLI) and ASOS Daily Summaries (DSM), last ${p.get("days")} climate days (local standard time), newest first`,
    rows: (d) => (d.rows as Row[]) ?? [],
    columns: [
      col("climate_date", "covers.date"), col("product"), col("status"), col("kind", "covers.kind"),
      col("max_f"), col("max_time_local"), col("min_f"), col("min_time_local"),
      { header: "precip_in", get: (r) => (r.precip_trace ? "T" : r.precip_in) },
      col("normal_high_f"), col("normal_low_f"), col("issued_at"), col("product_id"),
      col("source", "source_label"),
    ],
  },
  climate: {
    pattern: "stations/:id/climate",
    label: (p) => `Daily high vs the 1991-2020 normal (${p.get("range") === "12m" ? "last 12 months" : "this year"})`,
    rows: (d) => (d.calendar as Row[]) ?? [],
    columns: [col("date"), col("high_f", "hi"), col("normal_high_f", "normal_hi"), col("departure_f", "diff")],
  },
}; // prettier-ignore

export function cell(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = typeof v === "string" ? v : typeof v === "object" ? JSON.stringify(v) : String(v);
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(
  dataset: Dataset,
  data: Row,
  meta: { stationId: string; params: URLSearchParams; generatedAt: Date },
): string {
  const endpoint = ENDPOINTS.find((e) => e.pattern === dataset.pattern)!;
  const sources = endpoint.sources
    .map(credit)
    .map((s) => `${s.name} (${s.credit.replace(/\.$/, "")})`)
    .join("; ");
  const head = `# ${BRAND_NAME} export: ${meta.stationId}, ${dataset.label(meta.params)}. Generated ${meta.generatedAt.toISOString()}. Sources: ${sources}.`;
  const lines = [
    head.replace(/\s+/g, " "), // a comment line, not a record: tools skip it whole (comment="#")
    dataset.columns.map((c) => cell(c.header)).join(","),
    ...dataset.rows(data).map((r) => dataset.columns.map((c) => cell(c.get(r))).join(",")),
  ];
  return lines.join("\r\n") + "\r\n";
}
