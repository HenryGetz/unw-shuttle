import type { Trip } from '../../src/data/types';
import { distance, round } from './geo';
import { campusSecondsAt } from './service';
import type { StopVisit } from './stops';
import type { Trace } from './trace';

export interface StagingOptions {
  configuredLeadSeconds: number;
  configuredMoveSeconds: number;
  stagingRadiusMeters?: number;
}

export interface StagingResult {
  available: boolean;
  reason: string | null;
  /** The recording moved after its published departure, so lead is not observable. */
  leadCensored: boolean;
  stagingPoint: { x: number; z: number } | null;
  movementStartMs: number | null;
  arrivalMs: number | null;
  observedDepartureMs: number | null;
  scheduledDepartureMinutes: number | null;
  movementDurationSeconds: number | null;
  movementDistanceMeters: number | null;
  leadBeforeScheduledDepartureSeconds: number | null;
  waitBeforeScheduledDepartureSeconds: number | null;
  observedDepartureDeltaSeconds: number | null;
  configuredLeadSeconds: number;
  configuredMoveSeconds: number;
  suggestedLeadSeconds: number;
  suggestedMoveSeconds: number;
  leadAction: 'keep' | 'increase' | 'decrease' | 'none';
  moveAction: 'keep' | 'increase' | 'decrease' | 'none';
  rationale: string;
}

export function recommendStaging(
  observed: number,
  configured: number,
): { action: 'keep' | 'increase' | 'decrease'; suggested: number; delta: number } {
  const delta = observed - configured;
  const action = Math.abs(delta) < 5 ? 'keep' : delta > 0 ? 'increase' : 'decrease';
  return {
    action,
    suggested: action === 'keep' ? configured : Math.max(5, Math.min(180, Math.round(observed / 5) * 5)),
    delta,
  };
}

export function inferStaging(
  trace: Trace,
  visits: readonly StopVisit[],
  trip: Trip | null,
  options: StagingOptions,
): StagingResult {
  const unavailable = (reason: string): StagingResult => ({
    available: false,
    reason,
    leadCensored: false,
    stagingPoint: null,
    movementStartMs: null,
    arrivalMs: null,
    observedDepartureMs: null,
    scheduledDepartureMinutes: null,
    movementDurationSeconds: null,
    movementDistanceMeters: null,
    leadBeforeScheduledDepartureSeconds: null,
    waitBeforeScheduledDepartureSeconds: null,
    observedDepartureDeltaSeconds: null,
    configuredLeadSeconds: options.configuredLeadSeconds,
    configuredMoveSeconds: options.configuredMoveSeconds,
    suggestedLeadSeconds: options.configuredLeadSeconds,
    suggestedMoveSeconds: options.configuredMoveSeconds,
    leadAction: 'none',
    moveAction: 'none',
    rationale: reason,
  });

  const ramseyer = visits
    .filter((visit) => visit.stopId === 'ramseyer')
    .sort((a, b) => a.arrivalMs - b.arrivalMs)[0];
  if (!ramseyer) return unavailable('No Ramseyer stop visit detected.');
  const scheduledMinutes = trip?.times.ramseyer;
  if (scheduledMinutes === undefined) {
    return unavailable('The matched trip has no published Ramseyer departure.');
  }

  const stagingPoint = trace.prepared.points[0];
  if (!stagingPoint) return unavailable('The route has no staging point.');
  const radius = options.stagingRadiusMeters ?? 3;

  const atStaging = trace.points.filter(
    (point) =>
      point.timeMs <= ramseyer.arrivalMs &&
      distance(point, { x: stagingPoint[0], z: stagingPoint[1] }) <= radius,
  );
  if (atStaging.length === 0) {
    return unavailable('The recording never starts near The Mel staging point.');
  }

  const start = atStaging.at(-1)!;
  const arrivalMs = ramseyer.arrivalMs;
  const observedDepartureMs = ramseyer.departureMs;
  const movementDurationSeconds = (arrivalMs - start.timeMs) / 1000;
  const leadBeforeScheduledDepartureSeconds =
    scheduledMinutes * 60 - campusSecondsAt(start.timeMs);
  const waitBeforeScheduledDepartureSeconds =
    scheduledMinutes * 60 - campusSecondsAt(arrivalMs);
  const observedDepartureDeltaSeconds =
    campusSecondsAt(observedDepartureMs) - scheduledMinutes * 60;

  let movementDistanceMeters = 0;
  const startIndex = trace.points.findIndex((point) => point.index === start.index);
  const endIndex = trace.points.findIndex((point) => point.index === ramseyer.minDistancePointIndex);
  if (startIndex >= 0 && endIndex >= startIndex) {
    for (let i = startIndex + 1; i <= endIndex; i += 1) {
      movementDistanceMeters += distance(trace.points[i - 1], trace.points[i]);
    }
  }

  // A bus that moves after its published departure is late, not evidence for a
  // shorter pre-departure lead. Keep the configured value and exclude this run
  // from aggregate lead recommendations.
  const leadCensored = leadBeforeScheduledDepartureSeconds < 0;
  const lead = leadCensored
    ? {
        action: 'none' as const,
        suggested: options.configuredLeadSeconds,
        delta: leadBeforeScheduledDepartureSeconds - options.configuredLeadSeconds,
      }
    : recommendStaging(leadBeforeScheduledDepartureSeconds, options.configuredLeadSeconds);
  const move = recommendStaging(movementDurationSeconds, options.configuredMoveSeconds);
  const leadRationale = leadCensored
    ? `Observed lead ${round(leadBeforeScheduledDepartureSeconds, 1)}s is censored: the bus moves after its published departure, so it does not show pre-departure staging; keep STAGING_LEAD_SECONDS=${options.configuredLeadSeconds}.`
    : `Observed lead ${round(leadBeforeScheduledDepartureSeconds, 1)}s vs STAGING_LEAD_SECONDS=${
        options.configuredLeadSeconds
      } (${lead.delta >= 0 ? '+' : ''}${round(lead.delta, 1)}s) — ${
        lead.action === 'keep' ? `keep ${options.configuredLeadSeconds}s` : `consider ${lead.suggested}s`
      }.`;
  const rationale = [
    leadRationale,
    `Observed move ${round(movementDurationSeconds, 1)}s vs STAGING_MOVE_SECONDS=${
      options.configuredMoveSeconds
    } (${move.delta >= 0 ? '+' : ''}${round(move.delta, 1)}s) — ${
      move.action === 'keep' ? `keep ${options.configuredMoveSeconds}s` : `consider ${move.suggested}s`
    }.`,
  ].join(' ');

  return {
    available: true,
    reason: null,
    leadCensored,
    stagingPoint: { x: stagingPoint[0], z: stagingPoint[1] },
    movementStartMs: start.timeMs,
    arrivalMs,
    observedDepartureMs,
    scheduledDepartureMinutes: scheduledMinutes,
    movementDurationSeconds,
    movementDistanceMeters,
    leadBeforeScheduledDepartureSeconds,
    waitBeforeScheduledDepartureSeconds,
    observedDepartureDeltaSeconds,
    configuredLeadSeconds: options.configuredLeadSeconds,
    configuredMoveSeconds: options.configuredMoveSeconds,
    suggestedLeadSeconds: lead.suggested,
    suggestedMoveSeconds: move.suggested,
    leadAction: lead.action,
    moveAction: move.action,
    rationale,
  };
}
