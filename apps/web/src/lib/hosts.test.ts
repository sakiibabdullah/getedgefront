import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { canonicalHostRedirect } from "@/lib/hosts";
import { proxy } from "@/proxy";

const ENV = {
  CANONICAL_HOST: "soraventiq.com",
  LEGACY_HOSTS: "getedgefront.com, www.getedgefront.com",
};
const get = (host: string, path: string, method = "GET") =>
  proxy(new NextRequest(`https://${host}${path}`, { method, headers: { host } }));

describe("canonicalHostRedirect", () => {
  it("does nothing while CANONICAL_HOST is unset or not a hostname", () => {
    for (const CANONICAL_HOST of [undefined, "", "https://soraventiq.com", "soraventiq"])
      expect(canonicalHostRedirect("getedgefront.com", "/", { ...ENV, CANONICAL_HOST })).toBeNull();
  });
  it("old hosts and www go to the canonical host; case and port don't matter", () => {
    for (const h of ["getedgefront.com", "www.getedgefront.com", "GetEdgeFront.com:443"])
      expect(canonicalHostRedirect(h, "/pricing", ENV)).toBe("https://soraventiq.com");
    expect(canonicalHostRedirect("www.soraventiq.com", "/", ENV)).toBe("https://soraventiq.com");
  });
  it("no loop: the canonical host is served, even if it is listed as legacy", () => {
    expect(canonicalHostRedirect("soraventiq.com", "/", ENV)).toBeNull();
    const env = { ...ENV, LEGACY_HOSTS: "soraventiq.com,getedgefront.com" };
    expect(canonicalHostRedirect("soraventiq.com", "/", env)).toBeNull();
  });
  it("other hosts are left alone (Railway's own domain and health checks, localhost)", () => {
    for (const h of ["web.up.railway.app", "healthcheck.railway.app", "localhost:3000", null])
      expect(canonicalHostRedirect(h, "/", ENV)).toBeNull();
  });
  it("the webhook, auth and internal paths stay on the old hosts; look-alikes don't", () => {
    for (const p of [
      "/api/stripe/webhook",
      "/api/auth/callback/google",
      "/api/internal/renewal-notices",
    ])
      expect(canonicalHostRedirect("getedgefront.com", p, ENV)).toBeNull();
    for (const p of ["/api/stripe/webhooks", "/api/authors", "/api/internals", "/api/health"])
      expect(canonicalHostRedirect("getedgefront.com", p, ENV)).toBe("https://soraventiq.com");
  });
});

describe("proxy: the redirect a browser sees", () => {
  beforeEach(() => {
    for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("301, path and query kept exactly", () => {
    const r = get("getedgefront.com", "/station/KMIA/history?date=2026-12-08&x=a%20b%2Bc");
    expect(r.status).toBe(301);
    expect(r.headers.get("location")).toBe(
      "https://soraventiq.com/station/KMIA/history?date=2026-12-08&x=a%20b%2Bc",
    );
    expect(get("www.soraventiq.com", "/").headers.get("location")).toBe("https://soraventiq.com/");
  });
  it("following the redirect ends at the canonical host", () => {
    const to = new URL(get("www.getedgefront.com", "/pricing").headers.get("location")!);
    expect(get(to.host, to.pathname).headers.get("location")).toBeNull();
  });
  it("POSTs to the webhook, auth and internal paths are served on the old host", () => {
    for (const p of [
      "/api/stripe/webhook",
      "/api/auth/sign-in/email",
      "/api/internal/renewal-notices",
    ]) {
      const r = get("getedgefront.com", p, "POST");
      expect([p, r.status, r.headers.get("location")]).toEqual([p, 200, null]);
    }
  });
  it("without CANONICAL_HOST the old domain is served as before", () => {
    vi.stubEnv("CANONICAL_HOST", "");
    expect(get("getedgefront.com", "/pricing").headers.get("location")).toBeNull();
  });
});
