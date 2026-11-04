import markers from '@shared/markers.json';
import type { MarkerStatus } from '@shared/types';

export const MARKERS = markers as unknown as Record<MarkerStatus, { color: string; label: string }>;
export const MARKER_ORDER: MarkerStatus[] = ['rescue_required', 'in_danger', 'safe', 'rescue_team', 'unavailable'];
export const SEVERITY_COLOR: Record<string, string> = {
  Normal: 'bg-slate-600', Mild: 'bg-yellow-600', Moderate: 'bg-amber-600', High: 'bg-orange-600', Severe: 'bg-red-600',
};
