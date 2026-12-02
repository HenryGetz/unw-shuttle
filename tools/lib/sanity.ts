import { distance } from './geo';
import type { Trace } from './trace';

export interface GapReport {
  startMs: number;
  endMs: number;
  gapSeconds: number;
  distanceMeters: number;
  averageSpeedMps: number;
}

export interface JumpReport {
  startMs: number;
  endMs: number;
  distanceMeters: number;
  speedMps: number;
}

export interface SanityReport {
  quality: 'good' | 'caution' | 'poor';
  gaps: GapReport[];
  jumps: JumpReport[];
  maxSpeedMps: number;
  warnings: string[];
}

export interface SanityOptions {
  gapSeconds?: number;
  jumpSpeedMps?: number;
}

export function checkSanity(trace: Trace, options: SanityOptions = {}): SanityReport {
  const gapSeconds = options.gapSeconds ?? 15;
  const jumpSpeedMps = options.jumpSpeedMps ?? 25;
  const gaps: GapReport[] = [];
  const jumps: JumpReport[] = [];
  let maxSpeedMps = 0;

  for (let i = 1; i < trace.points.length; i += 1) {
    const previous = trace.points[i - 1];
    const point = trace.points[i];
    const seconds = (point.timeMs - previous.timeMs) / 1000;
    if (seconds <= 0) continue;
    const meters = distance(previous, point);
    const speed = meters / seconds;
    maxSpeedMps = Math.max(maxSpeedMps, speed);

    if (seconds > gapSeconds) {
      gaps.push({
        startMs: previous.timeMs,
        endMs: point.timeMs,
        gapSeconds: seconds,
        distanceMeters: meters,
        averageSpeedMps: speed,
      });
    }
    if (speed > jumpSpeedMps) {
      jumps.push({
        startMs: previous.timeMs,
        endMs: point.timeMs,
        distanceMeters: meters,
        speedMps: speed,
      });
    }
  }

  const quality: SanityReport['quality'] =
    jumps.length >= 3 || gaps.some((gap) => gap.gapSeconds > 120)
      ? 'poor'
      : gaps.length > 0 || jumps.length > 0
        ? 'caution'
        : 'good';

  const warnings: string[] = [];
  if (gaps.length > 0) {
    const longest = gaps.reduce((best, gap) => (gap.gapSeconds > best.gapSeconds ? gap : best));
    warnings.push(
      `${gaps.length} GPS gap${gaps.length === 1 ? '' : 's'} over ${gapSeconds}s; longest ${longest.gapSeconds.toFixed(0)}s.`,
    );
  }
  if (jumps.length > 0) {
    warnings.push(
      `${jumps.length} implausible jump${jumps.length === 1 ? '' : 's'} over ${jumpSpeedMps} m/s.`,
    );
  }
  if (quality === 'poor') {
    warnings.push('Track quality is poor; do not tune route geometry or stop timing from this run alone.');
  } else if (quality === 'caution') {
    warnings.push('Track has gaps; stop timing inside those windows is approximate.');
  }

  return { quality, gaps, jumps, maxSpeedMps, warnings };
}
