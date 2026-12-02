export interface GpxPoint {
  lat: number;
  lon: number;
  ele: number | null;
  timeMs: number;
  index: number;
}

export interface GpxTrack {
  sourceName: string;
  points: GpxPoint[];
}

export class GpxParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GpxParseError';
  }
}

export const MIN_TRACK_POINTS = 4;
export const MIN_TRACK_DURATION_SECONDS = 5;

const TRKPT_RE =
  /<(?:[A-Za-z_][\w.-]*:)?trkpt\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?trkpt\s*>)/g;
const TIME_RE = /<(?:[A-Za-z_][\w.-]*:)?time\b[^>]*>([^<]*)<\/(?:[A-Za-z_][\w.-]*:)?time\s*>/i;
const ELE_RE = /<(?:[A-Za-z_][\w.-]*:)?ele\b[^>]*>([^<]*)<\/(?:[A-Za-z_][\w.-]*:)?ele\s*>/i;

function readAttribute(attributes: string, name: string): string | undefined {
  const pattern = new RegExp(
    `(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>/]+))`,
    'i',
  );
  const match = attributes.match(pattern);
  return match ? match[1] ?? match[2] ?? match[3] : undefined;
}

function parseFiniteNumber(value: string, label: string, index: number): number {
  const parsed = Number(value.trim());
  if (!Number.isFinite(parsed)) {
    throw new GpxParseError(`Point ${index + 1}: invalid ${label} "${value.trim()}".`);
  }
  return parsed;
}

/**
 * Parse every `<trkpt>` in document order. Namespace prefixes, attribute order,
 * quoting style, and extra whitespace are tolerated. Duplicate or backwards
 * timestamps are rejected because they make speed and stop timing meaningless.
 */
export function parseGpx(xml: string, sourceName = 'track.gpx'): GpxTrack {
  if (!/<(?:[A-Za-z_][\w.-]*:)?gpx\b/i.test(xml)) {
    throw new GpxParseError(`${sourceName}: not a GPX document (missing <gpx> root).`);
  }

  const points: GpxPoint[] = [];
  let match: RegExpExecArray | null;
  TRKPT_RE.lastIndex = 0;
  while ((match = TRKPT_RE.exec(xml)) !== null) {
    const index = points.length;
    const attributes = match[1] ?? '';
    const body = match[2] ?? '';
    const latText = readAttribute(attributes, 'lat');
    const lonText = readAttribute(attributes, 'lon');
    if (latText === undefined) {
      throw new GpxParseError(`Point ${index + 1}: missing lat attribute.`);
    }
    if (lonText === undefined) {
      throw new GpxParseError(`Point ${index + 1}: missing lon attribute.`);
    }
    const lat = parseFiniteNumber(latText, 'latitude', index);
    const lon = parseFiniteNumber(lonText, 'longitude', index);
    if (lat < -90 || lat > 90) {
      throw new GpxParseError(`Point ${index + 1}: latitude ${lat} is outside [-90, 90].`);
    }
    if (lon < -180 || lon > 180) {
      throw new GpxParseError(`Point ${index + 1}: longitude ${lon} is outside [-180, 180].`);
    }

    const timeMatch = body.match(TIME_RE);
    if (!timeMatch) {
      throw new GpxParseError(`Point ${index + 1}: missing <time> element.`);
    }
    const timeText = timeMatch[1].trim();
    const timeMs = Date.parse(timeText);
    if (!Number.isFinite(timeMs)) {
      throw new GpxParseError(`Point ${index + 1}: invalid time "${timeText}".`);
    }

    const eleMatch = body.match(ELE_RE);
    let ele: number | null = null;
    if (eleMatch) {
      const parsed = Number(eleMatch[1].trim());
      if (!Number.isFinite(parsed)) {
        throw new GpxParseError(`Point ${index + 1}: invalid elevation "${eleMatch[1].trim()}".`);
      }
      ele = parsed;
    }

    const previous = points.at(-1);
    if (previous) {
      if (timeMs === previous.timeMs) {
        throw new GpxParseError(
          `Point ${index + 1}: duplicate timestamp ${new Date(timeMs).toISOString()}.`,
        );
      }
      if (timeMs < previous.timeMs) {
        throw new GpxParseError(
          `Point ${index + 1}: timestamp goes backwards (${timeText} after ${new Date(previous.timeMs).toISOString()}).`,
        );
      }
    }

    points.push({ lat, lon, ele, timeMs, index });
  }

  if (points.length === 0) {
    throw new GpxParseError(`${sourceName}: no <trkpt> points found.`);
  }
  if (points.length < MIN_TRACK_POINTS) {
    throw new GpxParseError(
      `${sourceName}: track is too short (${points.length} points; need at least ${MIN_TRACK_POINTS}).`,
    );
  }
  const durationSeconds = (points.at(-1)!.timeMs - points[0].timeMs) / 1000;
  if (durationSeconds < MIN_TRACK_DURATION_SECONDS) {
    throw new GpxParseError(
      `${sourceName}: track is too short (${durationSeconds.toFixed(1)}s; need at least ${MIN_TRACK_DURATION_SECONDS}s).`,
    );
  }

  return { sourceName, points };
}
