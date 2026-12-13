import { describe, expect, it } from "vitest";

import { SERVICES, serviceHref } from "@/lib/services";

describe("Other services", () => {
  it("the first entry is the Netflix Top 10", () => {
    expect(SERVICES[0]).toEqual({
      slug: "netflix-top10",
      name: "Netflix Top 10 · US daily",
      description: "Daily TV and movie ranks, days at #1, week so far",
      href: "/services/netflix-top10",
      premium: true,
    });
  });
  it("free and signed-out visitors go to /pricing", () => {
    expect(serviceHref(SERVICES[0]!, false)).toBe("/pricing");
    expect(serviceHref(SERVICES[0]!, true)).toBe("/services/netflix-top10");
  });
});
