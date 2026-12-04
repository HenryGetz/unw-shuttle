import type { RunAnalysis } from './analysis';
import { campusDate, formatDelta, formatDuration, formatMeters } from './format';
import type { RunMap, RunReport, TuningReport } from './report';

function esc(value: unknown): string {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function mapSvg(map: RunMap): string {
  const width = 900;
  const height = 520;
  const padding = 34;
  const all = [
    ...map.routePoints.map(([x, z]) => ({ x, z })),
    ...map.tracePoints,
    ...map.stops,
  ];
  const minX = Math.min(...all.map((point) => point.x));
  const maxX = Math.max(...all.map((point) => point.x));
  const minZ = Math.min(...all.map((point) => point.z));
  const maxZ = Math.max(...all.map((point) => point.z));
  const spanX = Math.max(1, maxX - minX);
  const spanZ = Math.max(1, maxZ - minZ);
  const scale = Math.min((width - padding * 2) / spanX, (height - padding * 2) / spanZ);
  const px = (x: number) => padding + (x - minX) * scale;
  const py = (z: number) => padding + (maxZ - z) * scale;

  const route = map.routePoints.map(([x, z]) => `${px(x).toFixed(1)},${py(z).toFixed(1)}`).join(' ');
  const trace = map.tracePoints
    .map((point) => `${px(point.x).toFixed(1)},${py(point.z).toFixed(1)}`)
    .join(' ');
  const deviationPoints = map.tracePoints
    .filter((point) => point.crossTrackMeters > map.deviationThresholdMeters)
    .map(
      (point) =>
        `<circle cx="${px(point.x).toFixed(1)}" cy="${py(point.z).toFixed(1)}" r="3.5" class="deviation-point" />`,
    )
    .join('');
  const stops = map.stops
    .map((stop) => {
      const x = px(stop.x).toFixed(1);
      const y = py(stop.z).toFixed(1);
      return `<g class="stop${stop.observed ? ' observed' : ''}">
        <circle cx="${x}" cy="${y}" r="6" />
        <text x="${x}" y="${y}" dx="9" dy="-7">${esc(stop.label)}</text>
      </g>`;
    })
    .join('');

  const startX = px(map.start.x).toFixed(1);
  const startY = py(map.start.z).toFixed(1);
  const endX = px(map.end.x).toFixed(1);
  const endY = py(map.end.z).toFixed(1);
  const scaleMeters = 100;
  const scalePx = scaleMeters * scale;

  return `<svg class="map" viewBox="0 0 ${width} ${height}" role="img" aria-label="Route and recorded trace">
    <rect width="${width}" height="${height}" class="map-bg" />
    <polyline points="${route}" class="route" />
    <polyline points="${trace}" class="trace" />
    ${deviationPoints}
    ${stops}
    <circle cx="${startX}" cy="${startY}" r="6" class="start" />
    <circle cx="${endX}" cy="${endY}" r="6" class="end" />
    <g class="north" transform="translate(${width - 40} 44)">
      <path d="M0 -18 L7 8 L0 3 L-7 8 Z" />
      <text x="0" y="24" text-anchor="middle">N</text>
    </g>
    <g class="scale" transform="translate(${padding} ${height - 24})">
      <line x1="0" y1="0" x2="${scalePx.toFixed(1)}" y2="0" />
      <text x="${(scalePx / 2).toFixed(1)}" y="-6" text-anchor="middle">${scaleMeters} m</text>
    </g>
  </svg>`;
}

function stopTable(run: RunReport): string {
  const scheduled = new Map((run.trip?.scheduledStops ?? []).map((stop) => [stop.stopId, stop]));
  const deltas = new Map((run.trip?.deltas ?? []).map((delta) => [delta.stopId, delta]));
  const observed = new Map(run.stops.map((stop) => [stop.stopId, stop]));
  const rows = run.route.stops
    .map((stopId) => {
      const visit = observed.get(stopId);
      const schedule = scheduled.get(stopId);
      const delta = deltas.get(stopId);
      return `<tr class="${visit ? '' : 'muted'}">
        <th scope="row">${esc(visit?.label ?? delta?.label ?? stopId)}</th>
        <td>${esc(visit?.arrivalCampus ?? '—')}</td>
        <td>${esc(visit?.departureCampus ?? '—')}</td>
        <td>${visit ? esc(formatDuration(visit.dwellSeconds)) : '—'}</td>
        <td>${visit ? esc(formatMeters(visit.distanceErrorMeters)) : '—'}</td>
        <td>${esc(schedule?.timeLabel ?? '—')}</td>
        <td>${esc(delta?.deltaSeconds == null ? (visit ? '—' : 'not seen') : formatDelta(delta.deltaSeconds))}</td>
      </tr>`;
    })
    .join('');
  return `<table class="data">
    <thead><tr><th>Stop</th><th>Arrive</th><th>Depart</th><th>Dwell</th><th>Dist err</th><th>Published</th><th>Delta</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

function deviationTable(run: RunReport): string {
  if (run.deviations.length === 0) {
    return `<p class="ok">No sustained deviations over ${esc(
      formatMeters(run.geometry.deviationThresholdMeters),
    )}.</p>`;
  }
  return `<table class="data compact">
    <thead><tr><th>Window</th><th>Duration</th><th>Max error</th><th>Mean error</th><th>Points</th></tr></thead>
    <tbody>${run.deviations
      .map(
        (deviation) => `<tr>
          <td>${esc(deviation.startCampus)}–${esc(deviation.endCampus)}</td>
          <td>${esc(formatDuration(deviation.durationSeconds))}</td>
          <td>${esc(formatMeters(deviation.maxErrorMeters))}</td>
          <td>${esc(formatMeters(deviation.meanErrorMeters))}</td>
          <td>${deviation.pointCount}</td>
        </tr>`,
      )
      .join('')}</tbody>
  </table>`;
}

function runSection(run: RunReport, map: RunMap | undefined): string {
  const trip = run.trip
    ? `<div class="trip"><span class="pill">${esc(run.trip.label)}</span> ${esc(
        run.trip.id,
      )} · MAE ${esc(formatDuration(run.trip.maeSeconds))} · max ${esc(
        formatDuration(run.trip.maxAbsDeltaSeconds),
      )} · bias ${esc(formatDelta(run.trip.biasSeconds))}</div>`
    : `<div class="trip warn">No scheduled trip matched — ${esc(run.tripMatchNote ?? '')}</div>`;

  const staging = run.staging;
  const stagingHtml = staging.available
    ? `<div class="kpi-grid">
        <div><span>Move</span><strong>${esc(formatDuration(staging.movementDurationSeconds ?? 0))}</strong><small>${esc(
          formatMeters(staging.movementDistanceMeters ?? 0),
        )}</small></div>
        <div><span>Lead</span><strong>${esc(formatDuration(staging.leadBeforeScheduledDepartureSeconds ?? 0))}</strong><small>${
          staging.leadCensored ? 'censored · ' : ''
        }before ${esc(staging.scheduledDepartureLabel ?? '—')}</small></div>
        <div><span>Wait</span><strong>${
          staging.leadCensored
            ? '—'
            : esc(formatDuration(staging.waitBeforeScheduledDepartureSeconds ?? 0))
        }</strong><small>${staging.leadCensored ? 'after departure' : 'at Ramseyer'}</small></div>
        <div><span>Departed</span><strong>${esc(staging.observedDepartureCampus ?? '—')}</strong><small>${esc(
          formatDelta(staging.observedDepartureDeltaSeconds),
        )}</small></div>
      </div>
      <p class="body">${esc(staging.rationale)}</p>`
    : `<p class="warn">Staging unavailable — ${esc(staging.reason ?? '')}.</p>`;

  return `<section class="run">
    <div class="run-head">
      <div>
        <p class="eyebrow">${esc(run.sourceFile)}</p>
        <h2>${esc(campusDate(Date.parse(run.recorded.start)))}</h2>
        <p class="sub">${esc(run.recorded.startCampus)}–${esc(run.recorded.endCampus)} · ${esc(
          formatDuration(run.recorded.durationSeconds),
        )} · ${run.recorded.pointCount} points · ${esc(run.service.label)}</p>
      </div>
      <div class="route-badge">${esc(run.route.selected)} route</div>
    </div>
    ${trip}
    <div class="kpi-grid">
      <div><span>Median cross-track</span><strong>${esc(
        formatMeters(run.geometry.medianCrossTrackMeters),
      )}</strong><small>p95 ${esc(formatMeters(run.geometry.p95CrossTrackMeters))}</small></div>
      <div><span>Max cross-track</span><strong>${esc(
        formatMeters(run.geometry.maxCrossTrackMeters),
      )}</strong><small>mean ${esc(formatMeters(run.geometry.meanCrossTrackMeters))}</small></div>
      <div><span>Stops observed</span><strong>${run.stops.length}</strong><small>of ${run.route.stops.length} route stops</small></div>
      <div><span>Track quality</span><strong>${esc(run.sanity.quality)}</strong><small>${run.sanity.gaps.length} gaps · ${run.sanity.jumps.length} jumps</small></div>
    </div>
    ${map ? `<div class="map-wrap">${mapSvg(map)}<div class="legend"><span class="key route-key">Baked route</span><span class="key trace-key">Recorded trace</span><span class="key dev-key">Deviation</span><span class="key stop-key">Stop</span></div></div>` : ''}
    <h3>Stops and schedule fit</h3>
    ${stopTable(run)}
    ${
      run.geometry.akensonLoop
        ? `<p class="body"><strong>Akenson loop fit:</strong> median ${esc(
            formatMeters(run.geometry.akensonLoop.medianCrossTrackMeters),
          )}, p95 ${esc(formatMeters(run.geometry.akensonLoop.p95CrossTrackMeters))}, max ${esc(
            formatMeters(run.geometry.akensonLoop.maxCrossTrackMeters),
          )} over ${run.geometry.akensonLoop.count} points.</p>`
        : ''
    }
    <h3>Geometry deviation</h3>
    ${deviationTable(run)}
    <h3>Staging and turnaround</h3>
    ${stagingHtml}
    <h3>Track sanity</h3>
    <ul class="warnings">${
      run.sanity.warnings.length > 0
        ? run.sanity.warnings.map((warning) => `<li>${esc(warning)}</li>`).join('')
        : '<li class="ok">No GPS gaps or implausible jumps flagged.</li>'
    }</ul>
    <h3>Suggested tuning</h3>
    <ul class="suggestions">${run.suggestions.map((suggestion) => `<li>${esc(suggestion)}</li>`).join('')}</ul>
  </section>`;
}

function aggregateSection(report: TuningReport): string {
  const aggregate = report.aggregate;
  if (aggregate.runCount <= 1) return '';
  const leadSummary =
    aggregate.staging.meanLeadSeconds === null
      ? aggregate.staging.leadCensoredRuns > 0
        ? `lead not observable (${aggregate.staging.leadCensoredRuns} censored run${
            aggregate.staging.leadCensoredRuns === 1 ? '' : 's'
          } excluded)`
        : 'lead unavailable'
      : `mean lead ${esc(formatDuration(aggregate.staging.meanLeadSeconds))} (median ${esc(
          formatDuration(aggregate.staging.medianLeadSeconds ?? 0),
        )}, ${aggregate.staging.leadSampleCount} sample${
          aggregate.staging.leadSampleCount === 1 ? '' : 's'
        }) vs ${aggregate.staging.configuredLeadSeconds}s (${esc(aggregate.staging.leadAction)})${
          aggregate.staging.leadCensoredRuns > 0
            ? `; ${aggregate.staging.leadCensoredRuns} censored run${
                aggregate.staging.leadCensoredRuns === 1 ? '' : 's'
              } excluded`
            : ''
        }`;
  const scheduleRange =
    aggregate.schedule.sampleCount > 1 &&
    aggregate.schedule.minDeltaSeconds !== null &&
    aggregate.schedule.maxDeltaSeconds !== null
      ? `, range ${esc(formatDelta(aggregate.schedule.minDeltaSeconds))}…${esc(
          formatDelta(aggregate.schedule.maxDeltaSeconds),
        )}`
      : '';
  return `<section class="aggregate">
    <h2>Average across ${aggregate.runCount} runs</h2>
    ${aggregate.schedule.sampleCount > 0
      ? `<p class="body"><strong>Schedule:</strong> mean Δ ${esc(
          formatDelta(aggregate.schedule.meanDeltaSeconds),
        )}, median ${esc(formatDelta(aggregate.schedule.medianDeltaSeconds))}${scheduleRange} (${aggregate.schedule.sampleCount} samples).</p>`
      : ''}
    ${aggregate.tripAverages.matchedRunCount > 0
      ? `<p class="body"><strong>Trip fit:</strong> mean MAE ${esc(
          formatDuration(aggregate.tripAverages.meanMaeSeconds ?? 0),
        )}, mean bias ${esc(formatDelta(aggregate.tripAverages.meanBiasSeconds))}, mean max ${esc(
          formatDuration(aggregate.tripAverages.meanMaxAbsDeltaSeconds ?? 0),
        )} (${aggregate.tripAverages.matchedRunCount} matched runs).</p>`
      : ''}
    <table class="data compact">
      <thead><tr><th>Stop</th><th>Visits</th><th>Dist err (mean / max)</th><th>Mean dwell</th><th>Δ samples</th><th>Mean Δ</th><th>Median Δ</th></tr></thead>
      <tbody>${aggregate.stops
        .map(
          (stop) => `<tr>
            <th scope="row">${esc(stop.label)}</th>
            <td>${stop.visitCount}</td>
            <td>${esc(formatMeters(stop.meanDistanceErrorMeters))} / ${esc(
              formatMeters(stop.maxDistanceErrorMeters),
            )}</td>
            <td>${esc(formatDuration(stop.meanDwellSeconds))}</td>
            <td>${stop.scheduleSampleCount}</td>
            <td>${esc(formatDelta(stop.meanScheduleDeltaSeconds))}</td>
            <td>${esc(formatDelta(stop.medianScheduleDeltaSeconds))}</td>
          </tr>`,
        )
        .join('')}</tbody>
    </table>
    <p class="body"><strong>Geometry:</strong> mean of medians ${esc(
      formatMeters(aggregate.geometry.meanMedianCrossTrackMeters),
    )}, mean p95 ${esc(
      formatMeters(aggregate.geometry.meanP95CrossTrackMeters),
    )}, mean max ${esc(
      formatMeters(aggregate.geometry.meanMaxCrossTrackMeters),
    )}; median-of-medians ${esc(
      formatMeters(aggregate.geometry.medianOfMediansMeters),
    )}, worst p95 ${esc(formatMeters(aggregate.geometry.worstP95Meters))}, worst max ${esc(
      formatMeters(aggregate.geometry.worstMaxMeters),
    )}.</p>
    ${aggregate.staging.meanMovementSeconds === null
      ? ''
      : `<p class="body"><strong>Staging:</strong> mean move ${esc(
          formatDuration(aggregate.staging.meanMovementSeconds),
        )} (median ${esc(
          formatDuration(aggregate.staging.medianMovementSeconds ?? 0),
        )}, ${aggregate.staging.sampleCount} sample${
          aggregate.staging.sampleCount === 1 ? '' : 's'
        }) vs ${aggregate.staging.configuredMoveSeconds}s (${esc(
          aggregate.staging.moveAction,
        )}); ${leadSummary}.</p>`}
  </section>`;
}

const CSS = `
:root { color-scheme: light; --ink:#15202b; --muted:#5c6b7a; --line:#dbe3ea; --bg:#f4f7fa; --card:#fff; --accent:#0b6bcb; --accent-soft:#e7f1fb; --red:#d13f3f; --green:#1f8a54; }
* { box-sizing: border-box; }
body { margin:0; background:var(--bg); color:var(--ink); font:15px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif; }
main { max-width: 1040px; margin: 0 auto; padding: 32px 20px 64px; }
header.page { border-bottom: 3px solid var(--ink); padding-bottom: 18px; margin-bottom: 24px; }
.eyebrow { text-transform: uppercase; letter-spacing:.08em; font-size:12px; color:var(--muted); margin:0 0 4px; }
h1 { font-size: 32px; line-height:1.1; margin:0 0 8px; }
h2 { font-size: 22px; margin:0 0 6px; }
h3 { font-size: 15px; text-transform:uppercase; letter-spacing:.06em; margin: 28px 0 10px; color:var(--muted); }
.sub, .body { color:var(--muted); }
.run, .aggregate { background:var(--card); border:1px solid var(--line); border-radius:14px; padding:24px; margin:0 0 22px; box-shadow:0 1px 2px rgba(15,35,55,.04); }
.run-head { display:flex; justify-content:space-between; gap:16px; align-items:flex-start; }
.route-badge { border:1px solid var(--accent); color:var(--accent); border-radius:999px; padding:4px 12px; font-weight:600; font-size:13px; white-space:nowrap; }
.trip { margin-top:12px; padding:10px 12px; background:var(--accent-soft); border-radius:9px; }
.trip.warn { background:#fdf1e8; }
.pill { background:var(--accent); color:#fff; border-radius:999px; padding:2px 9px; font-size:12px; font-weight:700; }
.kpi-grid { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:10px; margin:16px 0; }
.kpi-grid > div { border:1px solid var(--line); border-radius:10px; padding:10px 12px; display:flex; flex-direction:column; gap:2px; }
.kpi-grid span { color:var(--muted); font-size:12px; }
.kpi-grid strong { font-size:20px; line-height:1.1; }
.kpi-grid small { color:var(--muted); }
.map-wrap { margin:18px 0 6px; }
.map { width:100%; height:auto; display:block; border:1px solid var(--line); border-radius:12px; background:#fff; }
.map-bg { fill:#fbfdff; }
.route { fill:none; stroke:#aebbc8; stroke-width:9; stroke-linejoin:round; stroke-linecap:round; }
.trace { fill:none; stroke:#0b6bcb; stroke-width:2.6; stroke-linejoin:round; stroke-linecap:round; }
.deviation-point { fill:#d13f3f; opacity:.85; }
.stop circle { fill:#fff; stroke:#0b6bcb; stroke-width:2.4; }
.stop.observed circle { fill:#0b6bcb; }
.stop text { font:11px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; fill:#25384a; paint-order:stroke; stroke:#fff; stroke-width:3px; stroke-linejoin:round; }
.start { fill:#1f8a54; stroke:#fff; stroke-width:2; }
.end { fill:#d13f3f; stroke:#fff; stroke-width:2; }
.north path { fill:#25384a; } .north text { font:11px sans-serif; fill:#25384a; }
.scale line { stroke:#5c6b7a; stroke-width:2; } .scale text { font:10px sans-serif; fill:#5c6b7a; }
.legend { display:flex; gap:16px; flex-wrap:wrap; margin:8px 2px 0; color:var(--muted); font-size:12px; }
.key::before { content:""; display:inline-block; width:18px; height:4px; border-radius:2px; margin-right:5px; vertical-align:middle; background:#aebbc8; }
.trace-key::before { background:#0b6bcb; } .dev-key::before { background:#d13f3f; height:8px; width:8px; border-radius:50%; }
.stop-key::before { background:#0b6bcb; height:8px; width:8px; border-radius:50%; }
table.data { width:100%; border-collapse:collapse; font-size:13.5px; }
table.data th, table.data td { text-align:left; padding:7px 8px; border-bottom:1px solid var(--line); }
table.data thead th { color:var(--muted); font-weight:600; font-size:12px; text-transform:uppercase; letter-spacing:.04em; }
table.data tbody th { font-weight:600; }
table.data tr.muted { color:#93a1ae; }
table.compact th, table.compact td { padding:5px 7px; }
ul.warnings, ul.suggestions { margin:0; padding-left:20px; }
ul.warnings li, ul.suggestions li { margin:5px 0; }
.ok { color:var(--green); }
.warn { color:#9a5b1b; }
footer { color:var(--muted); font-size:12px; margin-top:30px; border-top:1px solid var(--line); padding-top:12px; }
@media (max-width: 720px) { .kpi-grid { grid-template-columns:repeat(2,minmax(0,1fr)); } .run-head { flex-direction:column; } }
@media print {
  body { background:#fff; }
  main { max-width:none; padding:0; }
  .run, .aggregate { border:0; box-shadow:none; padding:0; margin:0 0 16px; break-inside:avoid; }
  .run { break-before:page; }
  .run:first-of-type { break-before:auto; }
  h1 { font-size:24px; }
  .map { break-inside:avoid; }
}
`;

export function renderHtmlReport(
  report: TuningReport,
  analyses: readonly RunAnalysis[],
): string {
  const maps = new Map(analyses.map((analysis) => [analysis.report.sourceFile, analysis.map]));
  const runSections = report.runs
    .map((run) => runSection(run, maps.get(run.sourceFile)))
    .join('\n');
  const inputIssues = [
    ...report.errors.map((error) => `${error.sourceFile}: ${error.message}`),
    ...report.skipped.map((skip) => `${skip.sourceFile}: ${skip.message}`),
  ];
  const errorSection =
    inputIssues.length > 0
      ? `<section class="aggregate"><h2>Input issues</h2><ul class="warnings">${inputIssues
          .map((issue) => `<li>${esc(issue)}</li>`)
          .join('')}</ul></section>`
      : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>UNW Shuttle · GPX tuning report</title>
<style>${CSS}</style>
</head>
<body>
<main>
  <header class="page">
    <p class="eyebrow">UNW Shuttle · GPX tuning</p>
    <h1>Run report</h1>
    <p class="sub">Schema v${report.schemaVersion} · generated ${esc(
      report.generatedAt,
    )} · route ${esc(report.options.route)} · stop radius ${esc(
      formatMeters(report.options.stopRadiusMeters),
    )} · STAGING_LEAD_SECONDS=${report.options.stagingLeadSeconds} · STAGING_MOVE_SECONDS=${
      report.options.stagingMoveSeconds
    }</p>
  </header>
  ${errorSection}
  ${runSections}
  ${aggregateSection(report)}
  <footer>Self-contained report. Open GPX Tracker recordings stay local; do not commit raw runs.</footer>
</main>
</body>
</html>
`;
}
