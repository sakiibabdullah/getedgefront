// One email to every account about the new name (owner, 2026-12-18).
//
//   node scripts/notify-rebrand.ts                  dry run: counts only, sends nothing
//   node scripts/notify-rebrand.ts --send           really sends
//   options: [--verified-only]  skip accounts whose email was never confirmed
//
// Needs DATABASE_URL and, with --send, RESEND_API_KEY, EMAIL_FROM and optionally EMAIL_REPLY_TO.
// - About 2 emails a second (Resend's limit); a 429 or 5xx is retried.
// - Nobody gets it twice: each address sent is recorded as a hash in .notify-rebrand-sent.txt
//   (git-ignored; keep it until you are done), and Resend gets an idempotency key. If a run stops
//   half-way, run it again and it carries on with the rest.
// - Prints counts only: never an address, a name or an id.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { Pool } from "pg";

import { BRAND_NAME, SUPPORT_EMAIL } from "../src/lib/brand.ts";

// ------------------------------------------------------------------ the email: OWNER'S WORDING GOES HERE
export const SUBJECT = "[PLACEHOLDER: subject]";
export const BODY = "[PLACEHOLDER: the owner's wording, plain text]";
// ------------------------------------------------------------------------------------------------------

export interface Account {
  email: string;
  verified: boolean;
}
export interface Counts {
  accounts: number;
  unverified: number;
  skippedUnverified: number;
  alreadySent: number;
  toSend: number;
  sent: number;
  failed: number;
}
interface Deps {
  send: boolean;
  verifiedOnly: boolean;
  already: Set<string>;
  deliver: (email: string, key: string) => Promise<boolean>;
  record: (hash: string) => void;
  wait: (ms: number) => Promise<void>;
  subject?: string;
  body?: string;
}

const PAUSE_MS = 600;
export const hashOf = (email: string) =>
  createHash("sha256").update(`rebrand-2026-12:${email.trim().toLowerCase()}`).digest("hex");

export async function notify(accounts: Account[], d: Deps): Promise<Counts> {
  if (d.send && /\[PLACEHOLDER/.test((d.subject ?? SUBJECT) + (d.body ?? BODY)))
    throw new Error("the email still has its placeholder text: nothing was sent");
  const seen = new Set<string>();
  const unique = accounts.filter((a) => !seen.has(hashOf(a.email)) && seen.add(hashOf(a.email)));
  const eligible = unique.filter((a) => a.verified || !d.verifiedOnly);
  const todo = eligible.filter((a) => !d.already.has(hashOf(a.email)));
  const c: Counts = {
    accounts: unique.length,
    unverified: unique.filter((a) => !a.verified).length,
    skippedUnverified: unique.length - eligible.length,
    alreadySent: eligible.length - todo.length,
    toSend: todo.length,
    sent: 0,
    failed: 0,
  };
  if (!d.send) return c;
  for (const a of todo) {
    const h = hashOf(a.email);
    if (await d.deliver(a.email, h)) {
      d.record(h);
      c.sent++;
    } else c.failed++;
    await d.wait(PAUSE_MS);
  }
  return c;
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** One email through Resend, tried up to 4 times on 429, 5xx or a network error. */
async function viaResend(to: string, key: string): Promise<boolean> {
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          "content-type": "application/json",
          "idempotency-key": `rebrand-${key}`,
        },
        body: JSON.stringify({
          from: process.env.EMAIL_FROM,
          to: [to],
          reply_to: process.env.EMAIL_REPLY_TO || SUPPORT_EMAIL,
          subject: SUBJECT,
          text: BODY,
        }),
        signal: AbortSignal.timeout(15_000),
      });
      if (res.ok) return true;
      if (res.status !== 429 && res.status < 500) return false;
    } catch {
      // network error or timeout: try again (the idempotency key prevents a second copy)
    }
    await wait(2000 * attempt);
  }
  return false;
}

async function main() {
  const send = process.argv.includes("--send");
  const url = process.env.DATABASE_URL?.replace(/^postgresql\+\w+:/, "postgresql:");
  if (!url?.startsWith("postgres")) throw new Error("set DATABASE_URL to the Postgres database");
  if (send && !(process.env.RESEND_API_KEY && process.env.EMAIL_FROM))
    throw new Error("--send needs RESEND_API_KEY and EMAIL_FROM");
  const file = fileURLToPath(new URL("../.notify-rebrand-sent.txt", import.meta.url));
  const already = new Set(existsSync(file) ? readFileSync(file, "utf8").split("\n") : []);
  const pool = new Pool({ connectionString: url, max: 1 });
  const { rows } = await pool.query<{ email: string; emailVerified: boolean }>(
    'SELECT email, "emailVerified" FROM auth."user" ORDER BY "createdAt", id',
  );
  await pool.end();
  const counts = await notify(
    rows.map((r) => ({ email: r.email, verified: r.emailVerified })),
    {
      send,
      verifiedOnly: process.argv.includes("--verified-only"),
      already,
      deliver: viaResend,
      record: (h) => appendFileSync(file, `${h}\n`),
      wait,
    },
  );
  console.log(`${BRAND_NAME} rebrand email: ${send ? "SENT" : "DRY RUN, nothing sent"}`, counts);
  if (counts.failed) process.exitCode = 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  main().catch((e: unknown) => {
    // the message only: a database error object can carry connection details
    console.error(e instanceof Error ? e.message : "failed");
    process.exitCode = 1;
  });
