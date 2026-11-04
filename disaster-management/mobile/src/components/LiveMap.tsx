/**
 * Free map for all three roles: Leaflet + OpenStreetMap-based tiles inside a
 * WebView. No API key or billing, and it runs in Expo Go and dev builds alike.
 * Leaflet itself is bundled (no CDN), so zones, people and routes still draw
 * if the tile server is unreachable.
 * Same props as before, so screens are unchanged. Taps on people come back via
 * postMessage.
 */
import { useEffect, useMemo, useRef, useState, type ComponentType, type Ref } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { WebView as RNWebView } from 'react-native-webview';
import type { GeoPoint, Person, Zone } from '../../../shared/types';
import markers from '../../../shared/markers.json';
import { LEAFLET_CSS, LEAFLET_JS } from './leafletAssets.generated';

// react-native-webview's published props type (an iOS & Android & Windows
// intersection) collapses to `never` with this React Native version; declare
// the subset used here instead.
interface WebHandle { injectJavaScript(script: string): void; reload(): void }
interface WebMessage { nativeEvent: { data: string } }
const WebView = RNWebView as unknown as ComponentType<{
  ref?: Ref<WebHandle>;
  source: { html: string; baseUrl?: string };
  originWhitelist?: string[];
  onMessage?: (e: WebMessage) => void;
  javaScriptEnabled?: boolean;
  domStorageEnabled?: boolean;
  setSupportMultipleWindows?: boolean;
  onContentProcessDidTerminate?: () => void;
  style?: ViewStyle;
}>;

const MARKERS = markers as unknown as Record<string, { color: string; label: string }>;
// CARTO Voyager: free OSM basemap that does not require a Referer header.
const TILE_URL = process.env.EXPO_PUBLIC_MAP_TILE_URL || 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png';
const ATTRIBUTION = '&copy; OpenStreetMap contributors &copy; CARTO';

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

const html = `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<style>${LEAFLET_CSS}</style>
<style>html,body,#m{margin:0;height:100%;background:#0b1220}.leaflet-tooltip{font:12px sans-serif}</style>
</head><body><div id="m"></div>
<script>${LEAFLET_JS}</script>
<script>
  var map = L.map('m').setView([13.0827, 80.2707], 10);
  L.tileLayer(${JSON.stringify(TILE_URL)}, { maxZoom: 19, attribution: ${JSON.stringify(ATTRIBUTION)} }).addTo(map);
  var layer = L.layerGroup().addTo(map);
  function post(m) { if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(m)); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  window.render = function (d) {
    layer.clearLayers();
    d.zones.forEach(function (z) {
      var c = z.type === 'danger' ? '#ef4444' : '#22c55e';
      L.polygon(z.ring, { color: c, weight: 2, fillColor: c, fillOpacity: z.type === 'danger' ? 0.18 : 0.3 }).bindTooltip(esc(z.name)).addTo(layer);
    });
    if (d.route && d.route.length > 1) L.polyline(d.route, { color: '#0284c7', weight: 5 }).addTo(layer);
    d.people.forEach(function (p) {
      L.circleMarker(p.at, { radius: p.selected ? 11 : 8, color: '#fff', weight: p.selected ? 3 : 2, fillColor: p.color, fillOpacity: 1 })
        .bindTooltip(esc(p.label)).on('click', function () { post({ type: 'select', id: p.id }); }).addTo(layer);
    });
    if (d.me) L.circleMarker(d.me, { radius: 9, color: '#bfdbfe', weight: 4, fillColor: '#2563eb', fillOpacity: 1 }).bindTooltip('You').addTo(layer);
  };
  window.fit = function (pts) {
    if (!pts.length) return;
    if (pts.length === 1) map.setView(pts[0], 15); else map.fitBounds(pts, { padding: [40, 40], maxZoom: 16 });
  };
  post({ type: 'ready' });
</script></body></html>`;

export function LiveMap({ people, zones, me, route, selectedId, onSelect, fitKey, fitTo, height = 300 }: Props) {
  const ref = useRef<WebHandle>(null);
  const [ready, setReady] = useState(false);

  const data = useMemo(() => ({
    zones: zones.map((z) => ({ name: z.name, type: z.type, ring: z.geometry.coordinates[0].map(([lng, lat]) => [lat, lng]) })),
    people: people.filter((p) => p.lastLocation).map((p) => ({
      id: p.id, at: [p.lastLocation!.lat, p.lastLocation!.lng], color: MARKERS[p.markerStatus].color, selected: p.id === selectedId,
      label: `${p.name} · ${MARKERS[p.markerStatus].label} · ±${p.lastLocation!.accuracyM ?? '?'} m`,
    })),
    me: me ? [me.lat, me.lng] : null,
    route: route ? route.map((p) => [p.lat, p.lng]) : null,
  }), [people, zones, me, route, selectedId]);

  useEffect(() => {
    if (ready) ref.current?.injectJavaScript(`window.render(${JSON.stringify(data)}); true;`);
  }, [ready, data]);

  useEffect(() => {
    const pts = (fitTo || []).filter(Boolean).map((p) => [p.lat, p.lng]);
    if (ready && pts.length) ref.current?.injectJavaScript(`window.fit(${JSON.stringify(pts)}); true;`);
    // Only re-fit when the caller changes fitKey (or once the map is ready).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, fitKey]);

  const onMessage = (e: WebMessage) => {
    try {
      const msg = JSON.parse(e.nativeEvent.data);
      if (msg.type === 'ready') setReady(true);
      else if (msg.type === 'select') onSelect?.(msg.id);
    } catch { /* ignore */ }
  };

  return (
    <View style={[styles.wrap, { height }]}>
      <WebView ref={ref} originWhitelist={['*']} source={{ html, baseUrl: 'https://localhost/' }} onMessage={onMessage}
        javaScriptEnabled domStorageEnabled setSupportMultipleWindows={false} style={styles.web}
        onContentProcessDidTerminate={() => { setReady(false); ref.current?.reload(); }} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderRadius: 14, overflow: 'hidden', marginBottom: 12, backgroundColor: '#0b1220' },
  web: { backgroundColor: '#0b1220' },
});
