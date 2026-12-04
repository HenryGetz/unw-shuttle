import type { StopId } from '../../src/data/types';
import { STOP_IDS, stopLabel } from './app-data';
import { median, round } from './geo';
import type { AggregateReport, AggregateStopReport, RunReport } from './report';
import { recommendStaging } from './staging';

function medianOrNull(values: number[]): number | null {
  return values.length === 0 ? null : round(median(values), 1);
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function buildAggregateStops(runs: readonly RunReport[]): AggregateStopReport[] {
  const stopIds = new Set<StopId>();
  for (const run of runs) {
    for (const stop of run.stops) stopIds.add(stop.stopId);
  }

  return [...stopIds]
    .sort((a, b) => STOP_IDS.indexOf(a) - STOP_IDS.indexOf(b))
    .map((stopId) => {
      const visits = runs.flatMap((run) => run.stops.filter((stop) => stop.stopId === stopId));
      const deltas = runs.flatMap((run) =>
        (run.trip?.deltas ?? [])
          .filter((delta) => delta.stopId === stopId && delta.deltaSeconds !== null)
          .map((delta) => delta.deltaSeconds as number),
      );
      return {
        stopId,
        label: stopLabel(stopId),
        visitCount: visits.length,
        medianDistanceErrorMeters: round(median(visits.map((visit) => visit.distanceErrorMeters)), 2),
        maxDistanceErrorMeters: round(
          Math.max(0, ...visits.map((visit) => visit.distanceErrorMeters)),
          2,
        ),
        medianDwellSeconds: round(median(visits.map((visit) => visit.dwellSeconds)), 1),
        scheduleSampleCount: deltas.length,
        medianScheduleDeltaSeconds: medianOrNull(deltas),
        meanScheduleDeltaSeconds:
          deltas.length === 0
            ? null
            : round(deltas.reduce((sum, value) => sum + value, 0) / deltas.length, 1),
      };
    });
}

export function aggregateRuns(
  runs: readonly RunReport[],
  configuredLeadSeconds: number,
  configuredMoveSeconds: number,
): AggregateReport {
  const medians = runs.map((run) => run.geometry.medianCrossTrackMeters);
  const p95s = runs.map((run) => run.geometry.p95CrossTrackMeters);
  const maxima = runs.map((run) => run.geometry.maxCrossTrackMeters);

  const stagingRuns = runs.filter((run) => run.staging.available);
  const movementSeconds = stagingRuns
    .map((run) => run.staging.movementDurationSeconds)
    .filter((value): value is number => value !== null);
  const leadCensoredRuns = stagingRuns.filter((run) => run.staging.leadCensored).length;
  const leadSeconds = stagingRuns
    .filter((run) => !run.staging.leadCensored)
    .map((run) => run.staging.leadBeforeScheduledDepartureSeconds)
    .filter((value): value is number => value !== null);
  const medianMovementSeconds = medianOrNull(movementSeconds);
  const medianLeadSeconds = medianOrNull(leadSeconds);
  const move = medianMovementSeconds === null
    ? { action: 'none' as const, suggested: configuredMoveSeconds }
    : recommendStaging(medianMovementSeconds, configuredMoveSeconds);
  const lead = medianLeadSeconds === null
    ? { action: 'none' as const, suggested: configuredLeadSeconds }
    : recommendStaging(medianLeadSeconds, configuredLeadSeconds);

  return {
    runCount: runs.length,
    trips: runs.map((run) => ({
      sourceFile: run.sourceFile,
      tripId: run.trip?.id ?? null,
      tripLabel: run.trip?.label ?? null,
      maeSeconds: run.trip?.maeSeconds ?? null,
    })),
    stops: buildAggregateStops(runs),
    geometry: {
      medianOfMediansMeters: round(median(medians), 2),
      worstP95Meters: round(Math.max(0, ...p95s), 2),
      worstMaxMeters: round(Math.max(0, ...maxima), 2),
    },
    staging: {
      sampleCount: movementSeconds.length,
      leadCensoredRuns,
      medianMovementSeconds,
      medianLeadSeconds,
      configuredLeadSeconds,
      configuredMoveSeconds,
      suggestedLeadSeconds: lead.suggested,
      suggestedMoveSeconds: move.suggested,
      leadAction: lead.action,
      moveAction: move.action,
    },
    warnings: unique(runs.flatMap((run) => run.sanity.warnings)),
    suggestions: unique(runs.flatMap((run) => run.suggestions)),
  };
}
