import { describe, expect, it } from 'vitest';
import { MWF_SERVICE } from '../../src/data/schedule';
import type { StopId } from '../../src/data/types';
import type { StopVisit } from './stops';
import { matchTrip } from './trips';

function visit(stopId: StopId, arrivalIso: string, departureIso: string): StopVisit {
  const arrivalMs = Date.parse(arrivalIso);
  const departureMs = Date.parse(departureIso);
  return {
    stopId,
    arrivalMs,
    departureMs,
    dwellSeconds: (departureMs - arrivalMs) / 1000,
    distanceErrorMeters: 1,
    minDistancePointIndex: 0,
    firstPointIndex: 0,
    lastPointIndex: 0,
    pointCount: 2,
    stopAtMeters: 0,
  };
}

describe('matchTrip', () => {
  it('selects the 09:52 MWF bypass trip from observed stop departures', () => {
    const visits = [
      visit('ramseyer', '2026-12-02T15:51:29Z', '2026-12-02T15:52:05Z'),
      visit('akenson', '2026-12-02T15:53:06Z', '2026-12-02T15:54:10Z'),
      visit('lower-riley', '2026-12-02T15:58:00Z', '2026-12-02T15:58:10Z'),
    ];

    const { match, reason } = matchTrip(MWF_SERVICE, visits, 'bypass');

    expect(reason).toBeNull();
    expect(match).not.toBeNull();
    expect(match!.trip.id).toBe('mwf-5');
    expect(match!.label).toBe('MWF 09:52');
    expect(match!.routeId).toBe('bypass');
    expect(match!.matchedStopCount).toBe(3);
    expect(match!.maeSeconds).toBeCloseTo(25 / 3, 6);
    expect(match!.maxAbsDeltaSeconds).toBe(10);
    expect(match!.biasSeconds).toBeCloseTo(25 / 3, 6);
  });

  it('does not guess when no stops were observed', () => {
    const { match, reason } = matchTrip(MWF_SERVICE, [], 'bypass');

    expect(match).toBeNull();
    expect(reason).toMatch(/No stop visits/);
  });
});
