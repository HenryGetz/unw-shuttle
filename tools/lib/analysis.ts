import { ROUTES, ROUTE_ORIGIN, STOP_INFO, stopLabel, stopsForRoute } from './app-data';
import type { RouteId } from './app-data';
import { fitForSection, findDeviations } from './deviations';
import { campusDateKey, campusTime, formatDuration, formatMeters } from './format';
import type { GpxTrack } from './gpx';
import { median, round, summarizeErrors } from './geo';
import type {
  DeviationReport,
  GeometryReport,
  RouteMode,
  RunMap,
  RunReport,
  SanityReportJson,
  ServiceReport,
  StagingReport,
  StopDeltaReport,
  StopVisitReport,
  TripReport,
  TuningOptions,
} from './report';
import { checkSanity } from './sanity';
import { scheduledStopsForTrip, serviceForDateKey, type ServiceSelection } from './service';
import { inferStaging, type StagingResult } from './staging';
import { detectStopVisits, type StopVisit } from './stops';
import { buildTrace, type Trace } from './trace';
import { matchTrip, type TripMatch } from './trips';
import { campusClock } from '../../src/lib/time';
import type { RouteVariant } from '../../src/data/types';

export interface RunAnalysis {
  report: RunReport;
  map: RunMap;
}

function routeMedians(traces: Record<RouteId, Trace>): Record<RouteId, number> {
  return {
    via: median(traces.via.points.map((point) => point.crossTrack)),
    bypass: median(traces.bypass.points.map((point) => point.crossTrack)),
  };
}

function describeSelection(mode: RouteMode, selected: RouteId, medians: Record<RouteId, number>) {
  if (mode !== 'auto') return `forced ${mode}`;
  const other: RouteId = selected === 'via' ? 'bypass' : 'via';
  return `auto — ${selected} has lower median cross-track (${formatMeters(medians[selected])} vs ${formatMeters(medians[other])})`;
}

function buildServiceReport(
  dateKey: string,
  weekday: string,
  selection: ServiceSelection,
): ServiceReport {
  return {
    dateKey,
    weekday,
    kind: selection.service?.kind ?? null,
    label: selection.service?.label ?? `No service (${selection.status})`,
    status: selection.status,
    reason: selection.reason,
  };
}

function buildTripReport(
  match: TripMatch,
  serviceKind: 'mwf' | 'tr' | 'finals',
  route: RouteVariant,
): TripReport {
  const routeStops = stopsForRoute(route);
  const scheduledStops = scheduledStopsForTrip(match.trip, route);
  const deltas: StopDeltaReport[] = match.deltas.map((delta) => ({
    stopId: delta.stopId,
    label: delta.label,
    scheduledMinutes: delta.scheduledMinutes,
    scheduledLabel:
      delta.scheduledMinutes === null
        ? null
        : `${String(Math.floor(delta.scheduledMinutes / 60)).padStart(2, '0')}:${String(
            delta.scheduledMinutes % 60,
          ).padStart(2, '0')}`,
    scheduledKind: delta.scheduledKind,
    observedDeparture: new Date(delta.observedDepartureMs).toISOString(),
    observedDepartureCampus: campusTime(delta.observedDepartureMs),
    deltaSeconds: delta.deltaSeconds === null ? null : round(delta.deltaSeconds, 1),
  }));

  // Keep route order available even when a stop has no published time.
  for (const stopId of routeStops) {
    if (!deltas.some((delta) => delta.stopId === stopId)) {
      const scheduled = scheduledStops.find((stop) => stop.stopId === stopId);
      deltas.push({
        stopId,
        label: stopLabel(stopId),
        scheduledMinutes: scheduled?.minutes ?? null,
        scheduledLabel: scheduled?.timeLabel ?? null,
        scheduledKind: scheduled?.kind ?? null,
        observedDeparture: null,
        observedDepartureCampus: null,
        deltaSeconds: null,
      });
    }
  }

  deltas.sort(
    (a, b) =>
      (a.scheduledMinutes ?? Number.POSITIVE_INFINITY) -
        (b.scheduledMinutes ?? Number.POSITIVE_INFINITY) ||
      (a.observedDeparture ?? '').localeCompare(b.observedDeparture ?? ''),
  );

  return {
    id: match.trip.id,
    label: match.label,
    serviceKind,
    routeId: match.routeId,
    score: round(match.score, 1),
    maeSeconds: round(match.maeSeconds, 1),
    maxAbsDeltaSeconds: round(match.maxAbsDeltaSeconds, 1),
    biasSeconds: round(match.biasSeconds, 1),
    matchedStopCount: match.matchedStopCount,
    scheduledStops: scheduledStops.map((stop) => ({
      stopId: stop.stopId,
      label: stop.label,
      minutes: stop.minutes,
      timeLabel: stop.timeLabel,
      kind: stop.kind,
    })),
    deltas,
  };
}

