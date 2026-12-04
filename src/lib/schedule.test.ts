import { describe, expect, it } from 'vitest';
import { FINALS_SERVICE, MWF_SERVICE, TR_SERVICE } from '../data/schedule';
import { ROUTE_BYPASS, ROUTE_VIA, STOP_POINTS } from '../data/route';
import {
  STAGING_LEAD_SECONDS,
  STAGING_MOVE_SECONDS,
  billyStopForService,
  busStateAt,
  calendarCoverageAt,
  getServiceForDate,
  nextDeparture,
  nextDepartures,
  nextService,
  nextVisits,
  pointAtDistance,
  routeForTrip,
  timedStops,
  tripWindow,
} from './schedule';
import { addDays, campusClock, formatCountdown, formatTime } from './time';

const at = (iso: string) => new Date(iso);

describe('time helpers', () => {
  it('formats campus time and countdowns', () => {
    expect(formatTime(424)).toBe('7:04 AM');
    expect(formatTime(1440)).toBe('12:00 AM');
    expect(formatTime(1439)).toBe('11:59 PM');
    expect(formatCountdown(0)).toBe('00:00');
    expect(formatCountdown(59)).toBe('00:59');
    expect(formatCountdown(61)).toBe('01:01');
    expect(formatCountdown(3661)).toBe('1:01:01');
    expect(formatCountdown(90061)).toBe('1d 01h');
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
  });

  it('reads America/Chicago wall time', () => {
    const clock = campusClock(at('2026-11-23T13:20:05Z'));
    expect(clock.dateKey).toBe('2026-11-23');
    expect(clock.weekday).toBe('Mon');
    expect(clock.hour).toBe(7);
    expect(clock.minute).toBe(20);
    expect(clock.second).toBe(5);
    expect(clock.minutes).toBe(440);
  });
});

describe('service calendar', () => {
  it('chooses weekday schedules', () => {
    expect(getServiceForDate('2026-11-23').service?.kind).toBe('mwf');
    expect(getServiceForDate('2026-11-24').service?.kind).toBe('tr');
    expect(getServiceForDate('2026-11-25').status).toBe('closure');
    expect(getServiceForDate('2026-11-27').status).toBe('closure');
    expect(getServiceForDate('2026-11-28').status).toBe('closure');
    expect(getServiceForDate('2026-11-30').service?.kind).toBe('mwf');
    expect(getServiceForDate('2026-12-05').status).toBe('weekend');
  });

  it('flags dates past the captured academic calendar', () => {
    expect(calendarCoverageAt(at('2027-03-29T17:00:00Z'))).toEqual({
      end: '2027-03-29',
      known: true,
    });
    expect(calendarCoverageAt(at('2027-03-30T17:00:00Z')).known).toBe(false);
  });

  it('handles finals, breaks, and holidays', () => {
    expect(getServiceForDate('2026-12-14').status).toBe('finals');
    expect(getServiceForDate('2026-12-14').service?.kind).toBe('finals');
    expect(getServiceForDate('2026-12-17').status).toBe('finals');
    expect(getServiceForDate('2026-12-18').status).toBe('closure');
    expect(getServiceForDate('2026-12-24').status).toBe('closure');
    expect(getServiceForDate('2027-01-10').status).toBe('closure');
    expect(getServiceForDate('2027-01-11').service?.kind).toBe('mwf');
    expect(getServiceForDate('2027-01-18').status).toBe('closure');
    expect(getServiceForDate('2027-03-04').status).toBe('closure');
    expect(getServiceForDate('2027-03-14').status).toBe('closure');
    expect(getServiceForDate('2027-03-15').service?.kind).toBe('mwf');
    expect(getServiceForDate('2027-03-22').status).toBe('closure');
    expect(getServiceForDate('2027-03-26').status).toBe('closure');
    expect(getServiceForDate('2027-03-29').status).toBe('closure');
    expect(getServiceForDate('2027-03-30').service?.kind).toBe('tr');
  });
});

