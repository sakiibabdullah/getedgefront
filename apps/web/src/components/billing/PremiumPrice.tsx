import { connection } from "next/server";

import { formatMoney } from "@/lib/billing/format";
import { premiumPrices } from "@/lib/billing/price";

/** The Premium price as Stripe has it (cached 10 min). Never invented: if Stripe can't be
 * reached, the page says so. Rendered at request time inside a fixed-height Suspense slot. */
export async function PremiumPrice() {
  await connection();
  const { monthly: p, annual } = await premiumPrices();
  if (!p) {
    return (
      <div className="flex h-[3.75rem] flex-col justify-center gap-1">
        <span className="text-sm text-text-2">The price isn&apos;t available right now.</span>
      </div>
    );
  }
  const short = formatMoney(p.unitAmount, p.currency, true);
  // The renewal terms are in full next to the button (CheckoutDisclosure), not repeated here.
  return (
    <div className="flex h-[3.75rem] flex-col gap-1 overflow-visible" data-testid="premium-price">
      <div className="flex items-baseline gap-1.5">
        <span className="font-display text-[40px] leading-none font-bold tracking-[-0.02em]">
          {short}
        </span>
        <span className="text-sm text-text-2">per {p.interval}</span>
      </div>
      {annual && annual.currency === p.currency ? (
        <span className="text-[13px] text-text-2" data-testid="annual-price">
          or {formatMoney(annual.unitAmount, annual.currency, true)} per year
          {p.unitAmount * 12 > annual.unitAmount
            ? ` (save ${formatMoney(p.unitAmount * 12 - annual.unitAmount, p.currency, true)})`
            : ""}
        </span>
      ) : null}
    </div>
  );
}
