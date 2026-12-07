/**
 * Pro + API keys (v3 Phase 17 part 2). A key is `efk_` + 40 random base62 characters (~238 bits),
 * shown to its owner once. Only its SHA-256 hash is stored: with that much randomness a slow
 * password hash adds nothing, and a fast one keeps every API request cheap. The prefix (`efk_` +
 * 8 characters) is stored too, so the account page can tell keys apart.
 */
import { createHash, randomBytes } from "node:crypto";

const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
export const KEY_PREFIX = "efk_";
const BODY_LENGTH = 40;
export const KEY_PATTERN = /^efk_[0-9A-Za-z]{40}$/;

export function generateKey(random: (n: number) => Buffer = randomBytes): string {
  let body = "";
  while (body.length < BODY_LENGTH) {
    for (const b of random(64)) {
      // 248 = 4 × 62: rejecting the rest keeps every character equally likely
      if (b < 248 && body.length < BODY_LENGTH) body += ALPHABET[b % 62];
    }
  }
  return KEY_PREFIX + body;
}

export const hashKey = (key: string) => createHash("sha256").update(key).digest("hex");

/** What the account page shows: "efk_3kX9a2Qp…" */
export const keyPrefix = (key: string) => key.slice(0, KEY_PREFIX.length + 8);

/** The key from `Authorization: Bearer efk_…`, or null. */
export function keyFromRequest(req: Request): string | null {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "");
  return m && KEY_PATTERN.test(m[1]!) ? m[1]! : null;
}
