import type { Metadata } from "next";

import { LegalPage } from "@/components/LegalPage";
import { BRAND_NAME } from "@/lib/brand";
import { pageMeta } from "@/lib/site";

export const metadata: Metadata = pageMeta({
  title: "Refund & Cancellation Policy",
  description: `${BRAND_NAME} Premium: free trial, cancelling online at any time, and refunds.`,
  path: "/refund",
});

export default function RefundPage() {
  return <LegalPage doc="refund" />;
}
