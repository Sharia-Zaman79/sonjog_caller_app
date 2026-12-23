/**
 * Incoming-call screen: `sonjog://incoming?number=<caller>`.
 *
 * This route can open cold, with the app process dead (CLAUDE.md hard rules 7 and 8).
 * Its path is part of the app's public contract: renaming or moving this file changes
 * the deep link.
 *
 * It works from the URL alone. In production a push wakes the app and opens this
 * screen with the caller's number; only then does the app register with the PBX, and
 * only after that does the SIP INVITE arrive. So the screen shows, and rings, before
 * any call exists in the call service. It never assumes one is there: on every render
 * it looks for an incoming call from this number and adopts it when it appears.
 *
 * Phases owned by this screen:
 *
 *   ringing    Ringing. The call may or may not have arrived yet.
 *   answering  Accept was pressed. "Connecting…" until the call arrives and connects,
 *              then this screen is replaced by app/call.tsx.
 *   done       Showing why it ended ("Missed call", "Call declined", …) for
 *              ENDED_DISPLAY_MS, then back to the dial pad.
 *
 * Cases with no call:
 * - No call arrives within ARRIVAL_TIMEOUT_MS while ringing → "Missed call".
 * - Accepted, but no call arrives within ANSWER_WAIT_MS → "Couldn't connect…".
 * - Declined before the call arrived → "Call declined"; a call that arrives during
 *   that message is declined at once. One arriving after the screen has closed is
 *   not caught here: rejecting it by the push's call id belongs to steps 5/6.
 *
 * Once the call exists, the service owns the ring timeout (the PBX's dialplan in
 * production) and ends it as `noAnswer`.
 */
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useCallService } from '../src/call/CallServiceProvider';
import { ringer } from '../src/call/ringer';
import type { Call, CallEndReason } from '../src/call/types';
import { checkLocationForCall } from '../src/geo/locationGate';
import { strings } from '../src/i18n/strings';
import { createLogger } from '../src/lib/logger';
import { filterDialInput } from '../src/lib/dialInput';
import { colors, sizes, spacing, typography } from '../src/theme/theme';
import { KeepScreenOn } from '../src/ui/KeepScreenOn';
import { showLocationProblem } from '../src/ui/locationAlert';
import { RoundActionButton } from '../src/ui/RoundActionButton';
import { ENDED_DISPLAY_MS } from '../src/ui/timings';

const log = createLogger('IncomingScreen');

/**
 * How long to ring while waiting for the call itself to arrive. Matches the 30 s ring
 * timeout: the phone never rings longer than that for a call that never shows up.
 */
const ARRIVAL_TIMEOUT_MS = 30_000;

/** After Accept, how long to wait for the call to arrive before giving up. */
const ANSWER_WAIT_MS = 10_000;

type Phase =
  | { readonly kind: 'ringing' }
  | { readonly kind: 'answering' }
  | { readonly kind: 'done'; readonly message: string };

/** The message for an incoming call that ended before it was answered. */
function endMessage(reason: CallEndReason): string {
  const incoming: Partial<Record<CallEndReason, string>> = strings.incomingEndReason;
  return incoming[reason] ?? strings.endReason[reason];
}

