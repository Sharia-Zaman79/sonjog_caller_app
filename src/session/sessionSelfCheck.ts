/**
 * TEMPORARY (login step 3): checks on the phone that a session survives an app reload.
 * Remove in step 4 together with its call in src/call/index.ts.
 *
 * Uses its own store, with FakeApiClient and its own secure-store key, so it never
 * touches the real session or the SIP registration. Works across two reloads:
 *
 *   run 1: nothing stored → fake sign-in, save          "saved; press r"
 *   run 2: restored from secure-store → refresh device, clear   "restored … cleared"
 *   run 3: same as run 1 again
 */
import { FakeApiClient } from '../api/FakeApiClient';
import { isApiError } from '../api/ApiClient';
import { createLogger } from '../lib/logger';
import { SessionStore } from './SessionStore';

const log = createLogger('SessionSelfCheck');

export async function runSessionSelfCheck(): Promise<void> {
  const store = new SessionStore(new FakeApiClient(), 'sonjog.selfCheck.session');
  try {
    await store.load();
    const loaded = store.getSnapshot();
    if (loaded.status === 'signedIn') {
      const { session } = loaded;
      await store.refreshDevice();
      const refreshed = store.getSnapshot();
      await store.clear();
      log.debug('run 2: restored after reload, then cleared', {
        did: session.device.didNumber,
        hasSipPassword: session.device.sip.password !== '',
        refreshedDevice: refreshed.status === 'signedIn' && refreshed.session.deviceFetchedAt > session.deviceFetchedAt,
        afterClear: store.getSnapshot().status,
      });
      return;
    }

    let wrongPassword = 'none';
    try {
      await store.signIn('09600000000', 'wrong');
    } catch (error) {
      wrongPassword = isApiError(error) ? error.kind : String(error);
    }
    const afterWrong = store.getSnapshot().status;
    await store.signIn('09600000000', 'demo1234');
    log.debug('run 1: saved; press r in Metro to check it is restored', {
      wrongPassword,
      afterWrong,
      afterSignIn: store.getSnapshot().status,
    });
  } catch (error) {
    log.debug('failed', isApiError(error) ? { kind: error.kind, detail: error.message } : { error: String(error) });
  }
}
