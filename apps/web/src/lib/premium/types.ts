/**
 * Premium 5-minute payloads (v2 Phase 10), as the internal API sends them through the entitled
 * /api/premium/* routes (services/api/src/edgefront_api/schemas.py, "Premium: 5-minute data").
 */
import type { TempValue } from "@/lib/temp";
import type {
  ClimateDay,
  DailySummaryRow,
  DataStatus,
  HighSoFar,
  LowSoFar,
  MetarBrief,
  MetarOut,
} from "@/lib/types";

export interface HfSourceRef {
  source: string;
  producer: string;
  attribution: string;
  last_success_at: string | null;
}

export interface HfReading {
  observed_at: string;
  age_minutes: number;
  /** null when the value is missing or off its grid (then only temp_c is shown) */
  temp: TempValue | null;
  temp_c: number | null;
  temp_precision: "whole_c" | "tenths_c" | "off_grid" | null;
  dewpt_c: number | null;
  wind_dir_deg: number | null;
  wind_kt: number | null;
  gust_kt: number | null;
  altim_inhg: number | null;
  vis_mi: number | null;
  precip_in: number | null;
  /** MADIS data descriptor for temperature (V, Q, X, …) */
  qc_temp: string | null;
  /** X, Q or B: left out of the high/low */
  qc_failed: boolean;
  qc: Record<string, unknown> | null;
  revision: number;
  /** the record exactly as transmitted (MADIS LDAD record, not a METAR); null before Phase 10b */
  raw_message?: string | null;
  sky?: { cover: string; base_ft: number | null }[] | null;
  pres_wx?: string | null;
  received_at: string | null;
  ingested_at: string;
}

export interface HfExtreme {
  value_c: number;
  precision: "whole_c" | "tenths_c";
  observed_at: string;
  temp: TempValue;
}

export interface HfSoFar {
  high: HfExtreme | null;
  low: HfExtreme | null;
  readings: number;
  used: number;
  excluded_qc_count: number;
  excluded_off_grid_count: number;
  missing_temp_count: number;
}

export interface MetarSide {
  latest: MetarBrief | null;
  high_so_far: HighSoFar | null;
  low_so_far: LowSoFar | null;
}

export interface HfSeriesResponse {
  generated_at: string;
  station_id: string;
  hours: number;
  stale_after_minutes?: number;
  in_feed: boolean;
  source: HfSourceRef;
  /** oldest first */
  readings: HfReading[];
}

export interface HfCurrentResponse {
  generated_at: string;
  station_id: string;
  status: DataStatus;
  stale_after_minutes: number;
  in_feed: boolean;
  source: HfSourceRef;
  latest: HfReading | null;
  so_far: HfSoFar;
  metar: MetarSide;
  climate_day: ClimateDay;
}

export interface MapStation {
  station_id: string;
  name: string;
  city: string;
  state: string;
  tz: string;
  lat: number | null;
  lon: number | null;
  venues: ("kalshi" | "polymarket" | "polymarket_us" | "robinhood")[];
  status: DataStatus;
  in_feed: boolean;
  hf_latest: HfReading | null;
  hf_so_far: HfSoFar;
  metar: MetarSide;
  /** v3 Phase 12: change over the last 30 minutes (METAR + 5-minute), null when not computable */
  change_30?: NearbyChange | null;
}

export interface MapResponse {
  generated_at: string;
  source: HfSourceRef;
  stations: MapStation[];
}

// ---------------------------------------------------------------- v3 Phase 12: nearby stations

export type NearbySource = "metar" | "speci" | "hfmetar";

export interface NearbyWind {
  /** direction the wind blows from; null = calm / variable / missing */
  dir_deg: number | null;
  kt: number | null;
  gust_kt: number | null;
  variable: boolean;
}

export interface NearbyReading {
  source: NearbySource;
  observed_at: string;
  age_minutes: number;
  temp: TempValue;
  wind: NearbyWind;
}

