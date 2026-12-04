import { describe, expect, it } from 'vitest';
import { MWF_SERVICE } from '../../src/data/schedule';
import { ROUTES, ROUTE_ORIGIN, STOP_INFO } from './app-data';
import { inferStaging, recommendStaging } from './staging';
import type { StopVisit } from './stops';
import { framesToGpxPoints } from './test-fixtures';
import { buildTrace } from './trace';

const START_MS = Date.parse('2026-12-02T15:51:09Z');
const RAM = STOP_INFO.ramseyer;

function ramseyerVisit(arrivalMs: number, departureMs: number): StopVisit {
  return {
    stopId: 'ramseyer',
    arrivalMs,
    departureMs,
    dwellSeconds: (departureMs - arrivalMs) / 1000,
    distanceErrorMeters: 0.7,
    minDistancePointIndex: 2,
    firstPointIndex: 2,
    lastPointIndex: 2,
    pointCount: 1,
    stopAtMeters: 44.2,
  };
}

describe('recommendStaging', () => {
  it('keeps values within five seconds and rounds real changes', () => {
    expect(recommendStaging(43, 41)).toEqual({ action: 'keep', suggested: 41, delta: 2 });
    expect(recommendStaging(60, 41)).toEqual({ action: 'increase', suggested: 60, delta: 19 });
    expect(recommendStaging(30, 41)).toEqual({ action: 'decrease', suggested: 30, delta: -11 });
  });
});

describe('inferStaging', () => {
  it('measures the Mel-to-Ramseyer move and compares it with the app constants', () => {
    const trace = buildTrace(
      framesToGpxPoints(
        [
          { x: 8, z: 297.8, seconds: 0 },
          { x: 8, z: 297.8, seconds: 10 },
          { x: RAM.x, z: RAM.z, seconds: 20 },
          { x: RAM.x, z: RAM.z, seconds: 30 },
          { x: RAM.x, z: RAM.z, seconds: 40 },
        ],
        ROUTE_ORIGIN,
        START_MS,
      ),
      ROUTES.bypass,
      ROUTE_ORIGIN,
    );

    const result = inferStaging(
      trace,
      [ramseyerVisit(START_MS + 20_000, START_MS + 56_000)],
      MWF_SERVICE.trips.find((trip) => trip.id === 'mwf-5')!,
      { configuredLeadSeconds: 41, configuredMoveSeconds: 10 },
    );

    expect(result.available).toBe(true);
    expect(result.leadCensored).toBe(false);
    expect(result.movementStartMs).toBe(START_MS + 10_000);
    expect(result.arrivalMs).toBe(START_MS + 20_000);
    expect(result.movementDurationSeconds).toBe(10);
    expect(result.leadBeforeScheduledDepartureSeconds).toBe(41);
    expect(result.waitBeforeScheduledDepartureSeconds).toBe(31);
    expect(result.observedDepartureDeltaSeconds).toBe(5);
    expect(result.movementDistanceMeters).toBeCloseTo(44.13, 1);
    expect(result.suggestedLeadSeconds).toBe(41);
    expect(result.suggestedMoveSeconds).toBe(10);
    expect(result.leadAction).toBe('keep');
    expect(result.moveAction).toBe('keep');
  });

  it('censors a negative lead when the bus moves after the published departure', () => {
    const lateStart = Date.parse('2026-12-04T14:56:22Z');
    const trace = buildTrace(
      framesToGpxPoints(
        [
          { x: 8, z: 297.8, seconds: 0 },
          { x: 8, z: 297.8, seconds: 10 },
          { x: 8, z: 297.8, seconds: 20 },
          { x: RAM.x, z: RAM.z, seconds: 28 },
          { x: RAM.x, z: RAM.z, seconds: 37 },
        ],
        ROUTE_ORIGIN,
        lateStart,
      ),
      ROUTES.bypass,
      ROUTE_ORIGIN,
    );

    const result = inferStaging(
      trace,
      [ramseyerVisit(lateStart + 28_000, lateStart + 37_000)],
      MWF_SERVICE.trips.find((trip) => trip.id === 'mwf-4')!,
      { configuredLeadSeconds: 41, configuredMoveSeconds: 10 },
    );

    expect(result.available).toBe(true);
    expect(result.leadCensored).toBe(true);
    expect(result.leadBeforeScheduledDepartureSeconds).toBe(-42);
    expect(result.leadAction).toBe('none');
    expect(result.suggestedLeadSeconds).toBe(41);
    expect(result.movementDurationSeconds).toBe(8);
    expect(result.moveAction).toBe('keep');
    expect(result.rationale).toMatch(/censored/);
  });

  it('returns an explicit reason when the recording does not start at The Mel', () => {
    const trace = buildTrace(
      framesToGpxPoints(
        [
          { x: RAM.x, z: RAM.z, seconds: 0 },
          { x: RAM.x, z: RAM.z, seconds: 10 },
          { x: RAM.x, z: RAM.z, seconds: 20 },
        ],
        ROUTE_ORIGIN,
        START_MS,
      ),
      ROUTES.bypass,
      ROUTE_ORIGIN,
    );

    const result = inferStaging(
      trace,
      [ramseyerVisit(START_MS + 10_000, START_MS + 30_000)],
      MWF_SERVICE.trips.find((trip) => trip.id === 'mwf-5')!,
      { configuredLeadSeconds: 41, configuredMoveSeconds: 10 },
    );

    expect(result.available).toBe(false);
    expect(result.reason).toMatch(/never starts near The Mel/);
  });

  it('returns an explicit reason without a Ramseyer visit', () => {
    const trace = buildTrace(
      framesToGpxPoints([{ x: 8, z: 297.8, seconds: 0 }], ROUTE_ORIGIN, START_MS),
      ROUTES.bypass,
      ROUTE_ORIGIN,
    );

    const result = inferStaging(
      trace,
      [],
      MWF_SERVICE.trips.find((trip) => trip.id === 'mwf-5')!,
      { configuredLeadSeconds: 41, configuredMoveSeconds: 10 },
    );

    expect(result.available).toBe(false);
    expect(result.reason).toMatch(/No Ramseyer/);
  });
});