function buildGeometryReport(
  trace: Trace,
  selected: RouteId,
  thresholdMeters: number,
): GeometryReport {
  const summary = summarizeErrors(trace.points.map((point) => point.crossTrack));
  const akensonAt = trace.route.stopAt.akenson;
  const akensonLoop =
    akensonAt === undefined
      ? null
      : (() => {
          const section = fitForSection(trace, akensonAt - 100, akensonAt + 100);
          return {
            fromAlongMeters: round(akensonAt - 100, 1),
            toAlongMeters: round(akensonAt + 100, 1),
            count: section.count,
            medianCrossTrackMeters: round(section.median, 2),
            p95CrossTrackMeters: round(section.p95, 2),
            maxCrossTrackMeters: round(section.max, 2),
          };
        })();

  return {
    routeId: selected,
    routeLengthMeters: round(trace.prepared.length, 1),
    medianCrossTrackMeters: round(summary.median, 2),
    p95CrossTrackMeters: round(summary.p95, 2),
    maxCrossTrackMeters: round(summary.max, 2),
    meanCrossTrackMeters: round(summary.mean, 2),
    pointCount: summary.count,
    deviationThresholdMeters: thresholdMeters,
    akensonLoop,
  };
}

function buildStopReports(visits: readonly StopVisit[]): StopVisitReport[] {
  return visits.map((visit) => ({
    stopId: visit.stopId,
    label: stopLabel(visit.stopId),
    arrival: new Date(visit.arrivalMs).toISOString(),
    departure: new Date(visit.departureMs).toISOString(),
    arrivalCampus: campusTime(visit.arrivalMs),
    departureCampus: campusTime(visit.departureMs),
    dwellSeconds: round(visit.dwellSeconds, 1),
    distanceErrorMeters: round(visit.distanceErrorMeters, 2),
    pointCount: visit.pointCount,
  }));
}

function buildDeviationReports(trace: Trace, threshold: number): DeviationReport[] {
  return findDeviations(trace, { thresholdMeters: threshold }).map((deviation) => ({
    start: new Date(deviation.startMs).toISOString(),
    end: new Date(deviation.endMs).toISOString(),
    startCampus: campusTime(deviation.startMs),
    endCampus: campusTime(deviation.endMs),
    durationSeconds: round(deviation.durationSeconds, 1),
    maxErrorMeters: round(deviation.maxErrorMeters, 2),
    meanErrorMeters: round(deviation.meanErrorMeters, 2),
    pointCount: deviation.pointCount,
    points: deviation.points.map((point) => ({
      index: point.index,
      time: new Date(point.timeMs).toISOString(),
      campus: campusTime(point.timeMs),
      lat: round(point.lat, 7),
      lon: round(point.lon, 7),
      x: round(point.x, 2),
      z: round(point.z, 2),
      crossTrackMeters: round(point.crossTrackMeters, 2),
    })),
  }));
}

