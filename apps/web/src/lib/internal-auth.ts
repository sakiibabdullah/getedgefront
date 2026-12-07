import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Worker → web calls (v3 Phase 17): `Authorization: Bearer <CRON_SECRET>`, compared in constant
 * time. Fails closed: with CRON_SECRET unset (or shorter than 32 characters) nothing is allowed.
 */
export function cronAuthorized(req: Request, secret = process.env.CRON_SECRET): boolean {
  if (!secret || secret.length < 32) return false;
  const digest = (s: string) => createHash("sha256").update(s).digest();
  const given = req.headers.get("authorization") ?? "";
  return timingSafeEqual(digest(given), digest(`Bearer ${secret}`));
}
