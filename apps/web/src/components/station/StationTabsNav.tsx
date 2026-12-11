"use client";

/**
 * The station tab bar (owner 2026-12-09, design StationTabs.dc.html): real links, one URL per tab,
 * `aria-current="page"` on the open one. The PREMIUM tag shows on Premium tabs for free and
 * signed-out visitors only (after the session is known, so a Premium viewer never sees it flash).
 * On phones the bar scrolls sideways and keeps the open tab in view.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

import { usePremiumTier } from "@/lib/premium/client";
import { tabHref, tabsFor } from "@/lib/station-tabs";

export function StationTabsNav({ stationId }: { stationId: string }) {
  const path = usePathname();
  const { pending, premium } = usePremiumTier();
  const nav = useRef<HTMLElement>(null);
  const tabs = tabsFor(stationId);
  const current =
    tabs.find((t) => t.slug && path.startsWith(tabHref(stationId, t.slug))) ?? tabs[0]!;

  // keep the open tab in view in the sideways-scrolling bar (without scrolling the page)
  useEffect(() => {
    const el = nav.current;
    const a = el?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!el || !a || el.scrollWidth <= el.clientWidth) return;
    const left = a.offsetLeft - el.offsetLeft;
    if (left < el.scrollLeft || left + a.offsetWidth > el.scrollLeft + el.clientWidth) {
      el.scrollLeft = Math.max(0, left - (el.clientWidth - a.offsetWidth) / 2);
    }
  }, [path]);

  return (
    <nav ref={nav} aria-label="Station sections" data-testid="station-tabs" className="-mb-px flex overflow-x-auto [scrollbar-width:none]">
      {tabs.map((t) => {
        const on = t.key === current.key;
        return (
          <Link key={t.key} href={tabHref(stationId, t.slug)} aria-current={on ? "page" : undefined}
            className={`mr-[22px] inline-flex flex-none items-center gap-[7px] border-b-[3px] px-1 py-3 text-[15px] whitespace-nowrap no-underline ${on ? "border-brand font-semibold text-ink" : "border-transparent font-medium text-muted hover:text-ink"}`}>
            {t.label}
            {t.premium && !pending && !premium ? (
              <span className="rounded-full bg-[#FFF1E2] px-1.5 py-0.5 text-[10px] font-semibold tracking-[.04em] text-[#8A4100]">PREMIUM</span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  ); // prettier-ignore
}
