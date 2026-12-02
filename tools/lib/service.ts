import { CLOSURES, FINALS, inRange } from '../../src/data/calendar';
import { FINALS_SERVICE, MWF_SERVICE, TR_SERVICE } from '../../src/data/schedule';
import type { RouteVariant, ServiceDay, StopId, Trip } from '../../src/data/types';
import { campusClock, weekdayIndex } from '../../src/lib/time';
import type { RouteId } from './app-data';
import { stopLabel, stopsForRoute } from './app-data';

export type ServiceStatus = 'service' | 'finals' | 'weekend' | 'closure';

export interface ServiceSelection {
  service: ServiceDay | null;
  status: ServiceStatus;
  reason: string | null;
}

export function serviceForDateKey(dateKey: string): ServiceSelection {
  const closure = CLOSURES.find((range) => inRange(dateKey, range));
  if (closure) {
    return { service: null, status: 'closure', reason: closure.label };
  }
  if (FINALS.some((range) => inRange(dateKey, range))) {
    return { service: FINALS_SERVICE, status: 'finals', reason: null };
  }
  const day = weekdayIndex(dateKey);
  if (day === 0 || day === 6) {
    return { service: null, status: 'weekend', reason: 'Weekend — evening shuttle only' };
  }
  if (day === 2 || day === 4) return { service: TR_SERVICE, status: 'service', reason: null };
  return { service: MWF_SERVICE, status: 'service', reason: null };
}

export function routeIdForTrip(trip: Trip): RouteId {
  return trip.times.rosedale !== undefined ? 'via' : 'bypass';
}

export interface ScheduledStopTime {
  minutes: number;
  kind: 'departure' | 'drop-off';
}

export function scheduledStopTime(trip: Trip, stopId: StopId): ScheduledStopTime | null {
  const departure = trip.times[stopId];
  if (departure !== undefined) return { minutes: departure, kind: 'departure' };
  const dropOff = trip.dropAt?.[stopId];
  if (dropOff !== undefined) return { minutes: dropOff, kind: 'drop-off' };
  return null;
}

export function formatClockMinutes(minutes: number): string {
  const normalized = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const hours = Math.floor(normalized / 60);
  const minute = normalized % 60;
  return `${String(hours).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function firstScheduledMinute(trip: Trip): number | null {
  const values = Object.values(trip.times).filter(
    (value): value is number => typeof value === 'number',
  );
  return values.length > 0 ? Math.min(...values) : null;
}

export function tripLabel(service: ServiceDay, trip: Trip): string {
  const first = firstScheduledMinute(trip);
  return first === null ? `${service.shortLabel} ${trip.id}` : `${service.shortLabel} ${formatClockMinutes(first)}`;
}

export interface ScheduledStopRow {
  stopId: StopId;
  label: string;
  minutes: number;
  timeLabel: string;
  kind: 'departure' | 'drop-off';
}

export function scheduledStopsForTrip(trip: Trip, route: RouteVariant): ScheduledStopRow[] {
  return stopsForRoute(route).flatMap((stopId) => {
    const scheduled = scheduledStopTime(trip, stopId);
    if (!scheduled) return [];
    return [
      {
        stopId,
        label: stopLabel(stopId),
        minutes: scheduled.minutes,
        timeLabel: formatClockMinutes(scheduled.minutes),
        kind: scheduled.kind,
      },
    ];
  });
}

export function campusSecondsAt(timeMs: number): number {
  return campusClock(new Date(timeMs)).seconds;
}
