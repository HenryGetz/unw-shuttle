import type {
  AggregateReport,
  RunReport,
  StopDeltaReport,
  TuningReport,
} from './report';
import { campusDate, formatDelta, formatDuration, formatMeters } from './format';

function pad(value: string, width: number): string {
  return value.length >= width ? value : value.padEnd(width);
}

function stopTable(run: RunReport): string[] {
  const scheduled = new Map((run.trip?.scheduledStops ?? []).map((stop) => [stop.stopId, stop]));
  const deltas = new Map<string, StopDeltaReport>(
    (run.trip?.deltas ?? []).map((delta) => [delta.stopId, delta]),
  );
  const observed = new Map(run.stops.map((stop) => [stop.stopId, stop]));
  const rows: string[][] = [
    ['Stop', 'Arrive', 'Depart', 'Dwell', 'Dist err', 'Published', 'Delta'],
  ];

  for (const stopId of run.route.stops) {
    const visit = observed.get(stopId);
    const schedule = scheduled.get(stopId);
    const delta = deltas.get(stopId);
    rows.push([
      run.stops.find((stop) => stop.stopId === stopId)?.label ?? delta?.label ?? stopId,
      visit?.arrivalCampus ?? '—',
      visit?.departureCampus ?? '—',
      visit ? formatDuration(visit.dwellSeconds) : '—',
      visit ? formatMeters(visit.distanceErrorMeters) : '—',
      schedule?.timeLabel ?? '—',
      delta?.deltaSeconds === undefined || delta?.deltaSeconds === null
        ? visit
          ? '—'
          : 'not seen'
        : formatDelta(delta.deltaSeconds),
    ]);
  }

  const widths = rows[0].map((_, column) =>
    Math.max(...rows.map((row) => row[column].length)),
  );
  return rows.map((row, index) => {
    const line = row.map((value, column) => pad(value, widths[column])).join('  ');
    return index === 0 ? `${line}\n${widths.map((width) => '-'.repeat(width)).join('  ')}` : line;
  });
}

function stagingLines(run: RunReport): string[] {
  const staging = run.staging;
  if (!staging.available) {
    return [`Staging: unavailable — ${staging.reason ?? 'no pre-trip movement detected'}.`];
  }
  const leadLine = staging.leadCensored
    ? `  Lead not observable: the bus moved after the published ${staging.scheduledDepartureLabel} departure; departed ${staging.observedDepartureCampus} (${formatDelta(
        staging.observedDepartureDeltaSeconds,
      )}).`
    : `  Lead ${formatDuration(
        staging.leadBeforeScheduledDepartureSeconds ?? 0,
      )} before the published ${staging.scheduledDepartureLabel} departure; waited ${formatDuration(
        staging.waitBeforeScheduledDepartureSeconds ?? 0,
      )}; departed ${staging.observedDepartureCampus} (${formatDelta(
        staging.observedDepartureDeltaSeconds,
      )}).`;
  return [
    `Staging: The Mel ${staging.movementStartCampus} → Ramseyer ${staging.arrivalCampus} (${formatDuration(
      staging.movementDurationSeconds ?? 0,
    )}, ${formatMeters(staging.movementDistanceMeters ?? 0)})`,
    leadLine,
    `  STAGING_LEAD_SECONDS=${staging.configuredLeadSeconds}: observed lead ${formatDuration(
      staging.leadBeforeScheduledDepartureSeconds ?? 0,
    )} → ${
      staging.leadCensored
        ? `censored, keep ${staging.configuredLeadSeconds}s`
        : staging.leadAction === 'keep'
          ? 'keep'
          : `consider ${staging.suggestedLeadSeconds}s`
    }; ` +
      `STAGING_MOVE_SECONDS=${staging.configuredMoveSeconds}: observed move ${formatDuration(
        staging.movementDurationSeconds ?? 0,
      )} → ${staging.moveAction === 'keep' ? 'keep' : `consider ${staging.suggestedMoveSeconds}s`}.`,
  ];
}