export interface NearbyChange {
  /** unrounded difference, °F */
  f: number;
  f_rounded: number;
  minutes: number;
  from_source: NearbySource;
  from_observed_at: string;
}

export interface NearbyExtreme {
  temp: TempValue;
  observed_at: string;
  source: NearbySource;
}

export interface NearbyStation {
  station_id: string;
  name: string;
  is_settlement: boolean;
  also_settlement: boolean;
  distance_km: number;
  bearing_deg: number | null;
  compass: string | null;
  upwind: boolean;
  network: string | null;
  five_minute: boolean | null;
  latest: NearbyReading | null;
  change_30: NearbyChange | null;
  high_so_far: NearbyExtreme | null;
  low_so_far: NearbyExtreme | null;
  no_recent_reading: boolean;
  /** v4.1 Nearby detail (the tab's response only) */
  vs_settlement?: number | null;
  detail?: NearbyMetarDetail | null;
  events?: NearbyEvent[];
}

/** v4.1: the station's latest METAR/SPECI, decoded. */
export interface NearbyMetarDetail {
  observed_at: string;
  report_type: "METAR" | "SPECI";
  raw: string;
  temp: TempValue | null;
  dewpt_f: number | null;
  dewpt_f_exact: number | null;
  dewpt_precision: "tenths" | "whole" | null;
  rh: number | null;
  wind_dir_deg: number | null;
  wind_kt: number | null;
  gust_kt: number | null;
  wind_variable: boolean;
  wind_var_from: number | null;
  wind_var_to: number | null;
  peak_wind: { dir_deg: number; kt: number; at: string | null } | null;
  vis_mi: number | null;
  weather: { code: string; text: string }[];
  sky: { cover: string; base_ft: number | null; type?: string | null }[];
  clouds: { cover: string; base_ft: number | null; kind: "ceiling" | "lowest" } | null;
  pressure_hpa: number | null;
  pressure_source: "slp" | "altimeter" | null;
  pressure_change_3h: { hpa: number; source: "reports" | "5appp"; since: string | null } | null;
  precip_1h_in: number | null;
  precip_1h_trace: boolean;
}

export type NearbyEventKind = "precip" | "wind" | "temp" | "pressure" | "sky";
export interface NearbyEvent {
  at: string;
  station_ids: string[];
  kind: NearbyEventKind;
  text: string;
  report_type: "METAR" | "SPECI";
}

export interface NearbySeries {
  station_id: string;
  source: "hfmetar" | "metar";
  points: { t: string; f: number }[];
}

export interface NearbySummary {
  range_lo: number | null;
  range_hi: number | null;
  range_count: number;
  warmest: string[];
  warmest_f: number | null;
  warmest_vs_settlement: number | null;
  upwind: string[];
  upwind_basis: "wind" | "calm" | "variable" | "missing";
  precip: { station_id: string; text: string; since: string | null }[];
}

export interface NearbyResponse {
  generated_at: string;
  station_id: string;
  approved: boolean;
  order: {
    basis: "wind" | "calm" | "variable" | "missing";
    note: string | null;
    wind_from_deg: number | null;
    wind_kt: number | null;
  };
  stations: NearbyStation[];
  notice: { station_id: string; text: string } | null;
  /** v4.1 Nearby detail */
  summary?: NearbySummary | null;
  series?: NearbySeries[];
  events?: NearbyEvent[];
}

export interface MapNearbyStation {
  station_id: string;
  name: string;
  lat: number;
  lon: number;
  settlements: string[];
  also_settlement: boolean;
  latest: NearbyReading | null;
  change_30: NearbyChange | null;
  no_recent_reading: boolean;
}

export interface MapNearbyResponse {
  generated_at: string;
  stations: MapNearbyStation[];
}

