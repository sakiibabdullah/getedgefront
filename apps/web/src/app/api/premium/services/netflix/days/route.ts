import { json, netflixRoute } from "@/lib/netflix/route";
import { netflix } from "@/lib/netflix/server";

/** Every saved day with its status, and the latest. Premium only. */
export async function GET() {
  return netflixRoute("netflix-days", async () => json(await netflix().days()));
}
