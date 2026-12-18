import { execFileSync } from "node:child_process";

import { afterEach, describe, expect, it, vi } from "vitest";

import { sendEmail } from "@/lib/auth/email";
import { trustedOrigins } from "@/lib/auth/server";
import * as T from "@/lib/auth/templates";
import { STATEMENT_DESCRIPTOR_DISPLAY } from "@/lib/brand";
import legal from "@/generated/legal.json";

vi.mock("server-only", () => ({}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("one brand everywhere", () => {
  it("the old name is nowhere in the source but these places", () => {
    const out = execFileSync(
      "git",
      [
        "grep",
        "-nIE",
        "--untracked",
        "EdgeFront|getedgefront|EDGEFRONT",
        "--",
        "src",
        "content",
        "public",
      ],
      { encoding: "utf8" },
    );
    const left = out
      .split("\n")
      .filter((l) => l && !/\.test\.tsx?:/.test(l))
      .map((l) => l.replace(/:\d+:/, ": "));
    expect(left.map((l) => l.split(": ")[0]).sort()).toEqual([
      "content/legal/privacy.md", // "previously called EdgeFront"
      "content/legal/terms.md",
      "src/lib/brand.ts", // the statement text, until Stripe has the new one
      "src/lib/brand.ts", // the old origins, for sign-ins under way
    ]);
  });

  it("every email says the new name, with no unfilled template", () => {
    const url = "https://soraventiq.com/x";
    const mails = [
      T.verifyEmail("a@example.org", url),
      T.resetPassword("a@example.org", url),
      T.passwordChanged("a@example.org", url),
      T.accountDeleted("a@example.org"),
      T.existingAccount("a@example.org", url, url),
      T.trialEnding("a@example.org", "Jan 1, 2027", "$20.00", url),
      T.subscriptionCancelled("a@example.org", "Jan 1, 2027", url),
      T.renewalNotice("a@example.org", { renewsOn: "Jan 1, 2027", price: "$200.00", amountWithTax: null, card: null, accountUrl: url }), // prettier-ignore
      T.operatorAlert("a@example.org", "x", ["y"]),
    ];
    for (const m of mails) {
      for (const part of [m.subject, m.html, m.text]) {
        expect(part, m.kind).not.toMatch(/edge ?front|\$\{|undefined|\ban Soraventiq/i);
      }
      expect(m.text + m.html, m.kind).toContain("Soraventiq");
    }
  });

  it("the legal pages: former name once, statement text from the constant, no token left", () => {
    for (const k of ["terms", "privacy"] as const)
      expect(legal[k].match(/EdgeFront/g)).toEqual(["EdgeFront"]);
    expect(legal.terms).toContain("Soraventiq was previously called EdgeFront (getedgefront.com).");
    for (const k of ["terms", "refund"] as const)
      expect(legal[k].replace(/\\\*/g, "*")).toContain(`**${STATEMENT_DESCRIPTOR_DISPLAY}**`);
    expect(JSON.stringify(legal)).not.toContain("{{");
  });
});

describe("the domain switch", () => {
  it("auth trusts the new and the old origins", () => {
    expect(trustedOrigins()).toEqual(
      expect.arrayContaining([
        "https://soraventiq.com",
        "https://getedgefront.com",
        "https://www.getedgefront.com",
      ]),
    );
  });

  it("emails: from EMAIL_FROM, replies to EMAIL_REPLY_TO or the support address", async () => {
    const bodies: { from: string; reply_to: string }[] = [];
    vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
      bodies.push(JSON.parse(init.body as string));
      return new Response("{}");
    });
    vi.stubEnv("RESEND_API_KEY", "re_dummy");
    vi.stubEnv("EMAIL_FROM", "Soraventiq <noreply@soraventiq.com>");
    await sendEmail(T.accountDeleted("a@example.org"));
    vi.stubEnv("EMAIL_REPLY_TO", "help@example.org");
    await sendEmail(T.accountDeleted("a@example.org"));
    expect(bodies.map((b) => [b.from, b.reply_to])).toEqual([
      ["Soraventiq <noreply@soraventiq.com>", "support@soraventiq.com"],
      ["Soraventiq <noreply@soraventiq.com>", "help@example.org"],
    ]);
  });
});
