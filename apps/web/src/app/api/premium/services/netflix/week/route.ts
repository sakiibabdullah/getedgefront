import { json, netflixRoute, validDate } from "@/lib/netflix/route";
import { netflix } from "@/lib/netflix/server";
import type { NfDay } from "@/lib/netflix/types";
import { weekFor, weekList } from "@/lib/netflix/week";

/**
 * "This week so far" (?date=…, default the latest saved day): the Monday–Sunday week of the next
 * official chart (or, for an earlier day, the week holding it), up to that day, from our daily
 * captures. Each captured day is a cached day call (1 h for past days). Premium only.
 */
export async function GET(req: Request) {
  const date = new URL(req.url).searchParams.get("date");
  if (date !== null && !validDate(date)) return json({ error: "bad request" }, 400);
  return netflixRoute("netflix-week", async () => {
    const n = netflix();
    const days = await n.days();
    const sel = date ?? days.latest;
    if (!sel) return json({ error: "not_captured" }, 404);
    const w = weekFor(sel, Date.now());
    const inWeek = days.days.filter((d) => d.date >= w.start && d.date <= w.through);
    const loaded: NfDay[] = [];
    for (const d of inWeek) if (d.status !== "failed") loaded.push(await n.day(d.date));
    return json({
      week_start: w.start, week_end: w.end, through: w.through,
      saved_days: inWeek.length, failed_days: inWeek.filter((d) => d.status === "failed").length,
      tv: weekList(loaded, "tv"), movie: weekList(loaded, "movie"),
    });
  });
} // prettier-ignore