describe('schedule data', () => {
  it('has the expected trip counts and ordered times', () => {
    expect(MWF_SERVICE.trips).toHaveLength(14);
    expect(TR_SERVICE.trips).toHaveLength(11);
    expect(FINALS_SERVICE.trips).toHaveLength(10);

    for (const service of [MWF_SERVICE, TR_SERVICE, FINALS_SERVICE]) {
      for (const trip of service.trips) {
        const entries = Object.entries(trip.times) as [string, number][];
        expect(entries.length).toBeGreaterThan(0);
        for (const [, minutes] of entries) {
          expect(minutes).toBeGreaterThanOrEqual(6 * 60);
          expect(minutes).toBeLessThan(18 * 60);
        }
        const ordered = [...entries].sort((a, b) => a[1] - b[1]).map(([id]) => id);
        const route = routeForTrip(trip);
        const actual = timedStops(trip, route).map((stop) => stop.id);
        expect(actual).toEqual(ordered);
        for (const stop of trip.requestOnly) expect(trip.times[stop]).toBeUndefined();
        for (const stop of trip.dropOnly) expect(trip.times[stop]).toBeUndefined();
      }
    }
  });

  it('uses the bypass unless Rosedale is on the trip', () => {
    expect(routeForTrip(MWF_SERVICE.trips[0])).toBe(ROUTE_BYPASS);
    expect(routeForTrip(MWF_SERVICE.trips[1])).toBe(ROUTE_VIA);
    expect(routeForTrip(MWF_SERVICE.trips[4])).toBe(ROUTE_BYPASS);
    expect(timedStops(MWF_SERVICE.trips[4], ROUTE_BYPASS).map((stop) => stop.id)).not.toContain('rosedale');
    expect(ROUTE_BYPASS.stopAt.rosedale).toBeUndefined();
    expect(ROUTE_VIA.stopAt.rosedale).toBeGreaterThan(800);
  });

  it('corrects the finals PDF 11:00 PM typo', () => {
    const row = FINALS_SERVICE.trips[5];
    expect(row.times.ramseyer).toBe(11 * 60);
    expect(row.note).toContain('11:00 AM');
    expect(FINALS_SERVICE.trips[9].dropOnly).toContain('brc-totino');
    expect(FINALS_SERVICE.trips[9].times['brc-totino']).toBeUndefined();
    expect(FINALS_SERVICE.trips[9].dropAt?.['brc-totino']).toBe(15 * 60 + 38);
    expect(tripWindow(FINALS_SERVICE.trips[9]).last).toBe(15 * 60 + 38);
    expect(timedStops(FINALS_SERVICE.trips[9], routeForTrip(FINALS_SERVICE.trips[9]), true).at(-1)?.id).toBe('brc-totino');
    expect(MWF_SERVICE.trips[13].dropAt?.['brc-totino']).toBe(15 * 60 + 22);
  });

  it('has monotonic trip windows', () => {
    for (const service of [MWF_SERVICE, TR_SERVICE, FINALS_SERVICE]) {
      const windows = service.trips.map(tripWindow);
      for (let index = 0; index < windows.length; index += 1) {
        expect(windows[index].first).toBeLessThan(windows[index].last);
        if (index > 0) expect(windows[index].first).toBeGreaterThan(windows[index - 1].last);
      }
    }
  });
});

describe('departures', () => {
  it('counts down to the next RAM departure', () => {
    const early = at('2026-11-23T13:20:00Z');
    expect(nextDeparture(early, 'ramseyer')?.atMinutes).toBe(7 * 60 + 24);
    expect(nextDeparture(early, 'ramseyer')?.secondsUntil).toBe(240);

    const missed = at('2026-11-23T13:25:00Z');
    expect(nextDeparture(missed, 'ramseyer')?.atMinutes).toBe(7 * 60 + 36);
  });

  it('returns null after the last departure', () => {
    expect(nextDeparture(at('2026-11-23T21:21:00Z'), 'ramseyer')).toBeNull();
    expect(nextDeparture(at('2026-11-28T18:00:00Z'), 'ramseyer')).toBeNull();
  });

  it('counts a drop-off arrival as the bus visiting the stop', () => {
    const late = at('2026-11-23T21:08:00Z');
    expect(nextDepartures(late, 'brc-totino')).toHaveLength(0);

    const visits = nextVisits(late, 'brc-totino');
    expect(visits[0]?.trip.id).toBe('mwf-14');
    expect(visits[0]?.atMinutes).toBe(15 * 60 + 22);
    expect(visits[0]?.secondsUntil).toBe(14 * 60);
    expect(visits[0]?.dropOffOnly).toBe(true);

    expect(nextVisits(late, 'ramseyer')[0]?.atMinutes).toBe(15 * 60 + 11);
    expect(nextVisits(late, 'ramseyer')[0]?.dropOffOnly).toBe(false);
  });

  it('finds the next service day', () => {
    const saturday = at('2026-11-28T18:00:00Z');
    const next = nextService(saturday, 'ramseyer');
    expect(next?.dateKey).toBe('2026-11-30');
    expect(next?.daysAhead).toBe(2);
    expect(next?.first.atMinutes).toBe(7 * 60 + 24);

    const afterLast = at('2026-11-23T21:22:00Z');
    expect(nextService(afterLast, 'ramseyer')?.dateKey).toBe('2026-11-24');
    expect(nextService(afterLast, 'ramseyer')?.first.atMinutes).toBe(7 * 60 + 35);

    const christmas = nextService(at('2026-12-24T18:00:00Z'), 'ramseyer');
    expect(christmas?.dateKey).toBe('2027-01-11');
    expect(christmas?.daysAhead).toBe(18);
  });

  it('uses Graham for the Billy during finals', () => {
    const finalsMorning = at('2026-12-14T14:00:00Z');
    expect(nextDeparture(finalsMorning, 'graham')?.atMinutes).toBe(9 * 60 + 6);
    expect(nextDeparture(finalsMorning, 'brc-totino')?.atMinutes).toBe(9 * 60 + 8);
    expect(billyStopForService(getServiceForDate('2026-12-14').service)).toBe('graham');
    expect(billyStopForService(getServiceForDate('2026-11-23').service)).toBe('brc-totino');
    expect(billyStopForService(null)).toBe('brc-totino');
  });
});