function buildStagingReport(staging: StagingResult): StagingReport {
  const iso = (timeMs: number | null) => (timeMs === null ? null : new Date(timeMs).toISOString());
  const campus = (timeMs: number | null) => (timeMs === null ? null : campusTime(timeMs));
  return {
    available: staging.available,
    reason: staging.reason,
    leadCensored: staging.leadCensored,
    stagingPoint: staging.stagingPoint,
    movementStart: iso(staging.movementStartMs),
    movementStartCampus: campus(staging.movementStartMs),
    arrival: iso(staging.arrivalMs),
    arrivalCampus: campus(staging.arrivalMs),
    observedDeparture: iso(staging.observedDepartureMs),
    observedDepartureCampus: campus(staging.observedDepartureMs),
    scheduledDepartureMinutes: staging.scheduledDepartureMinutes,
    scheduledDepartureLabel:
      staging.scheduledDepartureMinutes === null
        ? null
        : `${String(Math.floor(staging.scheduledDepartureMinutes / 60)).padStart(2, '0')}:${String(
            staging.scheduledDepartureMinutes % 60,
          ).padStart(2, '0')}`,
    movementDurationSeconds:
      staging.movementDurationSeconds === null ? null : round(staging.movementDurationSeconds, 1),
    movementDistanceMeters:
      staging.movementDistanceMeters === null ? null : round(staging.movementDistanceMeters, 1),
    leadBeforeScheduledDepartureSeconds:
      staging.leadBeforeScheduledDepartureSeconds === null
        ? null
        : round(staging.leadBeforeScheduledDepartureSeconds, 1),
    waitBeforeScheduledDepartureSeconds:
      staging.waitBeforeScheduledDepartureSeconds === null
        ? null
        : round(staging.waitBeforeScheduledDepartureSeconds, 1),
    observedDepartureDeltaSeconds:
      staging.observedDepartureDeltaSeconds === null
        ? null
        : round(staging.observedDepartureDeltaSeconds, 1),
    configuredLeadSeconds: staging.configuredLeadSeconds,
    configuredMoveSeconds: staging.configuredMoveSeconds,
    suggestedLeadSeconds: staging.suggestedLeadSeconds,
    suggestedMoveSeconds: staging.suggestedMoveSeconds,
    leadAction: staging.leadAction,
    moveAction: staging.moveAction,
    rationale: staging.rationale,
  };
}

function buildSanityReport(trace: Trace): SanityReportJson {
  const sanity = checkSanity(trace);
  return {
    quality: sanity.quality,
    gaps: sanity.gaps.map((gap) => ({
      start: new Date(gap.startMs).toISOString(),
      end: new Date(gap.endMs).toISOString(),
      startCampus: campusTime(gap.startMs),
      endCampus: campusTime(gap.endMs),
      gapSeconds: round(gap.gapSeconds, 1),
      distanceMeters: round(gap.distanceMeters, 1),
      averageSpeedMps: round(gap.averageSpeedMps, 2),
    })),
    jumps: sanity.jumps.map((jump) => ({
      start: new Date(jump.startMs).toISOString(),
      end: new Date(jump.endMs).toISOString(),
      startCampus: campusTime(jump.startMs),
      endCampus: campusTime(jump.endMs),
      distanceMeters: round(jump.distanceMeters, 1),
      speedMps: round(jump.speedMps, 2),
    })),
    maxSpeedMps: round(sanity.maxSpeedMps, 2),
    warnings: sanity.warnings,
  };
}

function buildSuggestions(
  report: Omit<RunReport, 'suggestions'>,
  visits: readonly StopVisit[],
): string[] {
  const suggestions: string[] = [];
  const observed = new Set(visits.map((visit) => visit.stopId));
  const routeStops = stopsForRoute(ROUTES[report.route.selected]);
  const unobserved = routeStops.filter((stopId) => !observed.has(stopId));

  if (report.trip) {
    if (report.trip.maeSeconds > 90 || report.trip.maxAbsDeltaSeconds > 180) {
      suggestions.push(
        `Schedule: fit is loose (MAE ${formatDuration(report.trip.maeSeconds)}, max ${formatDuration(
          report.trip.maxAbsDeltaSeconds,
        )}); inspect the per-stop deltas before changing published times.`,
      );
    } else {
      suggestions.push(
        `Schedule: observed departures are within ${formatDuration(
          report.trip.maxAbsDeltaSeconds,
        )}; no published-time change indicated.`,
      );
    }
  } else {
    suggestions.push(`Schedule: ${report.tripMatchNote ?? 'no trip matched'}.`);
  }

  if (unobserved.length > 0) {
    suggestions.push(
      `Coverage: ${unobserved.map(stopLabel).join(', ')} not observed; record a full loop before tuning those stops.`,
    );
  }

  const akenson = report.geometry.akensonLoop;
  if (akenson) {
    if (akenson.maxCrossTrackMeters > 30) {
      suggestions.push(
        `Route: Akenson loop max error ${formatMeters(
          akenson.maxCrossTrackMeters,
        )}; inspect route points around Akenson before changing the loop.`,
      );
    } else {
      suggestions.push(
        `Route: Akenson loop fits within ${formatMeters(
          akenson.maxCrossTrackMeters,
        )} (median ${formatMeters(akenson.medianCrossTrackMeters)}); no loop correction indicated.`,
      );
    }
  }

  if (report.deviations.length > 0) {
    const worst = report.deviations.reduce((best, deviation) =>
      deviation.maxErrorMeters > best.maxErrorMeters ? deviation : best,
    );
    suggestions.push(
      `Route: ${report.deviations.length} sustained deviation${
        report.deviations.length === 1 ? '' : 's'
      } over ${formatMeters(report.geometry.deviationThresholdMeters)}; largest ${formatMeters(
        worst.maxErrorMeters,
      )} at ${worst.startCampus}–${worst.endCampus}. Confirm it is a real detour before editing route.json.`,
    );
  } else {
    suggestions.push(
      `Route: no sustained deviations over ${formatMeters(
        report.geometry.deviationThresholdMeters,
      )}.`,
    );
  }

  suggestions.push(`Staging: ${report.staging.rationale}`);

  if (report.sanity.quality !== 'good') {
    suggestions.push(
      `Data quality: ${report.sanity.quality} — ${report.sanity.warnings.join(' ')} Treat affected stop times as approximate.`,
    );
  }

  return suggestions;
}

