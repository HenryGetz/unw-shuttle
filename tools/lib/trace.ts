import type { RouteVariant } from '../../src/data/types';
import type { GpxPoint } from './gpx';
import {
  latLonToLocal,
  prepareRoute,
  projectToRoute,
  speedsAtPoints,
  type Origin,
  type PreparedRoute,
} from './geo';

export interface TracePoint {
  index: number;
  lat: number;
  lon: number;
  ele: number | null;
  timeMs: number;
  x: number;
  z: number;
  along: number;
  crossTrack: number;
  speedMps: number;
  speedInMps: number;
  speedOutMps: number;
}

export interface Trace {
  route: RouteVariant;
  prepared: PreparedRoute;
  points: TracePoint[];
}

export function buildTrace(points: readonly GpxPoint[], route: RouteVariant, origin: Origin): Trace {
  const prepared = prepareRoute(route.points);
  const local = points.map((point) => ({
    ...latLonToLocal(point.lat, point.lon, origin),
    timeMs: point.timeMs,
  }));
  const speeds = speedsAtPoints(local);

  return {
    route,
    prepared,
    points: points.map((point, index) => {
      const projection = projectToRoute(prepared, local[index]);
      return {
        index: point.index,
        lat: point.lat,
        lon: point.lon,
        ele: point.ele,
        timeMs: point.timeMs,
        x: local[index].x,
        z: local[index].z,
        along: projection.along,
        crossTrack: projection.crossTrack,
        speedMps: speeds.speed[index],
        speedInMps: speeds.incoming[index],
        speedOutMps: speeds.outgoing[index],
      };
    }),
  };
}