describe('bus position', () => {
  it('drives the active trip', () => {
    const state = busStateAt(at('2026-11-23T13:25:00Z'));
    expect(state.phase).toBe('in-service');
    expect(state.trip?.id).toBe('mwf-1');
    expect(state.prevStop).toBe('ramseyer');
    expect(state.nextStop).toBe('akenson');
    expect(state.position.x).toBeGreaterThan(-36);
    expect(state.position.z).toBeGreaterThan(299);
    expect(state.secondsToNextStop).toBeGreaterThan(0);
  });

  it('returns to The Mel between trips', () => {
    const dwell = busStateAt(at('2026-11-23T13:32:30Z'));
    expect(dwell.phase).toBe('parked');
    expect(dwell.prevStop).toBe('brc-totino');
    expect(dwell.label).toBe('Parked at The Billy');

    const returning = busStateAt(at('2026-11-23T13:33:00Z'));
    expect(returning.phase).toBe('returning');
    expect(returning.label).toBe('Returning to The Mel');
    expect(returning.nextStop).toBe('ramseyer');

    const parked = busStateAt(at('2026-11-23T14:00:00Z'));
    expect(parked.phase).toBe('parked');
    expect(parked.prevStop).toBeNull();
    expect(parked.nextStop).toBe('ramseyer');
    expect(parked.label).toBe('Parked at The Mel · next trip 8:43 AM');
    expect(parked.route.id).toBe('via');
    expect(Math.hypot(parked.position.x - 8.0, parked.position.z - 297.8)).toBeLessThan(0.5);

    const midMorning = busStateAt(at('2026-11-23T15:17:00Z'));
    expect(midMorning.phase).toBe('parked');
    expect(midMorning.label).toBe('Parked at The Mel · next trip 9:52 AM');
    expect(midMorning.route.id).toBe('bypass');

    const nextTrip = busStateAt(at('2026-11-23T13:37:00Z'));
    expect(nextTrip.phase).toBe('in-service');
    expect(nextTrip.trip?.id).toBe('mwf-2');
  });

  it('stages from The Mel to Ramseyer before the first published stop', () => {
    expect(STAGING_LEAD_SECONDS).toBe(41);
    expect(STAGING_MOVE_SECONDS).toBe(10);

    const start = busStateAt(at('2026-11-23T15:51:19Z'));
    expect(start.phase).toBe('staging');
    expect(start.trip?.id).toBe('mwf-5');
    expect(start.prevStop).toBeNull();
    expect(start.nextStop).toBe('ramseyer');
    expect(start.label).toBe('Heading to Ramseyer');
    expect(start.progress).toBe(0);
    expect(start.secondsToNextStop).toBe(41);
    expect(Math.hypot(start.position.x - 8.0, start.position.z - 297.8)).toBeLessThan(0.5);

    const midMove = busStateAt(at('2026-11-23T15:51:24Z'));
    expect(midMove.phase).toBe('staging');
    expect(midMove.label).toBe('Heading to Ramseyer');
    expect(midMove.progress).toBeCloseTo(0.5, 5);
    expect(Math.hypot(midMove.position.x - 8.0, midMove.position.z - 297.8)).toBeCloseTo(
      (ROUTE_BYPASS.stopAt.ramseyer ?? 0) / 2,
      1,
    );

    const ram = pointAtDistance(ROUTE_BYPASS, ROUTE_BYPASS.stopAt.ramseyer ?? 0);
    const arrived = busStateAt(at('2026-11-23T15:51:29Z'));
    expect(arrived.phase).toBe('staging');
    expect(arrived.progress).toBe(1);
    expect(arrived.label).toBe('Waiting at Ramseyer');
    expect(Math.hypot(arrived.position.x - ram.x, arrived.position.z - ram.z)).toBeLessThan(0.01);

    // 09:51:40 is 21 s into the staging window: the 10 s move is over, so the bus waits.
    const waiting = busStateAt(at('2026-11-23T15:51:40Z'));
    expect(waiting.phase).toBe('staging');
    expect(waiting.progress).toBe(1);
    expect(waiting.label).toBe('Waiting at Ramseyer');
    expect(Math.hypot(waiting.position.x - ram.x, waiting.position.z - ram.z)).toBeLessThan(0.01);

    const waitingLate = busStateAt(at('2026-11-23T15:51:50Z'));
    expect(waitingLate.phase).toBe('staging');
    expect(waitingLate.progress).toBe(1);
    expect(waitingLate.label).toBe('Waiting at Ramseyer');
    expect(waitingLate.secondsToNextStop).toBe(10);
  });

  it('hands a short-turn return directly into staging', () => {
    const returning = busStateAt(at('2026-11-24T18:43:18Z'));
    expect(returning.phase).toBe('returning');
    expect(returning.progress).toBeLessThan(1);

    const staging = busStateAt(at('2026-11-24T18:43:19Z'));
    expect(staging.phase).toBe('staging');
    expect(staging.trip?.id).toBe('tr-8');
    expect(staging.progress).toBe(0);
    expect(Math.hypot(staging.position.x - 8.0, staging.position.z - 297.8)).toBeLessThan(0.5);
  });

  it('hands staging off to in-service without moving the bus', () => {
    const before = busStateAt(at('2026-11-23T15:51:59Z'));
    const firstStop = busStateAt(at('2026-11-23T15:52:00Z'));

    expect(before.phase).toBe('staging');
    expect(firstStop.phase).toBe('in-service');
    expect(firstStop.trip?.id).toBe('mwf-5');
    expect(firstStop.prevStop).toBe('ramseyer');
    expect(firstStop.nextStop).toBe('akenson');
    expect(firstStop.position.x).toBeCloseTo(before.position.x, 10);
    expect(firstStop.position.z).toBeCloseTo(before.position.z, 10);
    expect(firstStop.heading).toBeCloseTo(before.heading, 10);
  });

  it('parks after the last trip and goes off on weekends', () => {
    const returningLate = busStateAt(at('2026-11-23T21:30:00Z'));
    expect(returningLate.phase).toBe('returning');

    const late = busStateAt(at('2026-11-23T21:35:00Z'));
    expect(late.phase).toBe('parked');
    expect(late.label).toBe('Parked at The Mel · service ended 3:22 PM');
    expect(Math.hypot(late.position.x - 8.0, late.position.z - 297.8)).toBeLessThan(0.5);

    const weekend = busStateAt(at('2026-12-05T18:00:00Z'));
    expect(weekend.phase).toBe('off');
    expect(weekend.status).toBe('weekend');
    expect(Math.hypot(weekend.position.x - 8.0, weekend.position.z - 297.8)).toBeLessThan(0.5);
  });

  it('starts both route variants at The Mel before Ramseyer', () => {
    for (const route of [ROUTE_VIA, ROUTE_BYPASS]) {
      expect(route.stopAt.ramseyer).toBeGreaterThan(30);
      const start = pointAtDistance(route, 0);
      expect(Math.hypot(start.x - 8.0, start.z - 297.8)).toBeLessThan(0.5);
      const ram = pointAtDistance(route, route.stopAt.ramseyer ?? 0);
      expect(Math.hypot(ram.x - -36.0, ram.z - 299.2)).toBeLessThan(1);
    }
  });

  it('keeps the route point finite and near the selected stop', () => {
    const stop = STOP_POINTS.rosedale;
    const point = pointAtDistance(ROUTE_VIA, ROUTE_VIA.stopAt.rosedale ?? 0);
    expect(Number.isFinite(point.heading)).toBe(true);
    expect(Math.hypot(point.x - stop.x, point.z - stop.z)).toBeLessThan(20);
  });
});