export function analyzeRun(
  track: GpxTrack,
  options: TuningOptions,
  sourceFile: string,
): RunAnalysis {
  const startMs = track.points[0].timeMs;
  const endMs = track.points.at(-1)!.timeMs;
  const dateKey = campusDateKey(startMs);
  const weekday = campusClock(new Date(startMs)).weekday;
  const selection = serviceForDateKey(dateKey);

  const traces: Record<RouteId, Trace> = {
    via: buildTrace(track.points, ROUTES.via, ROUTE_ORIGIN),
    bypass: buildTrace(track.points, ROUTES.bypass, ROUTE_ORIGIN),
  };
  const medians = routeMedians(traces);
  const selected: RouteId =
    options.route === 'auto'
      ? medians.bypass <= medians.via
        ? 'bypass'
        : 'via'
      : options.route;
  const trace = traces[selected];

  const visits = detectStopVisits(trace, { stopRadiusMeters: options.stopRadiusMeters });
  const matchResult = selection.service
    ? matchTrip(selection.service, visits, selected)
    : { match: null, reason: `No service on ${dateKey}.` };
  const match = matchResult.match;
  const tripReport =
    match && selection.service
      ? buildTripReport(match, selection.service.kind, trace.route)
      : null;

  const staging = inferStaging(trace, visits, match?.trip ?? null, {
    configuredLeadSeconds: options.stagingLeadSeconds,
    configuredMoveSeconds: options.stagingMoveSeconds,
  });

  const reportBase: Omit<RunReport, 'suggestions'> = {
    sourceFile,
    recorded: {
      start: new Date(startMs).toISOString(),
      end: new Date(endMs).toISOString(),
      startCampus: campusTime(startMs),
      endCampus: campusTime(endMs),
      durationSeconds: round((endMs - startMs) / 1000, 1),
      pointCount: track.points.length,
    },
    service: buildServiceReport(dateKey, weekday, selection),
    route: {
      selected,
      mode: options.route,
      selectionReason: describeSelection(options.route, selected, medians),
      medians: {
        via: round(medians.via, 2),
        bypass: round(medians.bypass, 2),
      },
      lengthMeters: round(trace.prepared.length, 1),
      stops: stopsForRoute(trace.route),
    },
    trip: tripReport,
    tripMatchNote: matchResult.reason,
    stops: buildStopReports(visits),
    geometry: buildGeometryReport(trace, selected, options.deviationThresholdMeters),
    deviations: buildDeviationReports(trace, options.deviationThresholdMeters),
    staging: buildStagingReport(staging),
    sanity: buildSanityReport(trace),
  };

  const report: RunReport = {
    ...reportBase,
    suggestions: buildSuggestions(reportBase, visits),
  };

  const observedStops = new Set(visits.map((visit) => visit.stopId));
  const map: RunMap = {
    routeId: selected,
    routePoints: trace.prepared.points,
    tracePoints: trace.points.map((point) => ({
      x: round(point.x, 2),
      z: round(point.z, 2),
      timeMs: point.timeMs,
      crossTrackMeters: round(point.crossTrack, 2),
    })),
    stops: stopsForRoute(trace.route).map((stopId) => ({
      stopId,
      label: stopLabel(stopId),
      x: STOP_INFO[stopId].x,
      z: STOP_INFO[stopId].z,
      observed: observedStops.has(stopId),
    })),
    start: { x: trace.points[0].x, z: trace.points[0].z },
    end: { x: trace.points.at(-1)!.x, z: trace.points.at(-1)!.z },
    deviationThresholdMeters: options.deviationThresholdMeters,
  };

  return { report, map };
}
