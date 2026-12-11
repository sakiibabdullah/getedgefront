"use client";

/**
 * Old links into the one-page station page (e.g. /station/KMIA#nearby, #rain, #forecasts) go on to
 * the tab that now holds that section (owner 2026-12-09). A hash never reaches the server, so this
 * runs in the browser; `replace` keeps the old URL out of the back button's history.
 */
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { tabForAnchor, tabHref } from "@/lib/station-tabs";

export function AnchorForward({ stationId }: { stationId: string }) {
  const router = useRouter();
  useEffect(() => {
    const go = () => {
      const slug = tabForAnchor(window.location.hash);
      if (slug) router.replace(tabHref(stationId, slug));
    };
    go();
    window.addEventListener("hashchange", go);
    return () => window.removeEventListener("hashchange", go);
  }, [router, stationId]);
  return null;
}
