import { describe, expect, it } from 'vitest';
import { ROUTES, ROUTE_ORIGIN, STOP_INFO } from './app-data';
import { buildTrace } from './trace';
import { detectStopVisits } from './stops';
import { framesToGpxPoints, TEST_START_MS } from './test-fixtures';

const RAM = STOP_INFO.ramseyer;

describe('detectStopVisits', () => {
  it('records a slow dwell at Ramseyer with arrival, departure, and dwell', () => {
    const trace = buildTrace(
      framesToGpxPoints([
        { x: 8, z: 297.8, seconds: 0 },
        { x: RAM.x, z: RAM.z, seconds: 10 },
        { x: RAM.x, z: RAM.z, seconds: 20 },
        { x: RAM.x, z: RAM.z, seconds: 30 },
        { x: RAM.x, z: RAM.z + 5.6, seconds: 40 },
        { x: RAM.x, z: RAM.z + 25.6, seconds: 50 },
        { x: RAM.x, z: RAM.z + 65.6, seconds: 60 },
      ]),
      ROUTES.bypass,
      ROUTE_ORIGIN,
    );

    const visits = detectStopVisits(trace, { stopRadiusMeters: 45 });
    const ramseyer = visits.find((visit) => visit.stopId === 'ramseyer');

    expect(ramseyer).toBeDefined();
    expect(ramseyer!.arrivalMs).toBe(TEST_START_MS + 10_000);
    expect(ramseyer!.departureMs).toBe(TEST_START_MS + 40_000);
    expect(ramseyer!.dwellSeconds).toBe(30);
    expect(ramseyer!.distanceErrorMeters).toBeCloseTo(0, 6);
    expect(ramseyer!.pointCount).toBe(5);
  });

  it('does not treat a fast pass as a stop', () => {
    const trace = buildTrace(
      framesToGpxPoints([
        { x: -100, z: RAM.z, seconds: 0 },
        { x: -50, z: RAM.z, seconds: 5 },
        { x: 0, z: RAM.z, seconds: 10 },
        { x: 50, z: RAM.z, seconds: 15 },
        { x: 100, z: RAM.z, seconds: 20 },
      ]),
      ROUTES.bypass,
      ROUTE_ORIGIN,
    );

    expect(detectStopVisits(trace, { stopRadiusMeters: 45 })).toEqual([]);
  });

  it('rejects a single stationary point that never forms a dwell', () => {
    const trace = buildTrace(
      framesToGpxPoints([
        { x: -80, z: RAM.z, seconds: 0 },
        { x: -60, z: RAM.z, seconds: 5 },
        { x: RAM.x, z: RAM.z, seconds: 10 },
        { x: 0, z: RAM.z, seconds: 15 },
        { x: 40, z: RAM.z, seconds: 20 },
      ]),
      ROUTES.bypass,
      ROUTE_ORIGIN,
    );

    expect(detectStopVisits(trace, { stopRadiusMeters: 45 })).toEqual([]);
  });
});
