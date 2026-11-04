import { useEffect, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import MapView, { Marker, Polygon, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import type { GeoPoint, Person, Zone } from '../../../shared/types';
import markers from '../../../shared/markers.json';

const MARKERS = markers as unknown as Record<string, { color: string; label: string }>;

interface Props {
  people: Person[];
  zones: Zone[];
  me?: GeoPoint | null;
  route?: GeoPoint[] | null;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  /** Change this value to re-fit the camera to the given points. */
  fitKey?: string;
  fitTo?: GeoPoint[];
  height?: number;
}

export function LiveMap({ people, zones, me, route, selectedId, onSelect, fitKey, fitTo, height = 300 }: Props) {
  const ref = useRef<MapView>(null);
  useEffect(() => {
    const pts = (fitTo || []).filter(Boolean);
    if (!ref.current || !pts.length) return;
    const t = setTimeout(() => {
      if (pts.length === 1) ref.current?.animateToRegion({ latitude: pts[0].lat, longitude: pts[0].lng, latitudeDelta: 0.02, longitudeDelta: 0.02 }, 500);
      else ref.current?.fitToCoordinates(pts.map((p) => ({ latitude: p.lat, longitude: p.lng })), { edgePadding: { top: 60, right: 60, bottom: 60, left: 60 }, animated: true });
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);

  return (
    <View style={[styles.wrap, { height }]}>
      <MapView ref={ref} style={StyleSheet.absoluteFill} provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined}
        initialRegion={{ latitude: 13.0827, longitude: 80.2707, latitudeDelta: 0.5, longitudeDelta: 0.5 }}>
        {zones.map((z) => (
          <Polygon key={z.id} coordinates={z.geometry.coordinates[0].map(([lng, lat]) => ({ latitude: lat, longitude: lng }))}
            strokeColor={z.type === 'danger' ? '#ef4444' : '#22c55e'} strokeWidth={2}
            fillColor={z.type === 'danger' ? 'rgba(239,68,68,0.18)' : 'rgba(34,197,94,0.3)'} />
        ))}
        {route && route.length > 1 && (
          <Polyline coordinates={route.map((p) => ({ latitude: p.lat, longitude: p.lng }))} strokeColor="#38bdf8" strokeWidth={5} />
        )}
        {people.filter((p) => p.lastLocation).map((p) => (
          <Marker key={`${p.id}-${p.markerStatus}-${selectedId === p.id}`} tracksViewChanges={false}
            coordinate={{ latitude: p.lastLocation!.lat, longitude: p.lastLocation!.lng }}
            title={p.name} description={`${MARKERS[p.markerStatus].label} · ±${p.lastLocation!.accuracyM ?? '?'} m`}
            onPress={() => onSelect?.(p.id)}>
            <View style={[styles.dot, { backgroundColor: MARKERS[p.markerStatus].color }, selectedId === p.id && styles.dotSelected]} />
          </Marker>
        ))}
        {me && (
          <Marker coordinate={{ latitude: me.lat, longitude: me.lng }} title="You" tracksViewChanges={false}>
            <View style={[styles.dot, styles.me]} />
          </Marker>
        )}
      </MapView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderRadius: 14, overflow: 'hidden', marginBottom: 12, backgroundColor: '#0b1220' },
  dot: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: '#fff' },
  dotSelected: { width: 24, height: 24, borderRadius: 12, borderWidth: 3 },
  me: { backgroundColor: '#2563eb', width: 20, height: 20, borderRadius: 10, borderColor: '#bfdbfe', borderWidth: 4 },
});
