import type { StopId } from '../../src/data/types';
import type { RouteId } from './app-data';

export type RouteMode = 'auto' | 'via' | 'bypass';

export interface TuningOptions {
  route: RouteMode;
  stopRadiusMeters: number;
  stagingLeadSeconds: number;
  stagingMoveSeconds: number;
  deviationThresholdMeters: number;
}

export interface RunRecord {
  start: string;
  end: string;
  startCampus: string;
  endCampus: string;
  durationSeconds: number;
  pointCount: number;
}

export interface ServiceReport {
  dateKey: string;
  weekday: string;
  kind: 'mwf' | 'tr' | 'finals' | null;
  label: string;
  status: 'service' | 'finals' | 'weekend' | 'closure';
  reason: string | null;
}

export interface RouteReport {
  selected: RouteId;
  mode: RouteMode;
  selectionReason: string;
  medians: Record<RouteId, number>;
  lengthMeters: number;
  stops: StopId[];
}

export interface StopVisitReport {
  stopId: StopId;
  label: string;
  arrival: string;
  departure: string;
  arrivalCampus: string;
  departureCampus: string;
  dwellSeconds: number;
  distanceErrorMeters: number;
  pointCount: number;
}

export interface StopDeltaReport {
  stopId: StopId;
  label: string;
  scheduledMinutes: number | null;
  scheduledLabel: string | null;
  scheduledKind: 'departure' | 'drop-off' | null;
  observedDeparture: string | null;
  observedDepartureCampus: string | null;
  deltaSeconds: number | null;
}

export interface ScheduledStopReport {
  stopId: StopId;
  label: string;
  minutes: number;
  timeLabel: string;
  kind: 'departure' | 'drop-off';
}

export interface TripReport {
  id: string;
  label: string;
  serviceKind: 'mwf' | 'tr' | 'finals';
  routeId: RouteId;
  score: number;
  maeSeconds: number;
  maxAbsDeltaSeconds: number;
  biasSeconds: number;
  matchedStopCount: number;
  scheduledStops: ScheduledStopReport[];
  deltas: StopDeltaReport[];
}

export interface SectionFitReport {
  fromAlongMeters: number;
  toAlongMeters: number;
  count: number;
  medianCrossTrackMeters: number;
  p95CrossTrackMeters: number;
  maxCrossTrackMeters: number;
}

export interface GeometryReport {
  routeId: RouteId;
  routeLengthMeters: number;
  medianCrossTrackMeters: number;
  p95CrossTrackMeters: number;
  maxCrossTrackMeters: number;
  meanCrossTrackMeters: number;
  pointCount: number;
  deviationThresholdMeters: number;
  akensonLoop: SectionFitReport | null;
}

export interface DeviationReport {
  start: string;
  end: string;
  startCampus: string;
  endCampus: string;
  durationSeconds: number;
  maxErrorMeters: number;
  meanErrorMeters: number;
  pointCount: number;
  points: {
    index: number;
    time: string;
    campus: string;
    lat: number;
    lon: number;
    x: number;
    z: number;
    crossTrackMeters: number;
  }[];
}

export interface StagingReport {
  available: boolean;
  reason: string | null;
  leadCensored: boolean;
  stagingPoint: { x: number; z: number } | null;
  movementStart: string | null;
  movementStartCampus: string | null;
  arrival: string | null;
  arrivalCampus: string | null;
  observedDeparture: string | null;
  observedDepartureCampus: string | null;
  scheduledDepartureMinutes: number | null;
  scheduledDepartureLabel: string | null;
  movementDurationSeconds: number | null;
  movementDistanceMeters: number | null;
  leadBeforeScheduledDepartureSeconds: number | null;
  waitBeforeScheduledDepartureSeconds: number | null;
  observedDepartureDeltaSeconds: number | null;
  configuredLeadSeconds: number;
  configuredMoveSeconds: number;
  suggestedLeadSeconds: number;
  suggestedMoveSeconds: number;
  leadAction: 'keep' | 'increase' | 'decrease' | 'none';
  moveAction: 'keep' | 'increase' | 'decrease' | 'none';
  rationale: string;
}

