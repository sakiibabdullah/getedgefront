import { connection } from "next/server";

import { PricingCta } from "@/components/PricingCta";
import { testModeGate } from "@/lib/billing/allowlist";
import { premiumPrices } from "@/lib/billing/price";

/** The pricing CTA with the server's test-mode gate (request time, inside a Suspense slot). */
export async function PremiumCta() {
  await connection();
  const { monthly, annual } = await premiumPrices();
  return <PricingCta testModeGate={testModeGate()} price={monthly} annualPrice={annual} />;
}
