# Phase 15 plan: Rain & snow (draft for owner review)

Scope from `docs/CONTEXT_v3.md` §4 row 15. Done when: month-to-date matches the CLI; the radar
loop loads within 3 s and is accessible (pause, alt text); clearly labelled "radar estimate, not
official". No design covers this phase yet (`design/v3/` has none for rain, snow or radar).

## 1. Built now (data + API, no page): branch `v3-phase-15-precip`

- **CLI**: the parser now also reads the precipitation MONTH TO DATE row and the SNOWFALL table
  (the day and month to date). "T" = 0 with a trace flag; "MM" (missing) stays missing, never 0.
  Checked on every CLI fixture (e.g. LAX: daily snowfall MM, month to date T).
- **METAR**: the hourly precipitation group (RMK `Pxxxx`, hundredths of an inch; `P0000` = trace;
  `P////` = indeterminate, left empty). Migration 0017 fills it for the last 48 h of stored reports.
- **Today so far**: the sum of the groups of the routine METARs in the climate day (SPECIs left
  out: they repeat part of the hour). No group on a working gauge = 0; a report with `PNO` (gauge
  not operating) makes the day "missing", never 0. The official daily total is the CLI's.
- **Month to date**: our sum of the CLI finals for day 1 .. the last final, next to the CLI's own
  MONTH TO DATE for that day, with `matches` (the Done-when check). Snowfall month to date: the
  newest CLI of the month that has a snowfall table.
- **Trace rule** sent with every answer: "T (trace) means less than 0.01 in. It counts as 0 in
  totals; a total of 0 that includes a trace is shown as T (NWS practice)."
- Route: internal `/stations/{id}/precip`, Premium `/api/premium/stations/{id}/precip` (403 leak
  list). Premium per CONTEXT_v3 §2 ("Rain/snow tracker, radar loop").

## 2. Questions for you

- **Q1. Radar source.** (a) Render NOAA MRMS ourselves (GRIB2, ~1 km CONUS, every 2 min): a new
  ingest, image rendering in the worker and somewhere to keep ~1 h of frames per station (Railway
  volume or object storage). Most control, most work and cost. (b) Use the Iowa Environmental
  Mesonet's ready-made NEXRAD/MRMS map tiles (public, already credited for DSM): small, fast to
  build, depends on IEM being up. Which?
- **Q2. "Kalshi rain market view".** With "no venue rules on the site" (2026-12-05), I'd show it
  like the venue box: the station Kalshi's rain market uses and our month-to-date reading of it,
  no rule text. OK?
- **Q3. Design.** As for Phase 14: will your designer provide the rain/snow section and the radar
  loop + map layer, or should I build from this plan?
- **Q4. Rain estimate around each station** (MRMS QPE, "radar estimate, not official"): only with
  Q1 (a); with (b) we would show the radar picture without an amount. OK to drop the amount if (b)?

## 3. Decisions (owner, 2026-12-07) and what was built (branch `v3-phase-14-15-ui`)

- **Design:** `design/v3/Rain.dc.html` (sections on the station page below "Today vs climate").
- **Q1 radar: (b), with NOAA instead of IEM.** IEM's terms: its data is public domain ("may be
  used for any lawful purpose", attribution appreciated), but the site footer says "All rights
  reserved" and no usage limits are published for its tile service, so commercial use is not
  clearly settled. NOAA nowCOAST's WMS (`conus_base_reflectivity_mosaic`, NEXRAD base reflectivity
  mosaic) states "Fees: NONE" and "AccessConstraints: NONE" in its capabilities, updates about
  every 4 minutes and keeps hours of history. Used instead, per the owner's rule.
  - Loop: 12 frames over the last 60 min (5-minute steps, the nearest NOAA time to each step),
    play/pause, frame buttons, no autoplay; with reduced motion the loop runs only when asked and
    steps more slowly. Label: "a picture of rain, not an official measurement"; credit "NOAA
    nowCOAST, NEXRAD base reflectivity mosaic".
  - The browser only talks to our routes: `/api/premium/stations/{id}/radar` (frame times and the
    picture's extent) and `/radar/frame?t=…` (one PNG, fetched from NOAA by the server with the
    EdgeFront User-Agent). Both Premium-only, `private, no-store`, in the 403 leak list. The CSP is
    unchanged.
  - Text alternative: each frame's alt text names its time; the line under the picture gives the
    share of the area within 25 and 50 km that shows radar echoes in the frame on screen.
  - A frame is ~20 KB and loads in about 1 s from NOAA.
- **Q2 Kalshi rain view: yes**, station plus our reading only. The open Kalshi monthly rain series
  (KXRAIN…M) settle on "total precipitation at CLIxxx": 20 cities, in `tools/write_venues.py`
  (`KALSHI_RAIN`). Chicago's rain market uses O'Hare (KORD), not Midway, so KMDW's page points to
  KORD. Not shown on board/map venue filters (those are for temperature markets).
- **Q4 radar rain amount: dropped** for now.
- API additions: the month's days (CLI final per day, today so far from the hourly groups), the
  1991–2020 normal to date and for the month (RCC-ACIS, named), and the CLI snow depth (migration
  0018 adds it and fills it from the last 40 days of stored reports).
- Month to date is shown only when every day is in (the CLI finals through yesterday plus today
  so far); a missing day is "M", never zero.
