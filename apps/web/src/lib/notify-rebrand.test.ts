import { describe, expect, it } from "vitest";

import { BODY, hashOf, notify, SUBJECT } from "../../scripts/notify-rebrand";

const accounts = [
  { email: "a@example.org", verified: true },
  { email: "b@example.org", verified: false },
  { email: "A@Example.org", verified: true }, // the same address again
  { email: "c@example.org", verified: true },
];

function deps(over: Partial<Parameters<typeof notify>[1]> = {}) {
  const delivered: string[] = [];
  const recorded: string[] = [];
  const pauses: number[] = [];
  return {
    delivered,
    recorded,
    pauses,
    d: {
      send: true,
      verifiedOnly: false,
      already: new Set<string>(),
      deliver: async (e: string) => (delivered.push(e), true),
      record: (h: string) => void recorded.push(h),
      wait: async (ms: number) => void pauses.push(ms),
      subject: "New name",
      body: "Hello",
      ...over,
    },
  };
}

describe("the rebrand email", () => {
  it("a dry run counts and sends nothing", async () => {
    const t = deps({ send: false, subject: SUBJECT, body: BODY });
    expect(await notify(accounts, t.d)).toEqual({
      accounts: 3, unverified: 1, skippedUnverified: 0, alreadySent: 0, toSend: 3, sent: 0, failed: 0,
    }); // prettier-ignore
    expect(t.delivered).toEqual([]);
  });
  it("sends once per address, with a pause after each", async () => {
    const t = deps();
    expect(await notify(accounts, t.d)).toMatchObject({ sent: 3, failed: 0 });
    expect(t.delivered).toEqual(["a@example.org", "b@example.org", "c@example.org"]);
    expect(t.pauses.every((ms) => ms >= 500)).toBe(true);
    expect(t.recorded).toContain(hashOf("a@example.org"));
    expect(t.recorded.join()).not.toContain("@"); // hashes only
  });
  it("a second run skips those already sent; a failure is counted, not recorded", async () => {
    const t = deps({
      already: new Set([hashOf("a@example.org")]),
      deliver: async (e) => e !== "c@example.org",
    });
    expect(await notify(accounts, t.d)).toMatchObject({ alreadySent: 1, sent: 1, failed: 1 });
    expect(t.recorded).toEqual([hashOf("b@example.org")]);
  });
  it("--verified-only leaves out unconfirmed addresses", async () => {
    expect(await notify(accounts, deps({ verifiedOnly: true }).d)).toMatchObject({
      skippedUnverified: 1,
      sent: 2,
    });
  });
  it("refuses to send while the wording is still the placeholder", async () => {
    const t = deps({ subject: undefined, body: undefined });
    await expect(notify(accounts, t.d)).rejects.toThrow(/placeholder/);
    expect(t.delivered).toEqual([]);
  });
});
