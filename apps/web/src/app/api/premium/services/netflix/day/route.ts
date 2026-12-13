import { json, netflixRoute, validDate } from "@/lib/netflix/route";
import { netflix } from "@/lib/netflix/server";
import { NfUnavailable } from "@/lib/netflix/client";
import { previousSaved } from "@/lib/netflix/week";

/** One captured day (?date=YYYY-MM-DD; none = the latest day with data), plus the previous saved
 * day's #1 titles (for "took #1 from …"). Premium only. */
export async function GET(req: Request) {
  const date = new URL(req.url).searchParams.get("date");
  if (date !== null && !validDate(date)) return json({ error: "bad request" }, 400);
  return netflixRoute("netflix-day", async () => {
    const n = netflix();
    const day = date ? await n.day(date) : await n.latest();
    const days = await n.days();
    const prevDate = previousSaved(days.days, day.date);
    let prev = null;
    if (prevDate) {
      const p = await n.day(prevDate).catch((e) => {
        if (e instanceof NfUnavailable) return null;
        throw e;
      });
      prev = { date: prevDate, status: p?.status ?? "failed", tv1: p?.tv[0]?.rank === 1 ? p.tv[0].title : null, movie1: p?.movie[0]?.rank === 1 ? p.movie[0].title : null };
    }
    return json({ day, prev });
  });
} // prettier-ignore
