// Checks that the tables Alembic created for the web app's billing (schema `billing`: migrations
// 0008, 0019, 0020), Pro + API (schema `pro`: migration 0020) and the watchlist (schema `watch`: 0021) have exactly the columns the web
// app's code uses (src/lib/billing/db.ts, BillingTables and ProTables). Run in CI on Postgres:
//   DATABASE_URL=... node scripts/billing-schema-check.mjs
// Exits 1 on any missing or unexpected table or column.
const EXPECTED = {
  billing: {
    customers: ["user_id", "stripe_customer_id", "trial_used_at", "created_at"],
    subscriptions: [
      "stripe_subscription_id", "user_id", "stripe_customer_id", "status", "price_id",
      "current_period_end", "cancel_at_period_end", "cancel_at", "trial_end", "canceled_at",
      "ended_at", "latest_invoice_status", "updated_from_event_id", "updated_at",
      "product_id", // v3 Phase 17 part 2 (migration 0020)
    ],
    webhook_events: ["stripe_event_id", "type", "received_at", "processed_at", "error"],
    // v3 Phase 17 (migration 0019): one annual renewal notice per subscription and period
    renewal_notices: ["stripe_subscription_id", "period_end", "user_id", "claimed_at", "sent_at"],
  },
  pro: {
    api_keys: ["id", "user_id", "name", "prefix", "secret_hash", "created_at", "last_used_at", "revoked_at"],
    api_usage: ["key_id", "day", "user_id", "requests"],
    csv_downloads: ["user_id", "day", "downloads"],
  },
  // v4 Part A (migration 0021): the Premium watchlist
  watch: {
    watchlist_items: ["id", "user_id", "station_id", "position", "created_at"],
  },
}; // prettier-ignore

const url = process.env.DATABASE_URL ?? "";
const actual = { billing: {}, pro: {}, watch: {} };
if (/^postgres(ql)?(\+psycopg)?:\/\//.test(url)) {
  const { Pool } = await import("pg");
  const pool = new Pool({
    connectionString: url.replace(/^postgres(ql)?(\+psycopg)?:\/\//, "postgresql://"),
  });
  const { rows } = await pool.query(
    "SELECT table_schema, table_name, column_name FROM information_schema.columns WHERE table_schema IN ('billing', 'pro', 'watch')",
  );
  for (const r of rows) (actual[r.table_schema][r.table_name] ??= []).push(r.column_name);
  await pool.end();
} else if (url.startsWith("sqlite:///")) {
  // SQLite (local only) has no schemas: the tables sit in the main database.
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(url.slice("sqlite:///".length));
  for (const [schema, tables] of Object.entries(EXPECTED)) {
    for (const t of Object.keys(tables)) {
      const cols = db.prepare(`PRAGMA table_info("${t}")`).all();
      if (cols.length) actual[schema][t] = cols.map((c) => c.name);
    }
  }
} else {
  console.error("DATABASE_URL must be postgresql:// or sqlite:///");
  process.exit(2);
}

const problems = [];
let count = 0;
for (const [schema, tables] of Object.entries(EXPECTED)) {
  const got = actual[schema];
  for (const [table, cols] of Object.entries(tables)) {
    count++;
    const have = new Set(got[table] ?? []);
    if (!got[table]) problems.push(`missing table ${schema}.${table}`);
    for (const c of cols)
      if (got[table] && !have.has(c)) problems.push(`missing column ${schema}.${table}.${c}`);
    for (const c of have)
      if (!cols.includes(c)) problems.push(`unexpected column ${schema}.${table}.${c}`);
  }
  for (const t of Object.keys(got))
    if (!tables[t]) problems.push(`unexpected table ${schema}.${t}`);
}
if (problems.length) {
  console.error("Billing schema drift:\n" + problems.join("\n"));
  process.exit(1);
}
console.log(`billing, pro and watch schemas match the web app (${count} tables)`);