/** v3 Phase 13: /api/premium/stations/{id}/climate?range=year|12m */
export interface GlanceDay {
  date: string;
  hi: number | null;
  lo: number | null;
  normal_hi: number | null;
  normal_lo: number | null;
  record_hi: number | null;
  record_lo: number | null;
}
export interface ClimateChartsResponse {
  generated_at: string;
  station_id: string;
  range: "year" | "12m";
  start: string;
  end: string;
  latest_day: string | null;
  source_sid: string | null;
  threaded: boolean;
  since: string | null;
  glance: {
    days: GlanceDay[];
    mean_departure_hi: number | null;
    warmer_both: number;
    colder_both: number;
    records_hi: string[];
    records_lo: string[];
  };
  how_often: {
    first_year: number;
    last_year: number;
    window_start: string;
    window_end: string;
    days: number;
    bins: [number, number][];
    threshold_f: number | null;
    threshold_basis: "high_so_far" | "normal_high" | null;
    high_so_far_f: number | null;
    normal_high_f: number | null;
    at_or_above: number;
    most_common: number | null;
  };
  warmest: {
    month: number;
    since: number | null;
    top: [number, number][];
    so_far_days: number;
    so_far_avg: number | null;
    so_far_rank: number | null;
  };
  months: {
    year: number;
    month: number;
    normal_avg_hi: number | null;
    avg_hi: number | null;
    days: number;
    partial: boolean;
  }[];
  calendar: { date: string; hi: number | null; normal_hi: number | null; diff: number | null }[];
}

// ---------------------------------------------------------------- v3 Phase 14: forecasts

export interface NbmRangesResponse {
  generated_at: string;
  station_id: string;
  cycle_time: string | null;
  days: {
    date: string;
    kind: "high" | "low";
    cycle_time: string;
    period_end: string;
    percentiles: { mean: number | null; sd: number | null; p10: number; p25: number; p50: number; p75: number; p90: number }; // prettier-ignore
    chances: { lo: number | null; hi: number | null; percent: number }[];
  }[];
  label: string;
  caveat: string;
  method: string;
  daytime_match: { days: number; percent: number | null; window_local: [string, string] } | null;
}

export interface Score {
  days: number;
  cli_days: number;
  bias: number | null;
  mae: number | null;
  within2: number | null;
}

export interface AccuracyResponse {
  generated_at: string;
  station_id: string;
  min_days: number;
  rows: { source: string; label: string; lead_days: number; kind: "high" | "low"; last30: Score; last90: Score }[]; // prettier-ignore
  method: string;
}

export interface RiseResponse {
  generated_at: string;
  station_id: string;
  climate_date: string;
  high_so_far_f: number | null;
  high_so_far_exact_f: number | null;
  high_so_far_at: string | null;
  metar_high_f: number | null;
  five_minute_high_f: number | null;
  sources: { source: "nbm" | "hrrr"; label: string; run_time: string | null; max_remaining_f: number | null; at: string | null; rise_f: number | null }[]; // prettier-ignore
  typical_high_time: {
    month: number;
    days: number;
    median_local: string | null;
    range_local: [string, string] | null;
    range80_local: [string, string] | null;
    before_sunrise_percent: number | null;
    sunrise_local: string | null;
  };
  note: string;
}

export interface EvolutionResponse {
  generated_at: string;
  station_id: string;
  source: string;
  days: { date: string; kind: "high" | "low"; points: { issued_at: string; value_f: number }[] }[];
}

// ---------------------------------------------------------------- v3 Phase 15: rain and snow

export interface Amount {
  inches: number | null;
  trace: boolean;
  shown: string; // "0.12", "T" or "missing"
}