function sanityLines(run: RunReport): string[] {
  const sanity = run.sanity;
  const lines = [
    `Sanity: ${sanity.quality} — ${sanity.gaps.length} GPS gap${
      sanity.gaps.length === 1 ? '' : 's'
    }, ${sanity.jumps.length} implausible jump${
      sanity.jumps.length === 1 ? '' : 's'
    }, max speed ${(sanity.maxSpeedMps * 3.6).toFixed(1)} km/h.`,
  ];
  for (const gap of sanity.gaps.slice(0, 4)) {
    lines.push(
      `  gap ${gap.startCampus}→${gap.endCampus} ${formatDuration(gap.gapSeconds)} (${formatMeters(
        gap.distanceMeters,
      )})`,
    );
  }
  if (sanity.gaps.length > 4) lines.push(`  … ${sanity.gaps.length - 4} more gap(s)`);
  for (const jump of sanity.jumps.slice(0, 3)) {
    lines.push(
      `  jump ${jump.startCampus}→${jump.endCampus} ${formatMeters(jump.distanceMeters)} at ${(
        jump.speedMps * 3.6
      ).toFixed(0)} km/h`,
    );
  }
  return lines;
}

function deviationLines(run: RunReport): string[] {
  if (run.deviations.length === 0) {
    return [`Deviations: none over ${formatMeters(run.geometry.deviationThresholdMeters)}.`];
  }
  const lines = [
    `Deviations > ${formatMeters(run.geometry.deviationThresholdMeters)}: ${run.deviations.length}`,
  ];
  for (const deviation of run.deviations) {
    lines.push(
      `  ${deviation.startCampus}–${deviation.endCampus} (${formatDuration(
        deviation.durationSeconds,
      )}), max ${formatMeters(deviation.maxErrorMeters)}, mean ${formatMeters(
        deviation.meanErrorMeters,
      )}, ${deviation.pointCount} pts`,
    );
    const samples = deviation.points
      .slice(0, 6)
      .map((point) => `${point.campus} ${formatMeters(point.crossTrackMeters)}`)
      .join(' · ');
    lines.push(`    ${samples}${deviation.points.length > 6 ? ' · …' : ''}`);
  }
  return lines;
}

function renderRun(run: RunReport): string[] {
  const lines: string[] = [];
  lines.push(`Source: ${run.sourceFile}`);
  lines.push(
    `Run: ${campusDate(Date.parse(run.recorded.start))} ${run.recorded.startCampus}–${run.recorded.endCampus} (${formatDuration(
      run.recorded.durationSeconds,
    )}, ${run.recorded.pointCount} points)`,
  );
  lines.push(
    `Service: ${run.service.label} (${run.service.weekday})${run.service.reason ? ` — ${run.service.reason}` : ''}`,
  );
  lines.push(
    `Route: ${run.route.selected} (${run.route.selectionReason}); length ${formatMeters(
      run.route.lengthMeters,
    )}`,
  );
  if (run.trip) {
    lines.push(
      `Trip: ${run.trip.label} (${run.trip.id}) — MAE ${formatDuration(
        run.trip.maeSeconds,
      )}, max ${formatDuration(run.trip.maxAbsDeltaSeconds)}, bias ${formatDelta(
        run.trip.biasSeconds,
      )}, ${run.trip.matchedStopCount} matched stop(s)`,
    );
  } else {
    lines.push(`Trip: no match — ${run.tripMatchNote ?? 'no scheduled trip nearby'}.`);
  }
  lines.push('');
  lines.push(...stopTable(run));
  lines.push('');
  lines.push(
    `Geometry: median ${formatMeters(run.geometry.medianCrossTrackMeters)} · p95 ${formatMeters(
      run.geometry.p95CrossTrackMeters,
    )} · max ${formatMeters(run.geometry.maxCrossTrackMeters)} · mean ${formatMeters(
      run.geometry.meanCrossTrackMeters,
    )} (${run.geometry.routeId}, ${run.geometry.pointCount} pts)`,
  );
  if (run.geometry.akensonLoop) {
    const loop = run.geometry.akensonLoop;
    lines.push(
      `Akenson loop: median ${formatMeters(loop.medianCrossTrackMeters)} · p95 ${formatMeters(
        loop.p95CrossTrackMeters,
      )} · max ${formatMeters(loop.maxCrossTrackMeters)} (${loop.count} pts)`,
    );
  }
  lines.push(...deviationLines(run));
  lines.push('');
  lines.push(...stagingLines(run));
  lines.push('');
  lines.push(...sanityLines(run));
  lines.push('');
  lines.push('Suggested tuning');
  for (const suggestion of run.suggestions) lines.push(`  • ${suggestion}`);
  return lines;
}

