/**
 * Pro + API is parked (owner, 2026-12-07): the code stays, switched off unless
 * PRO_API_ENABLED=true. Off: no Pro plan anywhere (pricing, checkout, account, portal), no
 * account counts as Pro, and the API and key routes answer 404. CSV downloads (Premium) are not
 * part of this and stay on.
 */
export const proApiEnabled = (env: Record<string, string | undefined> = process.env) =>
  env.PRO_API_ENABLED === "true";
