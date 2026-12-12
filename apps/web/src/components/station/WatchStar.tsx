"use client";

/**
 * v4 Part A: the watchlist star next to the station name, on every station tab. Premium: toggles
 * "Add to watchlist" / "On your watchlist" (aria-pressed); at 12 stations, "Watchlist full (12)"
 * with a link to /watchlist. Free and signed out: the lock, linking to pricing (no Premium request).
 */
import Link from "next/link";
import { useState } from "react";

import { refreshPremium, usePremiumData, usePremiumTier } from "@/lib/premium/client";
import { WATCHLIST_MAX } from "@/lib/watchlist/rules";

import { LockIcon } from "../LockIcon";

const URL_IDS = "/api/premium/watchlist?only=ids";

function Star({ on }: { on: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden>
      <path d="M12 3 L14.8 8.8 L21 9.6 L16.5 14 L17.6 20.3 L12 17.3 L6.4 20.3 L7.5 14 L3 9.6 L9.2 8.8 Z" fill={on ? "#E8B23A" : "none"} stroke={on ? "#A3740B" : "#4A5552"} strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  ); // prettier-ignore
}

const btn =
  "inline-flex min-h-9 items-center gap-2 rounded-[8px] border border-[#CFD5D1] bg-surface px-3 text-[13px] font-medium text-text-2 no-underline hover:bg-[#F7F8F6]";

export function WatchStar({ stationId }: { stationId: string }) {
  const { pending, premium } = usePremiumTier();
  if (pending) return <span aria-hidden className="inline-block h-9 w-[150px]" />;
  if (!premium) {
    return (
      <Link href="/pricing" className={btn} data-testid="watch-star" data-state="locked">
        <LockIcon size={12} />Add to watchlist
      </Link>
    ); // prettier-ignore
  }
  return <PremiumStar stationId={stationId} />;
}

function PremiumStar({ stationId }: { stationId: string }) {
  const res = usePremiumData<{ max: number; ids: string[] }>(URL_IDS, true);
  const [busy, setBusy] = useState(false);
  const ids = res.data?.ids;
  if (!ids) return <span aria-hidden className="inline-block h-9 w-[150px]" />;
  const on = ids.includes(stationId);
  if (!on && ids.length >= WATCHLIST_MAX) {
    return (
      <Link href="/watchlist" className={btn} data-testid="watch-star" data-state="full">
        <Star on={false} />Watchlist full ({WATCHLIST_MAX})
      </Link>
    ); // prettier-ignore
  }
  const toggle = async () => {
    setBusy(true);
    try {
      await fetch(on ? `/api/premium/watchlist/${stationId}` : "/api/premium/watchlist", {
        method: on ? "DELETE" : "POST",
        headers: { "content-type": "application/json" },
        body: on ? undefined : JSON.stringify({ station_id: stationId }),
      });
      await Promise.all([refreshPremium(URL_IDS), refreshPremium("/api/premium/watchlist")]);
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" aria-pressed={on} disabled={busy} onClick={() => void toggle()} className={btn} data-testid="watch-star" data-state={on ? "on" : "off"}>
      <Star on={on} />{on ? "On your watchlist" : "Add to watchlist"}
    </button>
  ); // prettier-ignore
}
