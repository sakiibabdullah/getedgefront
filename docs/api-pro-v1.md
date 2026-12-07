# Pro + API v1: technical reference

**Parked (owner, 2026-12-07):** all of this is off unless `PRO_API_ENABLED=true`. Until then,
every route below answers 404 and no Pro plan is offered. CSV downloads (Premium) are on.

This is the engineering reference: what the back end serves today. The public docs page will be
built from the designer's design. The API terms are the owner's and are not written here.

## Access

- Base URL: `https://getedgefront.com/api/pro/v1`
- Every request needs `Authorization: Bearer efk_…` (a key from Account → API keys).
- Only accounts on **Pro + API** can create or use keys. When the plan ends, its keys answer 403
  until it is active again. Revoking a key stops it at once.
- Read-only: `GET` only. Responses are `Cache-Control: private, no-store`.

## Limits (per account)

| Limit | Value | Over the limit |
|---|---|---|
| Active keys | 3 | `409 key_limit_reached` when creating a 4th |
| Requests per minute | 60 (all keys together) | `429 rate_limited` + `Retry-After` |
| Requests per calendar month (UTC) | 50,000 | `429 monthly_limit_reached` + `Retry-After` (seconds to the next month) |

Every successful response carries `X-Monthly-Limit` and `X-Monthly-Remaining`. A request over the
limit is refused. It is never charged.

## Response body

```json
{
  "api_version": "v1",
  "sources": [{ "name": "…", "credit": "…", "url": "…" }],
  "data": { … }
}
```

- `data` is the same JSON the site uses, with the same values and time stamps. Venue and market
  fields are removed.
- `sources` names every source behind the data, with its licence and credit, worded as on
  `/sources`. Model guidance includes "Contains ECMWF open data © ECMWF, licensed under Creative
  Commons Attribution 4.0 (CC BY 4.0)".

## Endpoints

`:id` is a station id (e.g. `KDFW`, any case). The source of truth is `ENDPOINTS` in
`apps/web/src/lib/pro/routes.ts`.

| Path | Parameters | Data | Sources |
|---|---|---|---|
| `/stations` | | Every station, with its latest METAR temperature | NOAA AWC |
| `/stations/:id` | | Location, time zone, climate day | NOAA AWC |
| `/stations/:id/current` | | Latest METAR, today's high and low so far | NOAA AWC |
| `/stations/:id/metars` | `hours` 1–168 (24) | METAR and SPECI reports, newest first | NOAA AWC |
| `/stations/:id/five-minute` | `hours` 1–168 (24) | 5-minute ASOS readings (not official METARs) | NOAA MADIS |
| `/stations/:id/daily-summaries` | | CLI and DSM, today and yesterday | NWS, IEM |
| `/stations/:id/daily-history` | `days` 1–90 (30) | CLI and DSM per climate day, newest first | NWS, IEM |
| `/stations/:id/forecast` | | NWS forecast | NWS |
| `/stations/:id/models` | `var` temp, dewpt, wind, cloud, rh; `span` today, 48h | Model guidance, latest run of each model | NWS guidance, GFS, ECMWF |
| `/stations/:id/nbm-ranges` | | NBM range chances, today and tomorrow | NWS guidance |
| `/stations/:id/climate` | `range` year, 12m | Daily history, records, 1991–2020 normals | RCC-ACIS, NWS |
| `/stations/:id/climate-today` | | Today's normals and records | RCC-ACIS, NWS |
| `/stations/:id/precip` | | Rain and snow, today and month to date | NWS, NOAA AWC |

Errors: `401 api_key_required` / `invalid_api_key`, `403 pro_plan_required`, `404 not_found` /
`unknown_station`, `400 bad_<parameter>`, `429` (see limits), `502 upstream_unavailable`.

## Usage counting

Requests are counted per key per UTC day (`pro.api_usage`). The monthly limit is the sum for the
account. There is no Stripe metered billing. `GET /api/account/api-keys` (signed-in session)
returns the keys (never the key itself), the daily counts since the start of last month, this
month's total and today's CSV downloads, for the Account page.

## Account endpoints (session, our own pages only)

| Method and path | What it does |
|---|---|
| `GET /api/account/api-keys` | Plan, limits, keys, usage, CSV count |
| `POST /api/account/api-keys` `{ "name": "laptop" }` | New key (Pro + API only). The key is in this response only (`201`) |
| `DELETE /api/account/api-keys/:id` | Revoke (any plan) |

## CSV downloads (Premium and Pro + API, 50 a day per account)

`GET /api/export/stations/:id/{metars|five-minute|daily-summaries|climate}`, with a signed-in
session. Optional parameters are the same as the API's. The defaults are the longest windows:
168 hours and 90 days.

Each file has:

- one `#` line: station, data, generation time, sources with credits;
- a header row;
- CRLF line endings.

Over 50 downloads in a UTC day: `429 daily_download_limit` with `Retry-After`. Free accounts get
`403`.
