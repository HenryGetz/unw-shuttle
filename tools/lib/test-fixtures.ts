import type { GpxPoint } from './gpx';
import { localToLatLon, type LocalPoint, type Origin } from './geo';

export const TEST_ORIGIN: Origin = { lat: 45.0337, lon: -93.1678 };
export const TEST_START_MS = Date.parse('2026-12-02T15:50:00Z');

export interface Frame extends LocalPoint {
  /** Seconds after TEST_START_MS. */
  seconds: number;
}

export function framesToGpxPoints(
  frames: readonly Frame[],
  origin: Origin = TEST_ORIGIN,
  startMs = TEST_START_MS,
): GpxPoint[] {
  return frames.map((frame, index) => ({
    ...localToLatLon(frame, origin),
    ele: null,
    timeMs: startMs + frame.seconds * 1000,
    index,
  }));
}
