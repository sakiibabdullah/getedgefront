"use client";

/**
 * A Premium station tab's contents (owner 2026-12-09): for a Premium viewer the real sections; for
 * free and signed-out visitors the tab title and the design's locked box, with no request to
 * /api/premium/* (the sections, and with them their requests, are never mounted). The tier comes
 * from the session in the browser, so the HTML is the same for everyone. `free`: the tab's free
 * parts, shown above the locked box (what was free before the tabs stays free).
 */
import Link from "next/link";

import { usePremiumTier } from "@/lib/premium/client";

import { TrialButton } from "../billing/TrialButton";
import { Skeleton } from "../states";

export function PremiumGate({
  title,
  lock,
  free,
  children,
  testId,
}: {
  title: string;
  lock: { title: string; text: string };
  free?: React.ReactNode;
  children: React.ReactNode;
  testId: string;
}) {
  const { pending, premium } = usePremiumTier();
  if (pending) return <Skeleton className="h-[420px]" label={`Loading ${title}`} />;
  if (premium) return <>{children}</>;
  return (
    <section aria-labelledby={`h-${testId}`} className="flex flex-col gap-4" data-testid={`${testId}-locked`}>
      <h2 id={`h-${testId}`} className="font-display text-[26px] font-bold tracking-[-0.02em]">{title}</h2>
      {free ? <div className="flex flex-col gap-4" data-testid={`${testId}-free`}>{free}</div> : null}
      <div className="relative">
        {/* placeholder blocks only: never sample data */}
        <div aria-hidden className="flex flex-col gap-4 opacity-60">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="h-[220px] rounded-[16px] border border-border bg-surface p-5"><div className="h-full rounded-[10px] bg-[#E7EAE6]" /></div>
            <div className="h-[220px] rounded-[16px] border border-border bg-surface p-5"><div className="h-full rounded-[10px] bg-[#E7EAE6]" /></div>
          </div>
          <div className="h-[200px] rounded-[16px] border border-border bg-surface p-5"><div className="h-full rounded-[10px] bg-[#E7EAE6]" /></div>
        </div>
        <div className="absolute inset-0 flex flex-col items-center justify-start gap-3 rounded-[16px] bg-[rgba(244,245,242,.88)] px-6 pt-[110px] text-center" data-testid="tab-lock">
          <span className="font-display text-[20px] font-semibold">{lock.title}</span>
          <span className="max-w-[460px] text-[14px] text-muted">{lock.text}</span>
          <TrialButton />
          <Link href="/pricing" className="text-[13px]">See what Premium includes</Link>
        </div>
      </div>
    </section>
  ); // prettier-ignore
}
