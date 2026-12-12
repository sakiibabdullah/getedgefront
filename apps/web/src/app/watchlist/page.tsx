import type { Metadata } from "next";

import { PageShell } from "@/components/Chrome";
import { WatchlistBoard } from "@/components/watchlist/WatchlistBoard";
import { pageMeta } from "@/lib/site";

export const metadata: Metadata = {
  ...pageMeta({
    title: "My watchlist",
    description: "Your own live board of up to 12 stations: now, high, low, 30-minute change, NBM range and rain on one screen (Premium).",
    path: "/watchlist",
  }),
  robots: { index: false }, // a personal page: nothing public to index
}; // prettier-ignore

/** v4 Part A: the Premium watchlist. The page is the same for everyone; the board loads in the
 * browser for Premium members only (free and signed out: the locked box, no Premium request). */
export default function WatchlistPage() {
  return (
    <PageShell active="watchlist">
      <main id="main" className="mx-auto flex w-full max-w-(--container-content) flex-col gap-5 px-4 pt-7 pb-14 sm:px-8">
        <WatchlistBoard />
      </main>
    </PageShell>
  ); // prettier-ignore
}
