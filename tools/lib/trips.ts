import type { ServiceDay, StopId, Trip } from '../../src/data/types';
import type { RouteId } from './app-data';
import { stopLabel } from './app-data';
import { campusSecondsAt, routeIdForTrip, scheduledStopTime, tripLabel } from './service';
import type { StopVisit } from './stops';

export interface StopDelta {
  stopId: StopId;
  label: string;
  observedArrivalMs: number;
  observedDepartureMs: number;
  dwellSeconds: number;
  scheduledMinutes: number | null;
  scheduledKind: 'departure' | 'drop-off' | null;
  deltaSeconds: number | null;
}

export interface TripMatch {
  trip: Trip;
  routeId: RouteId;
  label: string;
  score: number;
  maeSeconds: number;
  maxAbsDeltaSeconds: number;
  biasSeconds: number;
  matchedStopCount: number;
  deltas: StopDelta[];
}

const MAX_MAE_SECONDS = 600;
const MAX_ABS_DELTA_SECONDS = 1800;
const ROUTE_MISMATCH_PENALTY_SECONDS = 900;

export function matchTrip(
  service: ServiceDay,
  visits: readonly StopVisit[],
  selectedRouteId: RouteId,
): { match: TripMatch | null; reason: string | null } {
  if (visits.length === 0) {
    return { match: null, reason: 'No stop visits were detected.' };
  }

  let best: TripMatch | null = null;

  for (const trip of service.trips) {
    const deltas: StopDelta[] = visits.map((visit) => {
      const scheduled = scheduledStopTime(trip, visit.stopId);
      const referenceMs = scheduled?.kind === 'drop-off' ? visit.arrivalMs : visit.departureMs;
      return {
        stopId: visit.stopId,
        label: stopLabel(visit.stopId),
        observedArrivalMs: visit.arrivalMs,
        observedDepartureMs: visit.departureMs,
        dwellSeconds: visit.dwellSeconds,
        scheduledMinutes: scheduled?.minutes ?? null,
        scheduledKind: scheduled?.kind ?? null,
        deltaSeconds:
          scheduled === null ? null : campusSecondsAt(referenceMs) - scheduled.minutes * 60,
      };
    });

    const matched = deltas.filter(
      (delta): delta is StopDelta & { deltaSeconds: number } => delta.deltaSeconds !== null,
    );
    if (matched.length === 0) continue;

    const absolute = matched.map((delta) => Math.abs(delta.deltaSeconds));
    const mae = absolute.reduce((sum, value) => sum + value, 0) / absolute.length;
    const maxAbs = Math.max(...absolute);
    const bias =
      matched.reduce((sum, delta) => sum + delta.deltaSeconds, 0) / matched.length;
    if (mae > MAX_MAE_SECONDS || maxAbs > MAX_ABS_DELTA_SECONDS) continue;

    const routePenalty =
      routeIdForTrip(trip) === selectedRouteId ? 0 : ROUTE_MISMATCH_PENALTY_SECONDS;
    const score = routePenalty + mae + maxAbs * 0.1;
    const candidate: TripMatch = {
      trip,
      routeId: routeIdForTrip(trip),
      label: tripLabel(service, trip),
      score,
      maeSeconds: mae,
      maxAbsDeltaSeconds: maxAbs,
      biasSeconds: bias,
      matchedStopCount: matched.length,
      deltas: deltas.sort(
        (a, b) =>
          (a.scheduledMinutes ?? Number.POSITIVE_INFINITY) -
            (b.scheduledMinutes ?? Number.POSITIVE_INFINITY) ||
          a.observedArrivalMs - b.observedArrivalMs,
      ),
    };

    if (
      !best ||
      candidate.score < best.score ||
      (candidate.score === best.score && candidate.maxAbsDeltaSeconds < best.maxAbsDeltaSeconds)
    ) {
      best = candidate;
    }
  }

  if (!best) {
    return {
      match: null,
      reason: `No ${service.label} trip was within ${MAX_MAE_SECONDS / 60} minutes of the observed stop times.`,
    };
  }
  return { match: best, reason: null };
}
