import type { Metadata } from "next";
import { Suspense } from "react";

import { PageShell } from "@/components/Chrome";
import { NetflixTop10 } from "@/components/services/NetflixTop10";
import { Skeleton } from "@/components/states";
import { BRAND_NAME } from "@/lib/brand";
import { pageMeta } from "@/lib/site";

export const metadata: Metadata = {
  ...pageMeta({
    title: "Netflix Top 10 · US daily",
    description: "What the Netflix US home page ranked each day, captured once a day: TV and movie ranks, movement, days at #1 and the week so far (Premium).",
    path: "/services/netflix-top10",
  }),
  robots: { index: false }, // owner: noindex, and not in the sitemap until they say so
}; // prettier-ignore

/** Other services · Netflix Top 10 · US daily (owner 2026-12-13). The page is the same for
 * everyone; the data loads in the browser for Premium members only. */
export default function NetflixTop10Page() {
  return (
    <PageShell active="services">
      <main id="main" className="mx-auto flex w-full max-w-(--container-content) flex-col gap-5 px-4 pt-7 pb-14 sm:px-8">
        <section className="flex flex-col gap-1.5">
          <span className="text-[11px] font-semibold tracking-[.06em] text-muted-2 uppercase">Other services</span>
          <h1 className="font-display text-[32px] font-bold tracking-[-0.03em] sm:text-[40px]">Netflix Top 10 · US daily</h1>
          <span className="text-[14.5px] text-muted">What the Netflix US home page ranked each day, captured once a day. Not Netflix&apos;s official weekly chart.</span>
        </section>
        <Suspense fallback={<Skeleton className="h-[600px]" label="Loading" />}>
          <NetflixTop10 />
        </Suspense>
        <p className="text-[12px] text-muted-2" data-testid="netflix-disclaimer">
          {BRAND_NAME} is not affiliated with, endorsed or sponsored by Netflix. &quot;Netflix&quot; is used only to describe the data. Titles and ranks only, no Netflix artwork. Data only, not trading advice.
        </p>
      </main>
    </PageShell>
  ); // prettier-ignore
}
