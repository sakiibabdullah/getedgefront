"use client";

import { useState } from "react";

import { BRAND_SLUG } from "@/lib/brand";
import { usePremiumTier } from "@/lib/premium/client";

/**
 * "Download CSV" in a section header (v3 Phase 17, Premium only; Free sees nothing). Fetches
 * /api/export/stations/{id}/{dataset} and saves the file; the daily limit (50 per account) and
 * other errors are said in words next to the button instead of downloading an error page.
 */
export function CsvDownload({
  stationId,
  dataset,
  query = "",
  what,
}: {
  stationId: string;
  dataset: "metars" | "five-minute" | "daily-summaries" | "climate";
  query?: string;
  /** for the accessible name, e.g. "METAR reports, last 7 days" */
  what: string;
}) {
  const { premium } = usePremiumTier();
  const [state, setState] = useState<"idle" | "busy" | "limit" | "error">("idle");
  if (!premium) return null;

  async function download() {
    setState("busy");
    try {
      const res = await fetch(`/api/export/stations/${stationId}/${dataset}${query ? `?${query}` : ""}`);
      if (res.status === 429) return setState("limit");
      if (!res.ok) return setState("error");
      const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? `${BRAND_SLUG}-${stationId}-${dataset}.csv`;
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setState("idle");
    } catch {
      setState("error");
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={download}
        disabled={state === "busy"}
        aria-label={`Download CSV: ${what}`}
        data-testid={`csv-${dataset}`}
        className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-[9px] border border-border bg-surface px-3 text-[13px] font-medium text-text-2 hover:text-ink disabled:cursor-wait disabled:opacity-60"
      >
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M8 2.5v8M4.5 7 8 10.5 11.5 7M3 13.5h10" />
        </svg>
        {state === "busy" ? "Preparing…" : "CSV"}
      </button>
      <span role="status" className="text-[12.5px] text-[#8A4100]">
        {state === "limit"
          ? "Daily limit reached (50 downloads). Try again tomorrow (UTC)."
          : state === "error"
            ? "Download failed. Try again."
            : ""}
      </span>
    </span>
  );
} // prettier-ignore
