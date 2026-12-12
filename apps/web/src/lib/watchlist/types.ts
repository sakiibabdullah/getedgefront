/** v4 Part A: GET /api/premium/watchlist (the internal API's WatchlistResponse plus the list). */
import type { TempValue } from "@/lib/temp";

type Source = "metar" | "speci" | "hfmetar";

export interface WatchCard {
  station_id: string;
  name: string;
  city: string;
  state: string;
  tz: string;
  role: "settlement" | "nearby";
  venues: ("kalshi" | "polymarket" | "robinhood" | "polymarket_us")[];
  latest: { source: Source; observed_at: string; age_minutes: number; temp: TempValue } | null;
  high_so_far: { temp: TempValue; observed_at: string; source: Source } | null;
  low_so_far: { temp: TempValue; observed_at: string; source: Source } | null;
  change_30: { f: number; f_rounded: number; minutes: number } | null;
  series: { observed_at: string; f_exact: number; source: Source }[];
  nbm: { date: string; lo: number | null; hi: number | null; percent: number; cycle_time: string } | null; // prettier-ignore
  rain_today: { inches: number | null; trace: boolean; shown: string } | null;
  rain_last_at: string | null;
  upwind: { kind: "drop" | "turn"; station_id: string; text: string } | null;
  updated_at: string | null;
  stale: boolean;
  source: string;
}

export interface WatchlistResponse {
  max: number;
  ids: string[];
  cards: WatchCard[];
  generated_at?: string;
}
