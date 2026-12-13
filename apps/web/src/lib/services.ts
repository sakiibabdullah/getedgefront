/**
 * "Other services" (owner 2026-12-13): data services beyond the weather that Premium includes.
 * One entry per service; the top bar menu, the mobile menu and the pages read this list.
 */
export interface Service {
  slug: string;
  name: string;
  description: string;
  href: string;
  premium: boolean;
}

export const SERVICES: Service[] = [
  {
    slug: "netflix-top10",
    name: "Netflix Top 10 · US daily",
    description: "Daily TV and movie ranks, days at #1, week so far",
    href: "/services/netflix-top10",
    premium: true,
  },
];

/** Where a service entry goes: the page for Premium members, /pricing for everyone else. */
export function serviceHref(s: Service, premium: boolean): string {
  return s.premium && !premium ? "/pricing" : s.href;
}
