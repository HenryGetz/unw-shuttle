import type { StopId } from '../data/types';
import type { CameraPreference, MapViewMode } from '../lib/prefs';
import type { BusState } from '../lib/schedule';

export type SceneCamera = CameraPreference;

export interface CampusSceneProps {
  bus: BusState;
  billyStop: StopId;
  selectedStop: StopId | null;
  pinnedStops: StopId[];
  labelsVisible: boolean;
  viewMode: MapViewMode;
  camera: SceneCamera;
  resetToken: number;
  onSelectStop: (stop: StopId) => void;
  onCameraChange: (camera: SceneCamera) => void;
}

export const SCENE_CAMERA_LABEL: Record<SceneCamera, string> = {
  overview: 'Overview',
  follow: 'Follow',
};

/**
 * The stop the live badge belongs to: the stop the bus is parked at, or the
 * stop it is heading for. The bus has no focus while off duty.
 */
export function busFocusStop(bus: BusState): StopId | null {
  if (bus.phase === 'off') return null;
  if (bus.phase === 'parked') return bus.prevStop;
  return bus.nextStop;
}
