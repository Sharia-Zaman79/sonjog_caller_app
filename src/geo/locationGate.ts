/**
 * The Bangladesh-only rule for calls: may this phone place or answer a call right now?
 *
 * One function decides, so every way into a call (dial pad, and later contacts, history
 * and Answer) applies the same rule. Screens only show the result.
 *
 * Decisions still open (CLAUDE.md, location task) and the provisional choice here:
 * - No reading in time while location is on: the call is blocked (`noFix`), the user can
 *   retry. Change `noFix` handling here if the decision is to allow the last known place.
 * - Border tolerance: `BORDER_TOLERANCE_M` in insideBangladesh.ts.
 */
import * as Location from 'expo-location';
import { Linking } from 'react-native';

import { createLogger } from '../lib/logger';
import { isInsideBangladesh } from './insideBangladesh';
import {
  ensureLocationPermission,
  isLocationServiceOn,
  readLocation,
  type PhoneLocation,
} from './location';

const log = createLogger('LocationGate');

/** Why a call may not go ahead. Each one has its own message and fix. */
export type LocationProblem =
  /** The user refused the permission; the app may still ask again. */
  | 'permissionDenied'
  /** Refused for good ("don't ask again" or refused twice): only app settings can change it. */
  | 'permissionBlocked'
  /** The phone's location setting is off. */
  | 'serviceOff'
  /** Location is on and allowed, but no reading arrived in time. */
  | 'noFix'
  /** Android reports the reading as coming from a mock-location app. */
  | 'mocked'
  /** The phone is outside Bangladesh. */
  | 'outsideBangladesh';

export type LocationGateResult =
  | { ok: true; location: PhoneLocation }
  | { ok: false; problem: LocationProblem };

/**
 * Checks the location for a call, asking for the permission if the user has not decided.
 * Usually instant (a reading from the last few minutes is reused); at worst it waits
 * `LOCATION_TIMEOUT_MS` for a fresh one.
 */
export async function checkLocationForCall(): Promise<LocationGateResult> {
  const result = await evaluate();
  log.debug('result', result.ok ? { ok: true } : { ok: false, problem: result.problem });
  return result;
}

async function evaluate(): Promise<LocationGateResult> {
  if (!(await ensureLocationPermission())) {
    const { canAskAgain } = await Location.getForegroundPermissionsAsync().catch(() => ({
      canAskAgain: false,
    }));
    return { ok: false, problem: canAskAgain ? 'permissionDenied' : 'permissionBlocked' };
  }
  if (!(await isLocationServiceOn())) return { ok: false, problem: 'serviceOff' };
  const location = await readLocation();
  if (location === null) return { ok: false, problem: 'noFix' };
  if (location.mocked) return { ok: false, problem: 'mocked' };
  if (!isInsideBangladesh(location.latitude, location.longitude)) {
    return { ok: false, problem: 'outsideBangladesh' };
  }
  return { ok: true, location };
}

/**
 * Opens what fixes the problem, if anything can. Returns once the user is back, so the
 * caller may check again. False when there is nothing to open.
 */
export async function fixLocationProblem(problem: LocationProblem): Promise<boolean> {
  try {
    switch (problem) {
      case 'permissionDenied':
        await ensureLocationPermission();
        return true;
      case 'permissionBlocked':
        await Linking.openSettings();
        return true;
      case 'serviceOff':
        // Google's one-tap "turn on location" dialog. Throws if the user says no.
        await Location.enableNetworkProviderAsync();
        return true;
      case 'noFix':
        return true; // Nothing to open; simply try again.
      case 'mocked':
      case 'outsideBangladesh':
        return false;
    }
  } catch (error) {
    log.debug('fix failed or refused', { problem, error: String(error) });
    return false;
  }
}