function renderAggregate(aggregate: AggregateReport): string[] {
  const lines: string[] = ['', `Aggregate (${aggregate.runCount} run${aggregate.runCount === 1 ? '' : 's'})`];
  for (const trip of aggregate.trips) {
    lines.push(
      `  ${trip.sourceFile}: ${trip.tripLabel ?? 'no trip'}${trip.maeSeconds === null ? '' : ` (MAE ${formatDuration(trip.maeSeconds)})`}`,
    );
  }
  if (aggregate.stops.length > 0) {
    lines.push('  Stops:');
    for (const stop of aggregate.stops) {
      const schedule =
        stop.scheduleSampleCount === 0
          ? 'no schedule samples'
          : `${stop.scheduleSampleCount} schedule sample(s), median Δ ${formatDelta(
              stop.medianScheduleDeltaSeconds,
            )}`;
      lines.push(
        `    ${stop.label}: ${stop.visitCount} visit(s), median dist ${formatMeters(
          stop.medianDistanceErrorMeters,
        )}, max ${formatMeters(stop.maxDistanceErrorMeters)}, median dwell ${formatDuration(
          stop.medianDwellSeconds,
        )}, ${schedule}`,
      );
    }
  }
  lines.push(
    `  Geometry: median-of-medians ${formatMeters(
      aggregate.geometry.medianOfMediansMeters,
    )}, worst p95 ${formatMeters(aggregate.geometry.worstP95Meters)}, worst max ${formatMeters(
      aggregate.geometry.worstMaxMeters,
    )}`,
  );
  const staging = aggregate.staging;
  if (staging.medianMovementSeconds !== null) {
    const lead =
      staging.medianLeadSeconds === null
        ? staging.leadCensoredRuns > 0
          ? `lead not observable (${staging.leadCensoredRuns} censored run${
              staging.leadCensoredRuns === 1 ? '' : 's'
            } excluded)`
          : 'lead unavailable'
        : `median lead ${formatDuration(staging.medianLeadSeconds)} vs ${
            staging.configuredLeadSeconds
          }s (${staging.leadAction})${
            staging.leadCensoredRuns > 0
              ? `, ${staging.leadCensoredRuns} censored run${
                  staging.leadCensoredRuns === 1 ? '' : 's'
                } excluded`
              : ''
          }`;
    lines.push(
      `  Staging: median move ${formatDuration(staging.medianMovementSeconds)} vs ${staging.configuredMoveSeconds}s (${staging.moveAction}), ${lead}`,
    );
  }
  if (aggregate.suggestions.length > 0) {
    lines.push('  Suggested tuning:');
    for (const suggestion of aggregate.suggestions) lines.push(`    • ${suggestion}`);
  }
  return lines;
}

export function renderConsole(report: TuningReport): string {
  const lines: string[] = [
    'UNW Shuttle GPX tuning',
    '=====================',
    `Schema v${report.schemaVersion} · generated ${report.generatedAt}`,
    '',
  ];

  if (report.errors.length > 0) {
    lines.push('Errors');
    for (const error of report.errors) lines.push(`  ${error.sourceFile}: ${error.message}`);
    lines.push('');
  }

  report.runs.forEach((run, index) => {
    if (index > 0) lines.push('', '---------------------', '');
    lines.push(...renderRun(run));
  });

  if (report.runs.length > 1) lines.push(...renderAggregate(report.aggregate));

  return `${lines.join('\n')}\n`;
}
