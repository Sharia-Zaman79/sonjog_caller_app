/**
 * The phone's location, for the Bangladesh-only rule and (later) the per-call location.
 *
 * Foreground only: the app never asks for background location, so Google Play's extra
 * review for it does not apply. Location is read while the app is on screen: at start,
 * before a call, and on Answer.
 *
 * Every screen goes through this file, never through `expo-location` directly.
 */
import * as Location from 'expo-location';

import { createLogger } from '../lib/logger';
import { isInsideBangladesh } from './insideBangladesh';

const log = createLogger('Location');

/** A location reading, reduced to what the app uses. */
export interface PhoneLocation {
  latitude: number;
  longitude: number;
  /** Radius of uncertainty in metres, if the phone reported one. */
  accuracyM: number | null;
  /** When the phone got this reading (ms since epoch). May be minutes old. */
  fixTime: number;
  /** True when Android reports the reading as coming from a mock-location app. */
  mocked: boolean;
}

/** A reading this recent is reused instead of waiting for a new GPS fix. */
export const LOCATION_MAX_AGE_MS = 5 * 60_000;

/** How long to wait for a fresh reading before giving up. */
export const LOCATION_TIMEOUT_MS = 15_000;

let openRequest: Promise<boolean> | null = null;

/**
 * True when the app may read the location, asking the user if they have not decided yet.
 * On Android 12+ the user may choose "approximate"; that is enough to tell the country.
 * A request that is already open is shared, so two callers never show two dialogs.
 */
export function ensureLocationPermission(): Promise<boolean> {
  if (openRequest !== null) return openRequest;
  openRequest = (async () => {
    try {
      const current = await Location.getForegroundPermissionsAsync();
      if (current.granted) return true;
      if (!current.canAskAgain) {
        // Denied twice: Android no longer shows the dialog. Only Settings can change it.
        log.debug('permission denied, cannot ask again');
        return false;
      }
      const result = await Location.requestForegroundPermissionsAsync();
      log.debug('permission', { granted: result.granted, canAskAgain: result.canAskAgain });
      return result.granted;
    } catch (error) {
      log.debug('permission request failed', { error: String(error) });
      return false;
    } finally {
      openRequest = null;
    }
  })();
  return openRequest;
}

/** True when the phone's location setting (GPS / location services) is on. */
export async function isLocationServiceOn(): Promise<boolean> {
  try {
    return await Location.hasServicesEnabledAsync();
  } catch {
    return false;
  }
}

/**
 * The phone's location: a recent cached reading if there is one, otherwise a fresh one.
 * Null when there is no permission, location is off, or no reading arrived in time.
 */
export async function readLocation(): Promise<PhoneLocation | null> {
  try {
    const cached = await Location.getLastKnownPositionAsync({ maxAge: LOCATION_MAX_AGE_MS });
    if (cached !== null) return toPhoneLocation(cached);
    const fresh = await withTimeout(
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      LOCATION_TIMEOUT_MS,
    );
    return fresh === null ? null : toPhoneLocation(fresh);
  } catch (error) {
    log.debug('read failed', { error: String(error) });
    return null;
  }
}

/**
 * Debug builds only: reads the location once and logs whether it is inside Bangladesh,
 * so the check can be watched on a real phone before the app starts enforcing it.
 * Coordinates are rounded to about 1 km in the log.
 */
export async function logLocationCheck(): Promise<void> {
  if (!__DEV__) return;
  const serviceOn = await isLocationServiceOn();
  const location = serviceOn ? await readLocation() : null;
  if (location === null) {
    log.debug('check: no location', { serviceOn });
    return;
  }
  log.debug('check', {
    insideBangladesh: isInsideBangladesh(location.latitude, location.longitude),
    approx: `${location.latitude.toFixed(2)},${location.longitude.toFixed(2)}`,
    accuracyM: location.accuracyM === null ? null : Math.round(location.accuracyM),
    ageS: Math.round((Date.now() - location.fixTime) / 1000),
    mocked: location.mocked,
  });
}

function toPhoneLocation(reading: Location.LocationObject): PhoneLocation {
  return {
    latitude: reading.coords.latitude,
    longitude: reading.coords.longitude,
    accuracyM: reading.coords.accuracy ?? null,
    fixTime: reading.timestamp,
    mocked: reading.mocked === true,
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
