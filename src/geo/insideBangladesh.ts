/**
 * Is a location inside Bangladesh? Pure and offline: no network, no Google, no app state.
 *
 * The ring in `bangladeshBoundary.ts` follows the land border with India and Myanmar, the
 * Naf river's west bank, and a line out at sea, so rivers, chars, islands (Saint Martin's
 * included) and coastal waters all count as inside. See
 * tools/geo/build-bangladesh-boundary.mjs for how it is made.
 *
 * Near the border, GPS error and the boundary data's own error (a few hundred metres) could
 * shut out someone who is really inside, so a point within `toleranceM` of the ring also
 * counts as inside.
 */

import { BANGLADESH_BBOX, BANGLADESH_RING } from './bangladeshBoundary';

/**
 * How far outside the boundary still counts as inside, in metres.
 * PROVISIONAL: the border tolerance is still to be decided (proposal 1–2 km). Do not go
 * above about 1500 m: at Teknaf the Naf river, and so Myanmar's bank, is only about
 * 1.6 km from the line.
 */
export const BORDER_TOLERANCE_M = 1_000;

const METRES_PER_DEGREE_LAT = 110_540;
const METRES_PER_DEGREE_LNG_AT_EQUATOR = 111_320;

export function isInsideBangladesh(
  latitude: number,
  longitude: number,
  toleranceM: number = BORDER_TOLERANCE_M,
): boolean {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return false;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return false;
  const tolerance = Math.max(0, toleranceM);

  // Quick reject: far outside the bounding box (most of the world).
  const [minLng, minLat, maxLng, maxLat] = BANGLADESH_BBOX;
  const metresPerDegreeLng = METRES_PER_DEGREE_LNG_AT_EQUATOR * Math.cos((latitude * Math.PI) / 180);
  const padLat = tolerance / METRES_PER_DEGREE_LAT;
  const padLng = tolerance / metresPerDegreeLng;
  if (
    latitude < minLat - padLat ||
    latitude > maxLat + padLat ||
    longitude < minLng - padLng ||
    longitude > maxLng + padLng
  ) {
    return false;
  }

  if (insideRing(latitude, longitude)) return true;
  return tolerance > 0 && distanceToRingM(latitude, longitude, metresPerDegreeLng) <= tolerance;
}

/** Even-odd ray casting against the closed ring. */
function insideRing(lat: number, lng: number): boolean {
  const ring = BANGLADESH_RING;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * Shortest distance from the point to the ring, in metres. Uses a flat projection around
 * the point, which is accurate enough over the few kilometres that matter here.
 */
function distanceToRingM(lat: number, lng: number, metresPerDegreeLng: number): number {
  const ring = BANGLADESH_RING;
  let best = Infinity;
  for (let i = 1; i < ring.length; i++) {
    const [ax, ay] = ring[i - 1];
    const [bx, by] = ring[i];
    const px = (lng - ax) * metresPerDegreeLng;
    const py = (lat - ay) * METRES_PER_DEGREE_LAT;
    const vx = (bx - ax) * metresPerDegreeLng;
    const vy = (by - ay) * METRES_PER_DEGREE_LAT;
    const lengthSquared = vx * vx + vy * vy;
    const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, (px * vx + py * vy) / lengthSquared));
    const d = Math.hypot(px - t * vx, py - t * vy);
    if (d < best) best = d;
  }
  return best;
}
