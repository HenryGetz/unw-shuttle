import { describe, expect, it } from 'vitest';
import {
  distance,
  latLonToLocal,
  localToLatLon,
  prepareRoute,
  projectToRoute,
  summarizeErrors,
} from './geo';

const ORIGIN = { lat: 45, lon: -93 };

describe('local coordinate conversion', () => {
  it('uses the baked equirectangular scale for both axes', () => {
    const north = latLonToLocal(45.01, -93, ORIGIN);
    const east = latLonToLocal(45, -92.99, ORIGIN);

    expect(north.z).toBeCloseTo(-1113.2, 1);
    expect(north.x).toBeCloseTo(0, 8);
    expect(east.x).toBeCloseTo((0.01 * 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180)), 6);
    expect(east.z).toBeCloseTo(0, 8);

    const roundTrip = localToLatLon({ x: 1234, z: -567 }, ORIGIN);
    expect(latLonToLocal(roundTrip.lat, roundTrip.lon, ORIGIN).x).toBeCloseTo(1234, 6);
    expect(latLonToLocal(roundTrip.lat, roundTrip.lon, ORIGIN).z).toBeCloseTo(-567, 6);
  });
});

describe('projectToRoute', () => {
  const route = prepareRoute([
    [0, 0],
    [100, 0],
  ]);

  it('projects onto the segment and reports along and cross-track distance', () => {
    const projection = projectToRoute(route, { x: 25, z: 10 });

    expect(projection.along).toBeCloseTo(25, 6);
    expect(projection.crossTrack).toBeCloseTo(10, 6);
    expect(projection.closest).toEqual({ x: 25, z: 0 });
    expect(projection.segmentIndex).toBe(0);
    expect(distance(projection.closest, { x: 25, z: 10 })).toBeCloseTo(10, 6);
  });

  it('clamps projections beyond either end of the route', () => {
    const beyond = projectToRoute(route, { x: 150, z: 10 });
    const before = projectToRoute(route, { x: -50, z: 10 });

    expect(beyond.along).toBeCloseTo(100, 6);
    expect(beyond.crossTrack).toBeCloseTo(Math.hypot(50, 10), 6);
    expect(before.along).toBe(0);
    expect(before.crossTrack).toBeCloseTo(Math.hypot(50, 10), 6);
  });

  it('handles a route with a single point and an empty route', () => {
    const single = prepareRoute([[10, 20]]);
    const empty = prepareRoute([]);

    expect(projectToRoute(single, { x: 13, z: 24 })).toMatchObject({
      along: 0,
      crossTrack: 5,
      closest: { x: 10, z: 20 },
    });
    expect(projectToRoute(empty, { x: 1, z: 2 }).crossTrack).toBe(Infinity);
  });
});

describe('summarizeErrors', () => {
  it('reports stable percentiles for cross-track errors', () => {
    const summary = summarizeErrors([0, 10, 20, 30, 40]);

    expect(summary.count).toBe(5);
    expect(summary.mean).toBe(20);
    expect(summary.median).toBe(20);
    expect(summary.p95).toBeCloseTo(38, 6);
    expect(summary.max).toBe(40);
    expect(summarizeErrors([])).toEqual({ count: 0, mean: 0, median: 0, p95: 0, max: 0 });
  });
});
