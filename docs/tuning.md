# Tuning the shuttle from GPX runs

The `tune` command compares a recorded shuttle GPS track with the route and
schedule baked into the app. Use it after a real run, then change the app only
when a pattern repeats across runs.

## Record a run

1. Record with [Open GPX Tracker](https://apps.apple.com/app/open-gpx-tracker/id984503772)
   (or any tracker that writes standard GPX 1.1 with timestamps).
2. Start recording while the bus is still parked at The Mel, before it moves to
   Ramseyer. The staging analysis needs that pre-trip movement.
3. Keep the raw file in `runs/`. Raw GPX is local and private: `runs/` and
   `reports/` are gitignored. Do not commit recordings or generated reports.
4. Name files so the date and direction are obvious, for example
   `runs/2026-12-02-0952-bypass.gpx`.

## Analyze

```sh
pnpm tune analyze runs/2026-12-02-0952-bypass.gpx
pnpm tune analyze runs/2026-12-02-0952-bypass.gpx \
  --json reports/2026-12-02.json \
  --html reports/2026-12-02.html
```

Several files can be analyzed together. Per-run details stay separate; the
JSON `aggregate` section and the console summary combine stop errors, trip fit,
geometry, staging, and data-quality warnings.

Useful flags:

- `--route auto|bypass|via` — `auto` (default) picks the variant with the lower
  median cross-track error. Force a variant when the direction is known.
- `--stop-radius <meters>` — stop proximity, default 45 m.
- `--staging-lead-seconds` and `--staging-move-seconds` — override the app
  constants used for the recommendation.
- `--deviation-threshold <meters>` — sustained cross-track threshold, default
  25 m.
- `--json <path>` and `--html <path>` — write the machine-readable report and
  the self-contained printable report. The HTML file has inline CSS and SVG and
  no external assets.

## Read the report

- **Trip** — the service day is derived from the recording start in campus time,
  then the observed stop departures are matched to that day's trips. A small
  MAE and a route match are the useful signal. The delta is observed minus
  published: `+5s` means the bus left five seconds late. Drop-off-only rows
  compare against the drop-off estimate, not a departure.
- **Stops** — a visit needs proximity to the stop and a slow dwell. A fast pass
  through a stop is not a visit. `Dist err` is the closest approach during the
  visit. Missing stops mean the run did not cover that part of the loop; a
  single short run is not evidence to delete a stop.
- **Geometry** — median/p95/max cross-track error for the whole trace, plus a
  focused fit for the Akenson loop. Sustained deviations over the threshold are
  listed with time range, maximum error, and a simplified point set. The route
  is good when the median stays near the GPS noise floor and deviations are
  explainable detours rather than a shifted path. The end of a recording often
  deviates because the tracker keeps running after the bus leaves the route;
  confirm the time range before editing `src/data/route.json`.
- **Staging** — detects the last point at The Mel before the Ramseyer arrival,
  reports movement duration and lead before the published Ramseyer departure,
  and compares both with `STAGING_LEAD_SECONDS` and `STAGING_MOVE_SECONDS` in
  `src/lib/schedule.ts`. The recommendation keeps the current value when the
  observed value is within 5 seconds; otherwise it suggests rounding the
  observed value to the nearest 5 seconds. A bus that moves after its published
  departure produces a negative lead; that observation is **censored**, not a
  reason to shorten the lead, and it is excluded from multi-run lead medians.
  The check needs a recording that starts at The Mel before the bus moves.
- **Sanity** — gaps over 15 seconds and implausibly fast jumps are listed. Treat
  stop timing inside a long gap as approximate; do not tune the route or
  schedule from a run whose timing is mostly gaps.

## Update the app

1. Collect two or three comparable runs. One noisy recording is not a trend.
2. For schedule changes, edit the relevant trip row in `src/data/schedule.ts`
   and run the app tests.
3. For staging changes, edit `STAGING_LEAD_SECONDS` / `STAGING_MOVE_SECONDS` in
   `src/lib/schedule.ts`. The simulator uses these values; keep the comment and
   the values together.
4. For route changes, edit the matching variant in `src/data/route.json`:
   `points`, `length`, and `stopAt` must stay consistent. Both variants start at
   The Mel staging origin before Ramseyer. Keep the origin in sync with the
   coordinate frame; the CLI uses the same equirectangular scale as the app.
5. Re-run `pnpm tune analyze` on the same recordings and a fresh run, then
   `pnpm test` and `pnpm typecheck`.
