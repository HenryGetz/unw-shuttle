import { describe, expect, it } from 'vitest';
import type { RouteVariant } from '../../src/data/types';
import { findDeviations, fitForSection } from './deviations';
import { buildTrace } from './trace';
import { framesToGpxPoints, TEST_ORIGIN } from './test-fixtures';

const ROUTE: RouteVariant = {
  id: 'bypass',
  points: [
    [0, 0],
    [100, 0],
  ],
  length: 100,
  stopAt: {},
};

describe('route deviations', () => {
  it('projects points and groups a sustained cross-track excursion', () => {
    const trace = buildTrace(
      framesToGpxPoints([
        { x: 0, z: 0, seconds: 0 },
        { x: 20, z: 0, seconds: 10 },
        { x: 40, z: 30, seconds: 20 },
        { x: 60, z: 30, seconds: 30 },
        { x: 80, z: 0, seconds: 40 },
        { x: 100, z: 0, seconds: 50 },
      ], TEST_ORIGIN),
      ROUTE,
      TEST_ORIGIN,
    );

    expect(trace.points[2].crossTrack).toBeCloseTo(30, 6);
    const deviations = findDeviations(trace, { thresholdMeters: 20, minDurationSeconds: 5 });

    expect(deviations).toHaveLength(1);
    expect(deviations[0].startIndex).toBe(2);
    expect(deviations[0].endIndex).toBe(3);
    expect(deviations[0].maxErrorMeters).toBeCloseTo(30, 6);
    expect(deviations[0].meanErrorMeters).toBeCloseTo(30, 6);
    expect(deviations[0].pointCount).toBe(2);
    expect(deviations[0].durationSeconds).toBe(10);
  });

  it('summarizes only points in the requested route section', () => {
    const trace = buildTrace(
      framesToGpxPoints([
        { x: 0, z: 0, seconds: 0 },
        { x: 20, z: 0, seconds: 5 },
        { x: 40, z: 30, seconds: 10 },
        { x: 60, z: 30, seconds: 15 },
        { x: 80, z: 0, seconds: 20 },
        { x: 100, z: 0, seconds: 25 },
      ], TEST_ORIGIN),
      ROUTE,
      TEST_ORIGIN,
    );

    expect(fitForSection(trace, 30, 70)).toMatchObject({
      count: 2,
    });
    expect(fitForSection(trace, 30, 70).mean).toBeCloseTo(30, 6);
    expect(fitForSection(trace, 30, 70).median).toBeCloseTo(30, 6);
    expect(fitForSection(trace, 30, 70).max).toBeCloseTo(30, 6);
    expect(fitForSection(trace, 0, 10).max).toBe(0);
  });

  it('ignores an isolated one-point blip', () => {
    const trace = buildTrace(
      framesToGpxPoints([
        { x: 0, z: 0, seconds: 0 },
        { x: 20, z: 0, seconds: 5 },
        { x: 40, z: 30, seconds: 10 },
        { x: 60, z: 0, seconds: 15 },
        { x: 80, z: 0, seconds: 20 },
        { x: 100, z: 0, seconds: 25 },
      ], TEST_ORIGIN),
      ROUTE,
      TEST_ORIGIN,
    );

    expect(findDeviations(trace, { thresholdMeters: 20, minDurationSeconds: 5 })).toEqual([]);
  });
});