export default function IncomingScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ number?: string | string[] }>();
  const rawNumber = Array.isArray(params.number) ? params.number[0] : params.number;
  const number = filterDialInput(rawNumber ?? '');

  const service = useCallService();
  const { callState, call, registrationState, actions } = service;

  const [phase, setPhase] = useState<Phase>({ kind: 'ringing' });

  /** The service's call, if it is the incoming call from this caller. */
  const ours: Call | null =
    call !== null && call.direction === 'incoming' && call.number === number ? call : null;
  const oursRinging = ours !== null && callState === 'ringing';

  // If another call is already in progress when this screen opens, this one cannot be
  // taken (no call waiting): close without ringing. Decided once, at open.
  const busyAtOpen = useRef(
    callState !== 'idle' && callState !== 'ended' && ours === null,
  ).current;

  /** Set once the call has shown up in the service. From then on the service owns the ring timeout. */
  const arrived = useRef(false);
  if (ours !== null) arrived.current = true;

  /** Set when Decline is pressed before the call arrived. */
  const declinedEarly = useRef(false);

  /** Latest values, for timers that fire after the render that set them. */
  const latest = useRef({ ours, callState, registrationState });
  latest.current = { ours, callState, registrationState };
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  /** Release our ended call, if the service is still holding it. */
  const clearOursIfEnded = useCallback(() => {
    if (latest.current.ours !== null && latest.current.callState === 'ended') actions.clearEndedCall();
  }, [actions]);

  const leaving = useRef(false);
  const leave = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    ringer.stop();
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, [router]);

  const finish = useCallback(
    (message: string) => {
      ringer.stop();
      setPhase({ kind: 'done', message });
    },
    [],
  );

  // On open: log, close if busy, and make sure the app is registered so the call can
  // arrive. In production the push handler will do the registering (step 5).
  useEffect(() => {
    log.debug('opened', { number, callInService: ours !== null, registrationState });
    if (busyAtOpen) {
      log.debug('another call is in progress; closing without ringing');
      leave();
      return;
    }
    if (registrationState === 'unregistered') actions.register();
  }, []); // Mount only, on purpose.

  // The app went off screen and the system's call UI took over the ringing: close, so
  // only one screen rings. Answer or Decline in the system UI handle the call.
  const movedToSystemUi = ours?.ringsInSystemUi === true;
  useEffect(() => {
    if (!movedToSystemUi || phase.kind !== 'ringing') return;
    log.debug('call moved to the system UI; closing');
    leave();
  }, [movedToSystemUi, phase.kind, leave]);

  // Ringing, no call yet: give up after ARRIVAL_TIMEOUT_MS.
  useEffect(() => {
    if (phase.kind !== 'ringing' || arrived.current) return;
    const timer = setTimeout(() => {
      if (arrived.current) return;
      log.debug('no call arrived; showing missed call', {
        registrationState: latest.current.registrationState,
      });
      finish(strings.incoming.missed);
    }, ARRIVAL_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [phase.kind, ours !== null]);

  // Accepted: answer as soon as the call is there, move to the call screen once
  // connected, or give up after ANSWER_WAIT_MS.
  useEffect(() => {
    if (phase.kind !== 'answering') return;
    if (oursRinging) {
      actions.answer();
      return;
    }
    if (ours !== null && callState === 'connected') {
      leaving.current = true;
      router.replace('/call');
      return;
    }
    if (ours !== null) return; // It ended; the effect below shows why.
    const timer = setTimeout(() => {
      log.debug('accepted, but no call arrived');
      finish(strings.incoming.couldNotConnect);
    }, ANSWER_WAIT_MS);
    return () => clearTimeout(timer);
  }, [phase.kind, oursRinging, ours !== null, callState]);

  // The service ended our call before it was answered (timeout, caller gave up,
  // network, or our own decline): show why.
  const endedReason = ours !== null && ours.endReason !== null ? ours.endReason : null;
  useEffect(() => {
    if (endedReason === null || phase.kind === 'done') return;
    finish(endMessage(endedReason));
  }, [endedReason]);

  // Declined before the call arrived: if it arrives while the message is showing,
  // decline it at once so the caller sees "declined".
  useEffect(() => {
    if (declinedEarly.current && oursRinging) {
      log.debug('call arrived after an early decline; declining it');
      actions.decline();
    }
  }, [oursRinging]);

  // Done: show the message, then release the ended call and return to the dial pad.
  useEffect(() => {
    if (phase.kind !== 'done') return;
    const timer = setTimeout(() => {
      clearOursIfEnded();
      leave();
    }, ENDED_DISPLAY_MS);
    return () => clearTimeout(timer);
  }, [phase.kind]);

  // Android back: while ringing or connecting, use the buttons; once done, leave now.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (phase.kind === 'done') {
        clearOursIfEnded();
        leave();
      }
      return true;
    });
    return () => sub.remove();
  }, [phase.kind, clearOursIfEnded, leave]);

  // Calls work only inside Bangladesh: check the location before answering
  // (src/geo/locationGate.ts). The phone keeps ringing while the check runs and while a
  // problem is explained, so the user can fix it and still answer.
  const [checkingLocation, setCheckingLocation] = useState(false);
  const checkingRef = useRef(false);
  const accept = async (): Promise<void> => {
    if (checkingRef.current || phaseRef.current.kind !== 'ringing') return;
    checkingRef.current = true;
    setCheckingLocation(true);
    try {
      const result = await checkLocationForCall();
      // The call may have ended, or been declined, while the location was checked.
      if (phaseRef.current.kind !== 'ringing') return;
      if (!result.ok) {
        showLocationProblem(result.problem, () => void accept());
        return;
      }
    } finally {
      checkingRef.current = false;
      setCheckingLocation(false);
    }
    ringer.stop();
    log.debug('accept', { callInService: ours !== null });
    setPhase({ kind: 'answering' });
  };

  const decline = () => {
    ringer.stop();
    log.debug('decline', { callInService: ours !== null });
    if (oursRinging) {
      actions.decline(); // The service ends it as `declined`; the effect above shows it.
    } else {
      declinedEarly.current = true;
      finish(strings.incoming.declined);
    }
  };

  if (busyAtOpen) return <SafeAreaView style={styles.screen} />;

  const status =
    phase.kind === 'done'
      ? phase.message
      : phase.kind === 'answering'
        ? strings.incoming.answering
        : checkingLocation
          ? strings.location.checking
          : strings.incoming.ringing;

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      {phase.kind !== 'done' && <KeepScreenOn />}
      {phase.kind === 'ringing' && <Ringing />}

      <View style={styles.top}>
        <Text style={styles.kind}>{strings.incoming.kind}</Text>

        <View style={styles.avatar}>
          <MaterialIcons name="person" size={sizes.avatarIcon} color={colors.accent} />
        </View>

        <Text style={styles.number} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
          {number === '' ? strings.incoming.unknownNumber : number}
        </Text>

        <View style={styles.statusArea} accessibilityLiveRegion="polite">
          <Text
            style={[styles.status, phase.kind === 'done' && styles.statusDone]}
            textBreakStrategy="balanced"
          >
            {status}
          </Text>
        </View>
      </View>

      {/*
        Hidden, not removed, so nothing moves when the phase changes.
        collapsable={false}: these views change opacity, and Fabric on Android crashed
        ("addViewAt: … already has a parent") when it had to un-flatten one while the
        screen was being replaced. Keeping them as real views avoids that re-parenting.
      */}
      <View collapsable={false} style={[styles.actions, phase.kind === 'done' && styles.hidden]}>
        <View collapsable={false} style={styles.action}>
          <RoundActionButton
            icon="call-end"
            color={colors.hangUpRed}
            pressedColor={colors.hangUpRedPressed}
            accessibilityLabel={strings.incoming.decline}
            onPress={decline}
          />
          <Text style={styles.actionLabel}>{strings.incoming.decline}</Text>
        </View>
        <View collapsable={false} style={[styles.action, phase.kind !== 'ringing' && styles.hidden]}>
          <RoundActionButton
            icon="call"
            color={colors.callGreen}
            pressedColor={colors.callGreenPressed}
            accessibilityLabel={strings.incoming.accept}
            disabled={checkingLocation}
            onPress={() => void accept()}
          />
          <Text style={styles.actionLabel}>{strings.incoming.accept}</Text>
        </View>
      </View>
    </SafeAreaView>
  );
}

