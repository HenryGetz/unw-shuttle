import { describe, expect, it } from 'vitest';
import type { RunReport, StagingReport } from './report';
import { aggregateRuns } from './aggregate';

interface RunFixture {
  file: string;
  median: number;
  p95: number;
  max: number;
  mean: number;
  mae: number;
  bias: number;
  maxDelta: number;
  visits: { stopId: 'ramseyer' | 'akenson'; distance: number; dwell: number }[];
  deltas: { stopId: 'ramseyer' | 'akenson'; seconds: number }[];
  staging: Pick<
    StagingReport,
    | 'available'
    | 'leadCensored'
    | 'movementDurationSeconds'
    | 'leadBeforeScheduledDepartureSeconds'
  >;
}

function makeRun(fixture: RunFixture): RunReport {
  return {
    sourceFile: fixture.file,
    trip: {
      id: fixture.file,
      label: 'MWF 09:52',
      serviceKind: 'mwf',
      routeId: 'bypass',
      score: 0,
      maeSeconds: fixture.mae,
      maxAbsDeltaSeconds: fixture.maxDelta,
      biasSeconds: fixture.bias,
      matchedStopCount: fixture.deltas.length,
      scheduledStops: [],
      deltas: fixture.deltas.map((delta) => ({
        stopId: delta.stopId,
        label: delta.stopId,
        scheduledMinutes: null,
        scheduledLabel: null,
        scheduledKind: null,
        observedDeparture: null,
        observedDepartureCampus: null,
        deltaSeconds: delta.seconds,
      })),
    },
    stops: fixture.visits.map((visit) => ({
      stopId: visit.stopId,
      label: visit.stopId,
      arrival: '',
      departure: '',
      arrivalCampus: '',
      departureCampus: '',
      dwellSeconds: visit.dwell,
      distanceErrorMeters: visit.distance,
      pointCount: 1,
    })),
    geometry: {
      routeId: 'bypass',
      routeLengthMeters: 0,
      medianCrossTrackMeters: fixture.median,
      p95CrossTrackMeters: fixture.p95,
      maxCrossTrackMeters: fixture.max,
      meanCrossTrackMeters: fixture.mean,
      pointCount: 1,
      deviationThresholdMeters: 25,
      akensonLoop: null,
    },
    staging: {
      ...fixture.staging,
      reason: null,
      stagingPoint: null,
      movementStart: null,
      movementStartCampus: null,
      arrival: null,
      arrivalCampus: null,
      observedDeparture: null,
      observedDepartureCampus: null,
      scheduledDepartureMinutes: null,
      scheduledDepartureLabel: null,
      movementDistanceMeters: null,
      waitBeforeScheduledDepartureSeconds: null,
      observedDepartureDeltaSeconds: null,
      configuredLeadSeconds: 41,
      configuredMoveSeconds: 10,
      suggestedLeadSeconds: 41,
      suggestedMoveSeconds: 10,
      leadAction: 'keep',
      moveAction: 'keep',
      rationale: '',
    },
    sanity: { quality: 'good', gaps: [], jumps: [], maxSpeedMps: 0, warnings: [] },
    suggestions: [],
  } as unknown as RunReport;
}

const runs = [
  makeRun({
    file: 'a.gpx',
    median: 1,
    p95: 10,
    max: 20,
    mean: 2,
    mae: 5,
    bias: 5,
    maxDelta: 5,
    visits: [{ stopId: 'ramseyer', distance: 0.5, dwell: 20 }],
    deltas: [
      { stopId: 'ramseyer', seconds: 5 },
      { stopId: 'akenson', seconds: 10 },
    ],
    staging: {
      available: true,
      leadCensored: false,
      movementDurationSeconds: 8,
      leadBeforeScheduledDepartureSeconds: 40,
    },
  }),
  makeRun({
    file: 'b.gpx',
    median: 2,
    p95: 20,
    max: 40,
    mean: 4,
    mae: 50,
    bias: 50,
    maxDelta: 60,
    visits: [{ stopId: 'ramseyer', distance: 1, dwell: 30 }],
    deltas: [
      { stopId: 'ramseyer', seconds: 60 },
      { stopId: 'akenson', seconds: 60 },
    ],
    staging: {
      available: true,
      leadCensored: false,
      movementDurationSeconds: 10,
      leadBeforeScheduledDepartureSeconds: 50,
    },
  }),
  makeRun({
    file: 'c.gpx',
    median: 3,
    p95: 30,
    max: 60,
    mean: 6,
    mae: 10,
    bias: 10,
    maxDelta: 10,
    visits: [{ stopId: 'ramseyer', distance: 1.5, dwell: 40 }],
    deltas: [{ stopId: 'ramseyer', seconds: 10 }],
    staging: {
      available: true,
      leadCensored: false,
      movementDurationSeconds: 12,
      leadBeforeScheduledDepartureSeconds: 100,
    },
  }),
  makeRun({
    file: 'd.gpx',
    median: 4,
    p95: 40,
    max: 80,
    mean: 8,
    mae: 20,
    bias: 20,
    maxDelta: 20,
    visits: [{ stopId: 'ramseyer', distance: 2, dwell: 50 }],
    deltas: [{ stopId: 'ramseyer', seconds: 20 }],
    staging: {
      available: true,
      leadCensored: true,
      movementDurationSeconds: 14,
      leadBeforeScheduledDepartureSeconds: -42,
    },
  }),
];

describe('aggregateRuns', () => {
  it('averages every recording and excludes censored staging leads', () => {
    const aggregate = aggregateRuns(runs, 41, 10);

    expect(aggregate.schedule).toEqual({
      sampleCount: 6,
      meanDeltaSeconds: 27.5,
      medianDeltaSeconds: 15,
      minDeltaSeconds: 5,
      maxDeltaSeconds: 60,
    });
    expect(aggregate.tripAverages).toEqual({
      matchedRunCount: 4,
      meanMaeSeconds: 21.3,
      meanBiasSeconds: 21.3,
      meanMaxAbsDeltaSeconds: 23.8,
    });
    expect(aggregate.geometry).toEqual({
      meanMedianCrossTrackMeters: 2.5,
      meanP95CrossTrackMeters: 25,
      meanMaxCrossTrackMeters: 50,
      meanMeanCrossTrackMeters: 5,
      medianOfMediansMeters: 2.5,
      worstP95Meters: 40,
      worstMaxMeters: 80,
    });
    expect(aggregate.staging).toMatchObject({
      sampleCount: 4,
      leadSampleCount: 3,
      leadCensoredRuns: 1,
      meanMovementSeconds: 11,
      medianMovementSeconds: 11,
      meanLeadSeconds: 63.3,
      medianLeadSeconds: 50,
      suggestedLeadSeconds: 65,
      suggestedMoveSeconds: 10,
      leadAction: 'increase',
      moveAction: 'keep',
    });
  });

  it('averages stop errors and per-stop schedule deltas', () => {
    const aggregate = aggregateRuns(runs, 41, 10);
    const ramseyer = aggregate.stops.find((stop) => stop.stopId === 'ramseyer');

    expect(ramseyer).toMatchObject({
      visitCount: 4,
      meanDistanceErrorMeters: 1.25,
      medianDistanceErrorMeters: 1.25,
      meanDwellSeconds: 35,
      medianDwellSeconds: 35,
      scheduleSampleCount: 4,
      meanScheduleDeltaSeconds: 23.8,
      medianScheduleDeltaSeconds: 15,
      minScheduleDeltaSeconds: 5,
      maxScheduleDeltaSeconds: 60,
    });
  });
});
