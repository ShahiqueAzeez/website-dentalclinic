'use strict';
/** Small geospatial helpers. GeoJSON coordinates are [lng, lat]. */
const R = 6371; // km
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

function haversineKm(a, b) {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function destinationPoint(origin, bearingDeg, distanceKm) {
  const d = distanceKm / R;
  const b = rad(bearingDeg);
  const lat1 = rad(origin.lat);
  const lng1 = rad(origin.lng);
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(b));
  const lng2 = lng1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return { lat: deg(lat2), lng: ((deg(lng2) + 540) % 360) - 180 };
}

/** Closed GeoJSON Polygon approximating a circle. */
function circlePolygon(center, radiusKm, steps = 48) {
  const ring = [];
  for (let i = 0; i < steps; i += 1) {
    const p = destinationPoint(center, (360 / steps) * i, radiusKm);
    ring.push([p.lng, p.lat]);
  }
  ring.push(ring[0]);
  return { type: 'Polygon', coordinates: [ring] };
}

/** Ray casting on the outer ring. */
function pointInPolygon(point, polygon) {
  const ring = polygon.coordinates[0];
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const crosses = (yi > point.lat) !== (yj > point.lat)
      && point.lng < ((xj - xi) * (point.lat - yi)) / (yj - yi) + xi;
    if (crosses) inside = !inside;
  }
  return inside;
}

/** Distance (km) from a point to the polygon boundary; 0 if inside. */
function distanceToPolygonKm(point, polygon) {
  if (pointInPolygon(point, polygon)) return 0;
  // Local equirectangular projection around the point (fine at city/regional scale).
  const kx = 111.32 * Math.cos(rad(point.lat));
  const ky = 110.574;
  const proj = ([lng, lat]) => [(lng - point.lng) * kx, (lat - point.lat) * ky];
  const ring = polygon.coordinates[0].map(proj);
  let best = Infinity;
  for (let i = 0; i < ring.length - 1; i += 1) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[i + 1];
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

function centroid(points) {
  if (!points.length) return null;
  const s = points.reduce((acc, p) => ({ lat: acc.lat + p.lat, lng: acc.lng + p.lng }), { lat: 0, lng: 0 });
  return { lat: s.lat / points.length, lng: s.lng / points.length };
}

/** Google encoded polyline decoder. */
function decodePolyline(str) {
  const points = [];
  let index = 0; let lat = 0; let lng = 0;
  while (index < str.length) {
    for (const axis of ['lat', 'lng']) {
      let result = 0; let shift = 0; let b;
      do { b = str.charCodeAt(index++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      const delta = result & 1 ? ~(result >> 1) : result >> 1;
      if (axis === 'lat') lat += delta; else lng += delta;
    }
    points.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return points;
}

module.exports = { haversineKm, destinationPoint, circlePolygon, pointInPolygon, distanceToPolygonKm, centroid, decodePolyline };
