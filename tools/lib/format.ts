import { CAMPUS_TZ, campusClock } from '../../src/lib/time';

const dateFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: CAMPUS_TZ,
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

const timeFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: CAMPUS_TZ,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export function campusTime(timeMs: number): string {
  return timeFormatter.format(new Date(timeMs));
}

export function campusDate(timeMs: number): string {
  return dateFormatter.format(new Date(timeMs));
}

export function campusDateTime(timeMs: number): string {
  return `${campusDate(timeMs)} ${campusTime(timeMs)}`;
}

export function campusDateKey(timeMs: number): string {
  return campusClock(new Date(timeMs)).dateKey;
}

export function formatDuration(seconds: number): string {
  const sign = seconds < 0 ? '-' : '';
  const total = Math.round(Math.abs(seconds));
  const minutes = Math.floor(total / 60);
  const remainder = total % 60;
  if (minutes >= 60) {
    const hours = Math.floor(minutes / 60);
    return `${sign}${hours}h ${String(minutes % 60).padStart(2, '0')}m`;
  }
  return minutes > 0 ? `${sign}${minutes}m ${String(remainder).padStart(2, '0')}s` : `${sign}${remainder}s`;
}

export function formatDelta(seconds: number | null): string {
  if (seconds === null) return '—';
  if (Math.abs(seconds) < 0.5) return '0s';
  return `${seconds > 0 ? '+' : '-'}${formatDuration(Math.abs(seconds))}`;
}

export function formatMeters(meters: number): string {
  if (!Number.isFinite(meters)) return '—';
  return meters >= 1000 ? `${(meters / 1000).toFixed(2)}km` : `${meters.toFixed(1)}m`;
}

export function formatSeconds(seconds: number): string {
  return `${seconds.toFixed(1)}s`;
}
