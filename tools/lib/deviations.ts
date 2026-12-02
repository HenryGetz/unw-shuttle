import { summarizeErrors, simplifyPath, type ErrorSummary } from './geo';
import type { Trace, TracePoint } from './trace';

export interface DeviationPoint {
  index: number;
  timeMs: number;
  lat: number;
  lon: number;
  x: number;
  z: number;
  crossTrackMeters: number;
}

export interface Deviation {
  startMs: number;
  endMs: number;
  startIndex: number;
  endIndex: number;
  durationSeconds: number;
  maxErrorMeters: number;
  meanErrorMeters: number;
  pointCount: number;
  points: DeviationPoint[];
}

export interface DeviationOptions {
  thresholdMeters: number;
  minDurationSeconds?: number;
  mergeGapSeconds?: number;
  simplifyToleranceMeters?: number;
  maxPoints?: number;
}

function toDeviationPoint(point: TracePoint): DeviationPoint {
  return {
    index: point.index,
    timeMs: point.timeMs,
    lat: point.lat,
    lon: point.lon,
    x: point.x,
    z: point.z,
    crossTrackMeters: point.crossTrack,
  };
}

function simplifyDeviationPoints(
  points: DeviationPoint[],
  tolerance: number,
  maxPoints: number,
): DeviationPoint[] {
  if (points.length <= maxPoints) return points;
  const simplified = simplifyPath(
    points.map((point) => ({ ...point, x: point.x, z: point.z })),
    tolerance,
  );
  if (simplified.length <= maxPoints) return simplified;

  const maxIndex = points.reduce(
    (best, point, index) => (point.crossTrackMeters > points[best].crossTrackMeters ? index : best),
    0,
  );
  const selected = new Set<number>([0, points.length - 1, maxIndex]);
  const remaining = Math.max(0, maxPoints - selected.size);
  for (let i = 1; i <= remaining; i += 1) {
    selected.add(Math.round((i * (points.length - 1)) / (remaining + 1)));
  }
  return [...selected].sort((a, b) => a - b).slice(0, maxPoints).map((index) => points[index]);
}

export function findDeviations(trace: Trace, options: DeviationOptions): Deviation[] {
  const threshold = options.thresholdMeters;
  const minDurationSeconds = options.minDurationSeconds ?? 5;
  const mergeGapSeconds = options.mergeGapSeconds ?? 5;
  const simplifyTolerance = options.simplifyToleranceMeters ?? 2;
  const maxPoints = options.maxPoints ?? 12;

  const groups: TracePoint[][] = [];
  let current: TracePoint[] = [];
  for (const point of trace.points) {
    if (point.crossTrack > threshold) {
      current.push(point);
    } else if (current.length > 0) {
      groups.push(current);
      current = [];
    }
  }
  if (current.length > 0) groups.push(current);

  const merged: TracePoint[][] = [];
  for (const group of groups) {
    const previous = merged.at(-1);
    const previousEnd = previous?.at(-1);
    if (
      previous &&
      previousEnd &&
      (group[0].timeMs - previousEnd.timeMs) / 1000 <= mergeGapSeconds
    ) {
      previous.push(...group);
    } else {
      merged.push([...group]);
    }
  }

  return merged
    .filter((group) => {
      const duration = (group.at(-1)!.timeMs - group[0].timeMs) / 1000;
      return duration >= minDurationSeconds || group.length >= 3;
    })
    .map((group) => {
      const errors = group.map((point) => point.crossTrack);
      const summary: ErrorSummary = summarizeErrors(errors);
      return {
        startMs: group[0].timeMs,
        endMs: group.at(-1)!.timeMs,
        startIndex: group[0].index,
        endIndex: group.at(-1)!.index,
        durationSeconds: (group.at(-1)!.timeMs - group[0].timeMs) / 1000,
        maxErrorMeters: summary.max,
        meanErrorMeters: summary.mean,
        pointCount: group.length,
        points: simplifyDeviationPoints(
          group.map(toDeviationPoint),
          simplifyTolerance,
          maxPoints,
        ),
      };
    })
    .sort((a, b) => a.startMs - b.startMs);
}

export function fitForSection(trace: Trace, fromAlong: number, toAlong: number): ErrorSummary {
  return summarizeErrors(
    trace.points
      .filter((point) => point.along >= fromAlong && point.along <= toAlong)
      .map((point) => point.crossTrack),
  );
}
