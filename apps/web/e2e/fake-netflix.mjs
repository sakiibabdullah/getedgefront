// Fake netflix-web for end-to-end tests only (CI never contacts the real app). The web server
// points at it with NETFLIX_API_URL=http://localhost:4477 and the placeholder token below.
//   node e2e/fake-netflix.mjs        (port FAKE_NETFLIX_PORT, default 4477)
// Invented test titles ("E2E Show 101"), 10 saved days ending today (ET): 3 days ago failed, 5 days
// ago partial (no movie list). /__down?on=1 makes every API route answer 500 (/healthz still
// answers), /__down?on=0 restores it.
import { createServer } from "node:http";

const port = Number(process.env.FAKE_NETFLIX_PORT ?? 4477);
const TOKEN = process.env.FAKE_NETFLIX_TOKEN ?? "ci-only-netflix-token-not-used-anywhere-else";
let down = false;

const etToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
const add = (iso, n) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** The saved days (oldest first) and their lists, rebuilt per request (today moves). */
function build() {
  const today = etToday();
  const dates = Array.from({ length: 10 }, (_, i) => add(today, i - 9));
  const status = (d) => (d === add(today, -3) ? "failed" : d === add(today, -5) ? "partial" : "ok");
  const pick = (base, k, type) => Array.from({ length: 10 }, (_, r) => {
    const id = base + ((r * 4 + k) % 15);
    return { title_id: id, title: `E2E ${type === "tv" ? "Show" : "Film"} ${id}`, type, season: type === "tv" && id % 2 ? (id % 4) + 1 : null };
  }); // prettier-ignore
  const days = [];
  const seen = new Map(); // title_id -> { in, at1 }
  let prev = { tv: null, movie: null };
  dates.forEach((date, k) => {
    const st = status(date);
    const day = {
      date,
      captured_at: st === "failed" ? null : `${date}T15:00:00Z`,
      status: st,
      tv: [],
      movie: [],
    };
    for (const type of ["tv", "movie"]) {
      if (st === "failed" || (st === "partial" && type === "movie")) continue;
      // keep #1 for two days running so "days at #1" grows; shuffle the rest
      const rows = pick(type === "tv" ? 101 : 201, Math.floor(k / 2), type);
      day[type] = rows.map((t, i) => {
        const rank = i + 1;
        const before = prev[type]?.find((p) => p.title_id === t.title_id);
        const s = seen.get(t.title_id) ?? { in: 0, at1: 0 };
        s.in += 1;
        if (rank === 1) s.at1 += 1;
        seen.set(t.title_id, s);
        return { rank, ...t, rank_yesterday: before ? before.rank : null, is_new: s.in === 1, days_in_top10: s.in, days_at_1: s.at1 };
      }); // prettier-ignore
      prev[type] = day[type];
    }
    days.push(day);
  });
  return days;
}

function title(id) {
  const days = build();
  const history = [];
  let t = null;
  for (const d of days) for (const r of [...d.tv, ...d.movie]) if (r.title_id === id) { history.push({ date: d.date, rank: r.rank }); t = r; } // prettier-ignore
  if (!t) return null;
  return { title_id: id, title: t.title, type: t.type, season: t.season, days_in_top10: t.days_in_top10, days_at_1: t.days_at_1, best_rank: Math.min(...history.map((h) => h.rank)), history }; // prettier-ignore
}

const send = (res, status, body) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
};

createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  const p = url.pathname;
  if (p === "/health") return send(res, 200, { ok: true });
  if (p === "/__down") {
    down = url.searchParams.get("on") === "1";
    return send(res, 200, { down });
  }
  if (p === "/healthz")
    return send(res, 200, {
      last_successful_run: "ok",
      last_successful_run_at: `${etToday()}T15:00:00Z`,
    });
  if (req.headers["x-internal-token"] !== TOKEN) return send(res, 401, { error: "unauthorized" });
  if (down) return send(res, 500, { error: "down" });
  const days = build();
  if (p === "/api/v1/days")
    return send(res, 200, {
      days: days.map((d) => ({ date: d.date, status: d.status })),
      latest: days.at(-1).date,
    });
  if (p === "/api/v1/latest")
    return send(res, 200, days.filter((d) => d.status !== "failed").at(-1));
  let m = /^\/api\/v1\/day\/(\d{4}-\d{2}-\d{2})$/.exec(p);
  if (m) {
    const d = days.find((x) => x.date === m[1]);
    return d ? send(res, 200, d) : send(res, 404, { error: "not found" });
  }
  m = /^\/api\/v1\/title\/(\d+)$/.exec(p);
  if (m) {
    const t = title(Number(m[1]));
    return t ? send(res, 200, t) : send(res, 404, { error: "not found" });
  }
  send(res, 404, { error: "not found" });
}).listen(port, () => console.log(`fake netflix on ${port}`));
