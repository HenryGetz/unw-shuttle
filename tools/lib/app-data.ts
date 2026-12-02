import rawRoute from '../../src/data/route.json';
import { STOP_ORDER, STOPS } from '../../src/data/route';
import type { RouteVariant, StopId } from '../../src/data/types';
import type { Origin } from './geo';

export type RouteId = 'via' | 'bypass';

interface RawRouteFile {
  origin: Origin;
  stops: Record<StopId, { x: number; z: number }>;
  variants: Record<
    RouteId,
    { points: [number, number][]; length: number; stopAt: Partial<Record<StopId, number>> }
  >;
}

const raw = rawRoute as unknown as RawRouteFile;

export const ROUTE_ORIGIN = raw.origin;

export const ROUTES: Record<RouteId, RouteVariant> = {
  via: { id: 'via', ...raw.variants.via },
  bypass: { id: 'bypass', ...raw.variants.bypass },
};

export const ROUTE_IDS: RouteId[] = ['via', 'bypass'];

export const STOP_INFO = STOPS;
export const STOP_IDS = STOP_ORDER;

export const STOP_LABELS: Record<StopId, string> = {
  ramseyer: 'Ramseyer',
  akenson: 'Akenson',
  rosedale: 'Rosedale',
  'lower-riley': 'Lower Riley',
  graham: 'Graham',
  'brc-totino': 'BRC / Totino',
  erickson: 'Ericksen',
};

export function stopLabel(stopId: StopId): string {
  return STOP_LABELS[stopId];
}

export function stopsForRoute(route: RouteVariant): StopId[] {
  return STOP_ORDER.filter((stopId) => route.stopAt[stopId] !== undefined);
}