/**
 * Rings while mounted. Rendered only in the ringing phase, so any way of leaving it
 * (accept, decline, timeout, the screen closing) stops the ringtone. The handlers
 * also call `ringer.stop()` directly, so sound stops on the press itself, not a
 * render later.
 */
function Ringing() {
  useEffect(() => {
    ringer.start();
    return () => ringer.stop();
  }, []);
  return null;
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  top: {
    flex: 1,
    alignItems: 'center',
    paddingTop: spacing.xxxl,
    paddingHorizontal: spacing.xl,
  },
  kind: {
    ...typography.label,
    color: colors.textMuted,
  },
  avatar: {
    width: sizes.avatar,
    height: sizes.avatar,
    borderRadius: sizes.avatar / 2,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.xxl,
  },
  number: {
    ...typography.callNumber,
    color: colors.textPrimary,
    marginTop: spacing.xl,
    alignSelf: 'stretch',
    textAlign: 'center',
  },
  statusArea: {
    minHeight: typography.status.lineHeight * 2,
    marginTop: spacing.sm,
    alignItems: 'center',
  },
  status: {
    ...typography.status,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  statusDone: {
    color: colors.textPrimary,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: spacing.xxxl * 2,
    paddingBottom: spacing.xxxl,
  },
  action: {
    alignItems: 'center',
    gap: spacing.sm,
  },
  actionLabel: {
    ...typography.label,
    color: colors.textSecondary,
  },
  hidden: {
    opacity: 0,
    pointerEvents: 'none',
  },
});
