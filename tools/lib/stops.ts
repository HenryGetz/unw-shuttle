import type { StopId } from '../../src/data/types';
import { STOP_INFO, stopsForRoute } from './app-data';
import { distance } from './geo';
import type { Trace, TracePoint } from './trace';

export interface StopVisit {
  stopId: StopId;
  arrivalMs: number;
  departureMs: number;
  dwellSeconds: number;
  distanceErrorMeters: number;
  minDistancePointIndex: number;
  firstPointIndex: number;
  lastPointIndex: number;
  pointCount: number;
  stopAtMeters: number;
}

export interface StopDetectionOptions {
  stopRadiusMeters: number;
  alongToleranceMeters?: number;
  /** A stop can sit slightly off the route; a nearby dwell is still a visit. */
  nearRadiusMeters?: number;
  slowSpeedMps?: number;
  groupGapSeconds?: number;
  minDwellSeconds?: number;
  /** A tracker pause followed by a stationary point marks a stop that only briefly moved. */
  gapDwellSeconds?: number;
}

export const DEFAULT_STOP_DETECTION: Required<Omit<StopDetectionOptions, 'stopRadiusMeters'>> = {
  alongToleranceMeters: 25,
  nearRadiusMeters: 30,
  slowSpeedMps: 2.4,
  groupGapSeconds: 90,
  minDwellSeconds: 3,
  gapDwellSeconds: 30,
};

/** A point is in the stop's corridor only near the stop's route distance. */
function inStopCorridor(point: TracePoint, stopAt: number, alongTolerance: number) {
  return Math.abs(point.along - stopAt) <= alongTolerance;
}

export function detectStopVisits(trace: Trace, options: StopDetectionOptions): StopVisit[] {
  const radius = options.stopRadiusMeters;
  const alongTolerance = options.alongToleranceMeters ?? Math.min(radius, DEFAULT_STOP_DETECTION.alongToleranceMeters);
  const nearRadius = options.nearRadiusMeters ?? DEFAULT_STOP_DETECTION.nearRadiusMeters;
  const slowSpeed = options.slowSpeedMps ?? DEFAULT_STOP_DETECTION.slowSpeedMps;
  const groupGapSeconds = options.groupGapSeconds ?? DEFAULT_STOP_DETECTION.groupGapSeconds;
  const minDwellSeconds = options.minDwellSeconds ?? DEFAULT_STOP_DETECTION.minDwellSeconds;
  const gapDwellSeconds = options.gapDwellSeconds ?? DEFAULT_STOP_DETECTION.gapDwellSeconds;

  const visits: StopVisit[] = [];

  for (const stopId of stopsForRoute(trace.route)) {
    const stopAt = trace.route.stopAt[stopId];
    if (stopAt === undefined) continue;
    const stop = STOP_INFO[stopId];

    const candidates = trace.points.filter((point) => {
      const meters = distance(point, stop);
      return (
        meters <= radius &&
        (inStopCorridor(point, stopAt, alongTolerance) || meters <= nearRadius)
      );
    });

    const groups: TracePoint[][] = [];
    for (const point of candidates) {
      const lastGroup = groups.at(-1);
      const last = lastGroup?.at(-1);
      if (!last || (point.timeMs - last.timeMs) / 1000 > groupGapSeconds) {
        groups.push([point]);
      } else {
        lastGroup!.push(point);
      }
    }

    for (const group of groups) {
      const slow = group.filter((point, index) => {
        const outgoing =
          point.index === trace.points.at(-1)?.index ? point.speedInMps : point.speedOutMps;
        if (outgoing <= slowSpeed) return true;
        if (index === 0 || point.speedInMps > slowSpeed) return false;
        return (point.timeMs - group[index - 1].timeMs) / 1000 > gapDwellSeconds;
      });
      if (slow.length === 0) continue;
      const slowDwellSeconds = (slow.at(-1)!.timeMs - slow[0].timeMs) / 1000;
      if (slow.length < 2 && slowDwellSeconds < minDwellSeconds) continue;

      let closest = group[0];
      for (const point of group) {
        if (distance(point, stop) < distance(closest, stop)) closest = point;
      }
      const arrivalMs = slow[0].timeMs;
      const departureMs = slow.at(-1)!.timeMs;
      visits.push({
        stopId,
        arrivalMs,
        departureMs,
        dwellSeconds: (departureMs - arrivalMs) / 1000,
        distanceErrorMeters: distance(closest, stop),
        minDistancePointIndex: closest.index,
        firstPointIndex: group[0].index,
        lastPointIndex: group.at(-1)!.index,
        pointCount: group.length,
        stopAtMeters: stopAt,
      });
    }
  }

  return visits.sort((a, b) => a.arrivalMs - b.arrivalMs);
}