export interface SanityReportJson {
  quality: 'good' | 'caution' | 'poor';
  gaps: {
    start: string;
    end: string;
    startCampus: string;
    endCampus: string;
    gapSeconds: number;
    distanceMeters: number;
    averageSpeedMps: number;
  }[];
  jumps: {
    start: string;
    end: string;
    startCampus: string;
    endCampus: string;
    distanceMeters: number;
    speedMps: number;
  }[];
  maxSpeedMps: number;
  warnings: string[];
}

export interface RunReport {
  sourceFile: string;
  recorded: RunRecord;
  service: ServiceReport;
  route: RouteReport;
  trip: TripReport | null;
  tripMatchNote: string | null;
  stops: StopVisitReport[];
  geometry: GeometryReport;
  deviations: DeviationReport[];
  staging: StagingReport;
  sanity: SanityReportJson;
  suggestions: string[];
}

export interface AggregateStopReport {
  stopId: StopId;
  label: string;
  visitCount: number;
  meanDistanceErrorMeters: number;
  medianDistanceErrorMeters: number;
  maxDistanceErrorMeters: number;
  meanDwellSeconds: number;
  medianDwellSeconds: number;
  scheduleSampleCount: number;
  medianScheduleDeltaSeconds: number | null;
  meanScheduleDeltaSeconds: number | null;
  minScheduleDeltaSeconds: number | null;
  maxScheduleDeltaSeconds: number | null;
}

export interface AggregateReport {
  runCount: number;
  trips: {
    sourceFile: string;
    tripId: string | null;
    tripLabel: string | null;
    maeSeconds: number | null;
  }[];
  tripAverages: {
    matchedRunCount: number;
    meanMaeSeconds: number | null;
    meanBiasSeconds: number | null;
    meanMaxAbsDeltaSeconds: number | null;
  };
  schedule: {
    sampleCount: number;
    meanDeltaSeconds: number | null;
    medianDeltaSeconds: number | null;
    minDeltaSeconds: number | null;
    maxDeltaSeconds: number | null;
  };
  stops: AggregateStopReport[];
  geometry: {
    meanMedianCrossTrackMeters: number;
    meanP95CrossTrackMeters: number;
    meanMaxCrossTrackMeters: number;
    meanMeanCrossTrackMeters: number;
    medianOfMediansMeters: number;
    worstP95Meters: number;
    worstMaxMeters: number;
  };
  staging: {
    sampleCount: number;
    leadSampleCount: number;
    leadCensoredRuns: number;
    meanMovementSeconds: number | null;
    meanLeadSeconds: number | null;
    medianMovementSeconds: number | null;
    medianLeadSeconds: number | null;
    configuredLeadSeconds: number;
    configuredMoveSeconds: number;
    suggestedLeadSeconds: number;
    suggestedMoveSeconds: number;
    leadAction: 'keep' | 'increase' | 'decrease' | 'none';
    moveAction: 'keep' | 'increase' | 'decrease' | 'none';
  };
  warnings: string[];
  suggestions: string[];
}

export interface TuningReport {
  schemaVersion: 1;
  tool: 'unw-shuttle-tune';
  generatedAt: string;
  options: TuningOptions;
  runs: RunReport[];
  aggregate: AggregateReport;
  errors: { sourceFile: string; message: string }[];
  skipped: { sourceFile: string; message: string }[];
}

export interface RunMap {
  routeId: RouteId;
  routePoints: [number, number][];
  tracePoints: { x: number; z: number; timeMs: number; crossTrackMeters: number }[];
  stops: { stopId: StopId; label: string; x: number; z: number; observed: boolean }[];
  start: { x: number; z: number };
  end: { x: number; z: number };
  deviationThresholdMeters: number;
}