export interface PrecipResponse {
  generated_at: string;
  station_id: string;
  climate_date: string;
  today_metar: { amount: Amount; reports: number; with_group: number; last_at: string | null; source: string }; // prettier-ignore
  today_cli: { date: string; kind: string | null; issued_at: string; precip: Amount; snow: Amount | null } | null; // prettier-ignore
  yesterday_cli: { date: string; kind: string | null; issued_at: string; precip: Amount; snow: Amount | null } | null; // prettier-ignore
  month_precip: {
    through: string | null;
    ours: Amount;
    days_counted: number;
    days_missing: string[];
    cli: Amount | null;
    matches: boolean | null;
  };
  month_snow_cli: Amount | null;
  trace_rule: string;
  days: { date: string; precip: Amount; final: boolean; snow: Amount | null; snow_depth: Amount | null }[]; // prettier-ignore
  normal: { to_date_in: number | null; month_in: number | null; source: string } | null;
}

export interface RadarResponse {
  station_id: string;
  frames: string[]; // ISO times, oldest first
  bbox: [number, number, number, number]; // lon/lat: west, south, east, north
  km_per_px: number;
  source: string;
}

/** v3 Phase 16: the station page's satellite loop. */
export interface CloudLoopResponse {
  station_id: string;
  frames: string[]; // ISO times, oldest first
  sun: number[]; // the sun's height (°) at the station for each frame
  bbox: [number, number, number, number];
  km_per_px: number;
  source: { ir: string; vis: string };
}

/** v4 Part B: GET /api/premium/stations/{id}/sky (services/api sky_api.py). */
export type SkyCover = "CLR" | "FEW" | "SCT" | "BKN" | "OVC" | "VV";
export interface SkyCoverOut {
  cover: SkyCover;
  group: string;
  observed_at: string;
  report_type: "METAR" | "SPECI";
}
export interface SkyHour {
  start: string;
  observed: SkyCoverOut | null;
  nbm_sky_pct: number | null;
  nbm_temp_f: number | null;
}
export interface SkyResponse {
  generated_at: string;
  station_id: string;
  climate_day_start: string;
  climate_day_end: string;
  sky_now: SkyCoverOut | null;
  hours: SkyHour[];
  observed_temps: { observed_at: string; temp: import("@/lib/temp").TempValue }[];
  nbm_rest_of_day: { min_pct: number; max_pct: number; peak_at: string } | null;
  nbm_cycle: string | null;
  usual_high: {
    month: number;
    start_minute: number;
    end_minute: number;
    days: number;
    first_year: number;
    last_year: number;
    source: string;
  } | null;
  source: string;
}

/** v4 Part C: GET /api/premium/stations/{id}/history?date= (services/api history_api.py). */
export interface HistoryProduct {
  product: "CLI" | "DSM";
  kind: string | null;
  issued_at: string | null;
  is_correction: boolean;
  product_id: string | null;
  raw_text: string | null;
}
export interface HistoryPoint {
  observed_at: string;
  temp: TempValue | null;
  temp_c: number | null;
  qc_failed: boolean;
  dewpt_c: number | null;
  wind_dir_deg: number | null;
  wind_kt: number | null;
  gust_kt: number | null;
  raw_message: string | null;
}
export interface HistoryForecast {
  source: string;
  label: string;
  value_f: number;
  issued_at: string;
}
export interface HistoryResponse {
  generated_at: string;
  station_id: string;
  date: string;
  is_today: boolean;
  tz: string;
  day_start: string;
  day_end: string;
  cli: DailySummaryRow;
  products: HistoryProduct[];
  highest_metar: MetarBrief | null;
  highest_five_minute: HfExtreme | null;
  five_minute: "ok" | "not_kept" | "not_in_feed" | "none";
  metars: MetarOut[];
  readings: HistoryPoint[];
  forecasts: HistoryForecast[];
  nbm: {
    lo: number | null;
    hi: number | null;
    percent: number;
    cycle_time: string;
    caveat: string;
  } | null;
  retention: {
    metar: "forever";
    cli_dsm: "forever";
    five_minute_days: number;
    forecast_days: number;
    collecting_since: string | null;
  };
}
/** Free: GET /api/stations/{id}/history-free?date= */
export interface HistoryFreeResponse {
  station_id: string;
  date: string;
  is_today: boolean;
  tz: string;
  cli: DailySummaryRow;
}
