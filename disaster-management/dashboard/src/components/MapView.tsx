import { useEffect } from 'react';
import { APIProvider, AdvancedMarker, Map, Polygon, useMap } from '@vis.gl/react-google-maps';
import type { Disaster, GeoPoint, Person, Zone } from '@shared/types';
import { MAP_ID, MAPS_KEY } from '../lib/api';
import { MARKERS } from '../lib/markers';

export interface Focus { center: GeoPoint; zoom?: number; bounds?: { north: number; south: number; east: number; west: number } | null; nonce: number }

interface Props {
  people: Person[];
  zones: Zone[];
  disaster: Disaster | null;
  selected: GeoPoint | null;
  focus: Focus | null;
  onSelectPerson: (id: string) => void;
}

const ringToPath = (z: Zone) => z.geometry.coordinates[0].map(([lng, lat]) => ({ lat, lng }));

function FocusController({ focus }: { focus: Focus | null }) {
  const map = useMap();
  useEffect(() => {
    if (!map || !focus) return;
    if (focus.bounds) map.fitBounds(focus.bounds);
    else { map.panTo(focus.center); if (focus.zoom) map.setZoom(focus.zoom); }
  }, [map, focus]);
  return null;
}

function Dot({ color, ring }: { color: string; ring?: boolean }) {
  return (
    <div style={{ background: color }}
      className={`h-4 w-4 rounded-full border-2 border-white shadow ${ring ? 'ring-4 ring-red-500/50 animate-pulse' : ''}`} />
  );
}

export function MapView(props: Props) {
  if (!MAPS_KEY) return <FallbackMap {...props} />;
  const { people, zones, disaster, selected, focus, onSelectPerson } = props;
  return (
    <APIProvider apiKey={MAPS_KEY}>
      <Map mapId={MAP_ID} defaultCenter={{ lat: 20, lng: 100 }} defaultZoom={3} gestureHandling="greedy" colorScheme="DARK"
        className="h-full w-full">
        <FocusController focus={focus} />
        {zones.map((z) => (
          <Polygon key={z.id} paths={[ringToPath(z)]}
            strokeColor={z.type === 'danger' ? '#ef4444' : '#22c55e'} strokeWeight={2}
            fillColor={z.type === 'danger' ? '#ef4444' : '#22c55e'} fillOpacity={z.type === 'danger' ? 0.18 : 0.3} />
        ))}
        {disaster && (
          <AdvancedMarker position={disaster.epicenter} title={`Epicentre M${disaster.magnitude}`}>
            <div className="rounded bg-red-700 px-1.5 py-0.5 text-[10px] font-bold text-white shadow">M{disaster.magnitude.toFixed(1)}</div>
          </AdvancedMarker>
        )}
        {selected && !disaster && (
          <AdvancedMarker position={selected} title="Selected location">
            <div className="h-3 w-3 rotate-45 border-2 border-white bg-sky-500" />
          </AdvancedMarker>
        )}
        {people.filter((p) => p.lastLocation).map((p) => (
          <AdvancedMarker key={p.id} position={p.lastLocation!} title={`${p.name} · ${MARKERS[p.markerStatus].label}`}
            onClick={() => onSelectPerson(p.id)} zIndex={p.markerStatus === 'rescue_required' ? 10 : 1}>
            <Dot color={MARKERS[p.markerStatus].color} ring={p.markerStatus === 'rescue_required'} />
          </AdvancedMarker>
        ))}
      </Map>
    </APIProvider>
  );
}

/**
 * Keyless fallback so the demo still runs if the Maps key is missing or
 * quota is exhausted: a schematic plot (equirectangular) of zones and people.
 */
function FallbackMap({ people, zones, disaster, onSelectPerson }: Props) {
  const pts: GeoPoint[] = [
    ...people.filter((p) => p.lastLocation).map((p) => p.lastLocation!),
    ...zones.flatMap((z) => z.geometry.coordinates[0].map(([lng, lat]) => ({ lat, lng }))),
    ...(disaster ? [disaster.epicenter] : []),
  ];
  const W = 1000; const H = 700;
  if (!pts.length) {
    return <div className="flex h-full items-center justify-center text-sm text-slate-500">Set VITE_GOOGLE_MAPS_API_KEY for Google Maps. Nothing to plot yet.</div>;
  }
  let [minLat, maxLat, minLng, maxLng] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const p of pts) { minLat = Math.min(minLat, p.lat); maxLat = Math.max(maxLat, p.lat); minLng = Math.min(minLng, p.lng); maxLng = Math.max(maxLng, p.lng); }
  const pad = 0.1 * Math.max(maxLat - minLat, maxLng - minLng, 0.01);
  minLat -= pad; maxLat += pad; minLng -= pad; maxLng += pad;
  const sx = W / (maxLng - minLng); const sy = H / (maxLat - minLat); const s = Math.min(sx, sy);
  const x = (lng: number) => (lng - minLng) * s; const y = (lat: number) => H - (lat - minLat) * s;
  return (
    <div className="relative h-full w-full bg-slate-900">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full">
        {zones.map((z) => (
          <polygon key={z.id} points={z.geometry.coordinates[0].map(([lng, lat]) => `${x(lng)},${y(lat)}`).join(' ')}
            fill={z.type === 'danger' ? '#ef444433' : '#22c55e55'} stroke={z.type === 'danger' ? '#ef4444' : '#22c55e'} strokeWidth={2} />
        ))}
        {people.filter((p) => p.lastLocation).map((p) => (
          <circle key={p.id} cx={x(p.lastLocation!.lng)} cy={y(p.lastLocation!.lat)} r={8} fill={MARKERS[p.markerStatus].color}
            stroke="#fff" strokeWidth={2} className="cursor-pointer" onClick={() => onSelectPerson(p.id)}>
            <title>{p.name}</title>
          </circle>
        ))}
      </svg>
      <div className="absolute left-3 top-3 rounded bg-amber-900/80 px-2 py-1 text-xs text-amber-200">Schematic view: Google Maps key not configured</div>
    </div>
  );
}
