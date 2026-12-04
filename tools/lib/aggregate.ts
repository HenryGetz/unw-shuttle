import type { StopId } from '../../src/data/types';
import { STOP_IDS, stopLabel } from './app-data';
import { mean, median, round } from './geo';
import type { AggregateReport, AggregateStopReport, RunReport } from './report';
import { recommendStaging } from './staging';

function meanOrNull(values: readonly number[], decimals = 1): number | null {
  return values.length === 0 ? null : round(mean(values), decimals);
}

function medianOrNull(values: readonly number[]): number | null {
  return values.length === 0 ? null : round(median(values), 1);
}

function minOrNull(values: readonly number[]): number | null {
  return values.length === 0 ? null : round(Math.min(...values), 1);
}

function maxOrNull(values: readonly number[]): number | null {
  return values.length === 0 ? null : round(Math.max(...values), 1);
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function allScheduleDeltas(runs: readonly RunReport[]): number[] {
  return runs.flatMap((run) =>
    (run.trip?.deltas ?? [])
      .filter((delta) => delta.deltaSeconds !== null)
      .map((delta) => delta.deltaSeconds as number),
  );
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
        meanDistanceErrorMeters: round(
          mean(visits.map((visit) => visit.distanceErrorMeters)),
          2,
        ),
        medianDistanceErrorMeters: round(median(visits.map((visit) => visit.distanceErrorMeters)), 2),
        maxDistanceErrorMeters: round(
          Math.max(0, ...visits.map((visit) => visit.distanceErrorMeters)),
          2,
        ),
        meanDwellSeconds: round(mean(visits.map((visit) => visit.dwellSeconds)), 1),
        medianDwellSeconds: round(median(visits.map((visit) => visit.dwellSeconds)), 1),
        scheduleSampleCount: deltas.length,
        medianScheduleDeltaSeconds: medianOrNull(deltas),
        meanScheduleDeltaSeconds: meanOrNull(deltas),
        minScheduleDeltaSeconds: minOrNull(deltas),
        maxScheduleDeltaSeconds: maxOrNull(deltas),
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
  const meanErrors = runs.map((run) => run.geometry.meanCrossTrackMeters);

  const matchedTrips = runs.flatMap((run) => (run.trip === null ? [] : [run.trip]));
  const scheduleDeltas = allScheduleDeltas(runs);

  const stagingRuns = runs.filter((run) => run.staging.available);
  const movementSeconds = stagingRuns
    .map((run) => run.staging.movementDurationSeconds)
    .filter((value): value is number => value !== null);
  const leadCensoredRuns = stagingRuns.filter((run) => run.staging.leadCensored).length;
  const leadSeconds = stagingRuns
    .filter((run) => !run.staging.leadCensored)
    .map((run) => run.staging.leadBeforeScheduledDepartureSeconds)
    .filter((value): value is number => value !== null);
  const meanMovementSeconds = meanOrNull(movementSeconds);
  const meanLeadSeconds = meanOrNull(leadSeconds);
  const medianMovementSeconds = medianOrNull(movementSeconds);
  const medianLeadSeconds = medianOrNull(leadSeconds);
  const move = meanMovementSeconds === null
    ? { action: 'none' as const, suggested: configuredMoveSeconds }
    : recommendStaging(meanMovementSeconds, configuredMoveSeconds);
  const lead = meanLeadSeconds === null
    ? { action: 'none' as const, suggested: configuredLeadSeconds }
    : recommendStaging(meanLeadSeconds, configuredLeadSeconds);

  return {
    runCount: runs.length,
    trips: runs.map((run) => ({
      sourceFile: run.sourceFile,
      tripId: run.trip?.id ?? null,
      tripLabel: run.trip?.label ?? null,
      maeSeconds: run.trip?.maeSeconds ?? null,
    })),
    tripAverages: {
      matchedRunCount: matchedTrips.length,
      meanMaeSeconds: meanOrNull(matchedTrips.map((trip) => trip.maeSeconds)),
      meanBiasSeconds: meanOrNull(matchedTrips.map((trip) => trip.biasSeconds)),
      meanMaxAbsDeltaSeconds: meanOrNull(
        matchedTrips.map((trip) => trip.maxAbsDeltaSeconds),
      ),
    },
    schedule: {
      sampleCount: scheduleDeltas.length,
      meanDeltaSeconds: meanOrNull(scheduleDeltas),
      medianDeltaSeconds: medianOrNull(scheduleDeltas),
      minDeltaSeconds: minOrNull(scheduleDeltas),
      maxDeltaSeconds: maxOrNull(scheduleDeltas),
    },
    stops: buildAggregateStops(runs),
    geometry: {
      meanMedianCrossTrackMeters: meanOrNull(medians, 2) ?? 0,
      meanP95CrossTrackMeters: meanOrNull(p95s, 2) ?? 0,
      meanMaxCrossTrackMeters: meanOrNull(maxima, 2) ?? 0,
      meanMeanCrossTrackMeters: meanOrNull(meanErrors, 2) ?? 0,
      medianOfMediansMeters: round(median(medians), 2),
      worstP95Meters: round(Math.max(0, ...p95s), 2),
      worstMaxMeters: round(Math.max(0, ...maxima), 2),
    },
    staging: {
      sampleCount: movementSeconds.length,
      leadSampleCount: leadSeconds.length,
      leadCensoredRuns,
      meanMovementSeconds,
      meanLeadSeconds,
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
