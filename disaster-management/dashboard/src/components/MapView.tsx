/**
 * Free map: Leaflet + OpenStreetMap-based tiles (no API key, no billing).
 * Zones are drawn from the server's GeoJSON polygons; people use the shared
 * marker colours.
 */
import { useEffect, useRef } from 'react';
import { CircleMarker, MapContainer, Marker, Polygon, TileLayer, Tooltip, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Disaster, GeoPoint, Person, Zone } from '@shared/types';
import { TILE_ATTRIBUTION, TILE_URL } from '../lib/api';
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

const ring = (z: Zone): [number, number][] => z.geometry.coordinates[0].map(([lng, lat]) => [lat, lng]);

const epicentreIcon = (m: number) => L.divIcon({
  className: '',
  html: `<div style="background:#b91c1c;color:#fff;font:700 10px Inter,sans-serif;padding:2px 6px;border-radius:4px;box-shadow:0 1px 4px #0008;white-space:nowrap">M${m.toFixed(1)}</div>`,
  iconAnchor: [18, 26], // label sits above the epicentre so it never hides a person marker there
});
const selectedIcon = L.divIcon({
  className: '',
  html: '<div style="width:12px;height:12px;background:#0ea5e9;border:2px solid #fff;transform:rotate(45deg)"></div>',
  iconAnchor: [6, 6],
});

function FocusController({ focus }: { focus: Focus | null }) {
  const map = useMap();
  useEffect(() => {
    if (!focus) return;
    if (focus.bounds) map.flyToBounds([[focus.bounds.south, focus.bounds.west], [focus.bounds.north, focus.bounds.east]], { duration: 0.8 });
    else map.flyTo([focus.center.lat, focus.center.lng], focus.zoom ?? map.getZoom(), { duration: 0.8 });
  }, [map, focus]);
  return null;
}

/** Fly to the affected area when a disaster starts and each time its zone grows. */
function AutoFitDisaster({ disaster, zones }: { disaster: Disaster | null; zones: Zone[] }) {
  const map = useMap();
  const fitted = useRef<string | null>(null);
  useEffect(() => {
    const danger = zones.find((z) => z.type === 'danger');
    const key = disaster && danger ? `${disaster.id}:${danger.radiusKm}` : null;
    if (!key || fitted.current === key) return;
    fitted.current = key;
    const all = zones.flatMap(ring);
    map.flyToBounds(L.latLngBounds(all).pad(0.1), { duration: 0.8 });
  }, [map, disaster, zones]);
  return null;
}

export function MapView({ people, zones, disaster, selected, focus, onSelectPerson }: Props) {
  return (
    <MapContainer center={[20, 100]} zoom={3} className="h-full w-full bg-slate-900" worldCopyJump>
      <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} maxZoom={19} />
      <FocusController focus={focus} />
      <AutoFitDisaster disaster={disaster} zones={zones} />
      {zones.map((z) => (
        <Polygon key={z.id} positions={ring(z)}
          pathOptions={{ color: z.type === 'danger' ? '#ef4444' : '#22c55e', weight: 2, fillOpacity: z.type === 'danger' ? 0.18 : 0.3 }}>
          <Tooltip sticky>{z.name}</Tooltip>
        </Polygon>
      ))}
      {disaster && <Marker position={[disaster.epicenter.lat, disaster.epicenter.lng]} icon={epicentreIcon(disaster.magnitude)} />}
      {selected && !disaster && <Marker position={[selected.lat, selected.lng]} icon={selectedIcon} />}
      {people.filter((p) => p.lastLocation).map((p) => {
        const urgent = p.markerStatus === 'rescue_required';
        return (
          <CircleMarker key={p.id} center={[p.lastLocation!.lat, p.lastLocation!.lng]} radius={urgent ? 10 : 7}
            pathOptions={{ color: '#fff', weight: 2, fillColor: MARKERS[p.markerStatus].color, fillOpacity: 1, className: urgent ? 'marker-pulse' : '' }}
            eventHandlers={{ click: () => onSelectPerson(p.id) }}>
            <Tooltip>{p.name} · {MARKERS[p.markerStatus].label}</Tooltip>
          </CircleMarker>
        );
      })}
    </MapContainer>
  );
}
