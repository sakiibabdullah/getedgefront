import "server-only";

import { logJson } from "@/lib/deploy";

import { createNetflixClient, type NetflixClient } from "./client";

/**
 * The one netflix-web client of this server process. NETFLIX_API_URL (Railway:
 * http://netflix-web.railway.internal:8000) and NETFLIX_INTERNAL_TOKEN are read here, on the
 * server, and never reach the browser (check-bundle.mjs and the e2e leak tests check that).
 */
let client: NetflixClient | null = null;

export function netflix(): NetflixClient {
  client ??= createNetflixClient({
    baseUrl: process.env.NETFLIX_API_URL,
    token: process.env.NETFLIX_INTERNAL_TOKEN,
    log: (level, msg, extra) => logJson(level, msg, { source: "netflix", ...extra }),
  });
  return client;
}
