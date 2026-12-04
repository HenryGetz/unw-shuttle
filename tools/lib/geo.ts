export interface Origin {
  lat: number;
  lon: number;
}

export interface LocalPoint {
  x: number;
  z: number;
}

/**
 * The app geometry was baked with this exact equirectangular scale: one degree
 * of latitude is 111.32 km, and longitude is scaled by cos(origin latitude).
 */
export const METERS_PER_DEGREE = 111_320;

export function latLonToLocal(lat: number, lon: number, origin: Origin): LocalPoint {
  return {
    x: (lon - origin.lon) * METERS_PER_DEGREE * Math.cos((origin.lat * Math.PI) / 180),
    z: -(lat - origin.lat) * METERS_PER_DEGREE,
  };
}

export function localToLatLon(point: LocalPoint, origin: Origin): { lat: number; lon: number } {
  return {
    lat: origin.lat - point.z / METERS_PER_DEGREE,
    lon:
      origin.lon +
      point.x / (METERS_PER_DEGREE * Math.cos((origin.lat * Math.PI) / 180)),
  };
}

export function distance(a: LocalPoint, b: LocalPoint): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

export interface PreparedRoute {
  points: [number, number][];
  cumulative: number[];
  segments: {
    ax: number;
    az: number;
    dx: number;
    dz: number;
    lengthSq: number;
    length: number;
    startAlong: number;
  }[];
  length: number;
}

export function prepareRoute(points: readonly [number, number][]): PreparedRoute {
  const copied = points.map(([x, z]) => [x, z] as [number, number]);
  const cumulative: number[] = [0];
  const segments: PreparedRoute['segments'] = [];
  for (let i = 1; i < copied.length; i += 1) {
    const [ax, az] = copied[i - 1];
    const [bx, bz] = copied[i];
    const dx = bx - ax;
    const dz = bz - az;
    const length = Math.hypot(dx, dz);
    segments.push({
      ax,
      az,
      dx,
      dz,
      lengthSq: dx * dx + dz * dz,
      length,
      startAlong: cumulative[i - 1],
    });
    cumulative.push(cumulative[i - 1] + length);
  }
  return { points: copied, cumulative, segments, length: cumulative.at(-1) ?? 0 };
}

export interface RouteProjection {
  along: number;
  crossTrack: number;
  segmentIndex: number;
  closest: LocalPoint;
}

export function projectToRoute(route: PreparedRoute, point: LocalPoint): RouteProjection {
  if (route.points.length === 0) {
    return { along: 0, crossTrack: Infinity, segmentIndex: -1, closest: { x: point.x, z: point.z } };
  }
  if (route.segments.length === 0) {
    const [x, z] = route.points[0];
    return { along: 0, crossTrack: distance(point, { x, z }), segmentIndex: -1, closest: { x, z } };
  }

  let best: RouteProjection | null = null;
  for (let i = 0; i < route.segments.length; i += 1) {
    const segment = route.segments[i];
    const t =
      segment.lengthSq === 0
        ? 0
        : Math.max(
            0,
            Math.min(
              1,
              ((point.x - segment.ax) * segment.dx + (point.z - segment.az) * segment.dz) /
                segment.lengthSq,
            ),
          );
    const closest = {
      x: segment.ax + t * segment.dx,
      z: segment.az + t * segment.dz,
    };
    const crossTrack = distance(point, closest);
    if (!best || crossTrack < best.crossTrack) {
      best = {
        along: segment.startAlong + t * segment.length,
        crossTrack,
        segmentIndex: i,
        closest,
      };
    }
  }
  return best as RouteProjection;
}

export function mean(values: readonly number[]): number {
  return values.length === 0
    ? 0
    : values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function median(values: readonly number[]): number {
  return percentile(values, 50);
}

export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = ((sorted.length - 1) * Math.max(0, Math.min(100, p))) / 100;
  const low = Math.floor(rank);
  const high = Math.ceil(rank);
  return sorted[low] + (sorted[high] - sorted[low]) * (rank - low);
}

export interface ErrorSummary {
  count: number;
  mean: number;
  median: number;
  p95: number;
  max: number;
}

export function summarizeErrors(values: readonly number[]): ErrorSummary {
  if (values.length === 0) {
    return { count: 0, mean: 0, median: 0, p95: 0, max: 0 };
  }
  return {
    count: values.length,
    mean: values.reduce((sum, value) => sum + value, 0) / values.length,
    median: median(values),
    p95: percentile(values, 95),
    max: Math.max(...values),
  };
}

/** Ramer-Douglas-Peucker simplification in the local x/z plane. */
export function simplifyPath<T extends LocalPoint>(points: readonly T[], tolerance: number): T[] {
  if (points.length <= 2) return [...points];
  const keep = new Set<number>([0, points.length - 1]);

  const visit = (start: number, end: number): void => {
    if (end - start < 2) return;
    const a = points[start];
    const b = points[end];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const length = Math.hypot(dx, dz);
    let worstIndex = -1;
    let worstDistance = -1;
    for (let i = start + 1; i < end; i += 1) {
      const p = points[i];
      const perpendicular =
        length === 0
          ? Math.hypot(p.x - a.x, p.z - a.z)
          : Math.abs(dz * p.x - dx * p.z + b.x * a.z - b.z * a.x) / length;
      if (perpendicular > worstDistance) {
        worstDistance = perpendicular;
        worstIndex = i;
      }
    }
    if (worstIndex >= 0 && worstDistance > tolerance) {
      keep.add(worstIndex);
      visit(start, worstIndex);
      visit(worstIndex, end);
    }
  };

  visit(0, points.length - 1);
  return [...keep].sort((a, b) => a - b).map((index) => points[index]);
}

export interface TimedLocalPoint extends LocalPoint {
  timeMs: number;
}

export interface PointSpeeds {
  incoming: number[];
  outgoing: number[];
  /** Lower of incoming and outgoing speed; a high-speed pass never looks slow. */
  speed: number[];
}

export function speedsAtPoints(points: readonly TimedLocalPoint[]): PointSpeeds {
  const incoming = points.map(() => 0);
  const outgoing = points.map(() => 0);
  for (let i = 1; i < points.length; i += 1) {
    const seconds = (points[i].timeMs - points[i - 1].timeMs) / 1000;
    const speed = seconds > 0 ? distance(points[i], points[i - 1]) / seconds : 0;
    outgoing[i - 1] = speed;
    incoming[i] = speed;
  }
  const speed = points.map((_, index) => {
    if (index === 0) return outgoing[index];
    if (index === points.length - 1) return incoming[index];
    return Math.min(incoming[index], outgoing[index]);
  });
  return { incoming, outgoing, speed };
}

export function round(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
