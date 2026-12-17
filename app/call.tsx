/**
 * Call screen: status, timer, mute, speaker and end call. One route for the whole call,
 * so the screen never switches at the moment a call connects. Incoming calls ring on
 * their own cold-openable route (app/incoming.tsx, step 4) and come here once answered.
 *
 * Talks only to useCallService(). Never shows registration state: during a call it is
 * irrelevant, and "Reconnecting…" would make a healthy call look like it is dropping.
 *
 * Mute and speaker only show and change the service's flags. Moving real audio (earpiece
 * versus speaker, microphone on or off) is the service's job and arrives with
 * SipCallService at step 6. Nothing here pretends to route audio.
 */
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { BackHandler, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useCallService } from '../src/call/CallServiceProvider';
import { canSetMuted, canSetSpeaker } from '../src/call/transitions';
import type { Call, CallState } from '../src/call/types';
import { formatDuration, useCallDuration } from '../src/call/useCallDuration';
import { strings } from '../src/i18n/strings';
import { colors, radius, sizes, spacing, typography } from '../src/theme/theme';
import { CallToggle } from '../src/ui/CallToggle';
import { KeepScreenOn } from '../src/ui/KeepScreenOn';
import { RoundActionButton } from '../src/ui/RoundActionButton';
import { ENDED_DISPLAY_MS, HANG_UP_GUARD_MS } from '../src/ui/timings';


export default function CallScreen() {
  const router = useRouter();
  const callService = useCallService();
  const { callState, call, isMuted, isSpeaker, actions } = callService;

  // Remember the last call, so the screen keeps its content while it animates away
  // after the service has already returned to idle.
  const lastCall = useRef<Call | null>(call);
  if (call !== null) lastCall.current = call;
  const shown = lastCall.current;

  const leaving = useRef(false);
  const leave = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, [router]);

  /** Close the screen and release the ended call, so the dial pad starts clean. */
  const finish = useCallback(() => {
    leave();
    actions.clearEndedCall();
  }, [leave, actions]);

  // Opened with no call at all (a stray deep link, a fast refresh): nothing to show.
  useEffect(() => {
    if (callState === 'idle') leave();
  }, [callState, leave]);

  // On end, show the reason for ENDED_DISPLAY_MS, then return to the dial pad.
  // Keyed on the call id, so a new state never restarts the countdown for the same call.
  const endedCallId = callState === 'ended' ? call.id : null;
  useEffect(() => {
    if (endedCallId === null) return;
    const timer = setTimeout(finish, ENDED_DISPLAY_MS);
    return () => clearTimeout(timer);
  }, [endedCallId, finish]);

  // Android back: an active call is ended only with the End call button, so back does
  // nothing (there is no minimised-call banner yet). Once ended, back leaves at once.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (callState === 'idle') return false;
      if (callState === 'ended') finish();
      return true;
    });
    return () => sub.remove();
  }, [callState, finish]);

  // A stray tap just after the screen opens must not end the call: see HANG_UP_GUARD_MS.
  const openedAt = useRef(Date.now());
  const hangUp = useCallback(() => {
    if (Date.now() - openedAt.current < HANG_UP_GUARD_MS) return;
    actions.hangUp();
  }, [actions]);

  const seconds = useCallDuration(
    shown?.connectedAt ?? null,
    shown !== null && shown.endReason !== null ? shown.endedAt : null,
  );

  if (shown === null) return <SafeAreaView style={styles.screen} />;

  const isActive = callState === 'calling' || callState === 'ringing' || callState === 'connected';
  const duration = formatDuration(seconds);

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      {isActive && <KeepScreenOn />}
      <View style={styles.top}>
        <Text style={styles.kind}>{strings.call.kind}</Text>

        <View style={styles.avatar}>
          <MaterialIcons name="person" size={sizes.avatarIcon} color={colors.accent} />
        </View>

        <Text style={styles.number} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
          {shown.number}
        </Text>

        <View style={styles.statusArea} accessibilityLiveRegion="polite">
          {callState === 'connected' ? (
            <Text style={styles.timer} accessibilityLabel={strings.call.durationLabel(duration)}>
              {duration}
            </Text>
          ) : (
            <Text
              style={[styles.status, callState === 'ended' && styles.statusEnded]}
              textBreakStrategy="balanced"
            >
              {statusText(callState, shown, duration)}
            </Text>
          )}
        </View>

        {/* Where the eyes already are (number, timer): muted must be obvious at a glance. */}
        <View accessibilityLiveRegion="polite">
          {isMuted && (
            <View style={styles.mutedBadge}>
              <MaterialIcons name="mic-off" size={sizes.badgeIcon} color={colors.textOnColor} />
              <Text style={styles.mutedBadgeText}>{strings.call.mutedBadge}</Text>
            </View>
          )}
        </View>
      </View>

      {/*
        Hidden, not removed, once the call ends: the layout must not jump.
        collapsable={false}: see app/incoming.tsx; a view whose opacity changes during
        a navigation must stay a real view on Android (Fabric).
      */}
      <View collapsable={false} style={[styles.bottom, !isActive && styles.hidden]}>
        {/* Always shown while active, so nothing moves when the call connects. */}
        <View style={styles.toggles}>
          <CallToggle
            label={strings.call.mute}
            iconOff="mic"
            iconOn="mic-off"
            value={isMuted}
            onChange={actions.setMuted}
            disabled={!canSetMuted(callService)}
            accessibilityHint={canSetMuted(callService) ? undefined : strings.call.muteUnavailableHint}
          />
          <CallToggle
            label={strings.call.speaker}
            iconOff="volume-down"
            iconOn="volume-up"
            value={isSpeaker}
            onChange={actions.setSpeaker}
            disabled={!canSetSpeaker(callService)}
          />
        </View>

        <RoundActionButton
          icon="call-end"
          color={colors.hangUpRed}
          pressedColor={colors.hangUpRedPressed}
          accessibilityLabel={strings.call.hangUp}
          onPress={hangUp}
        />
        <Text style={styles.hangUpLabel}>{strings.call.hangUp}</Text>
      </View>
    </SafeAreaView>
  );
}

/** The words under the number, for every state except connected (which shows the timer). */
function statusText(callState: CallState, call: Call, duration: string): string {
  if (call.endReason !== null) {
    const message = strings.endReason[call.endReason];
    return call.endReason === 'hungUp' && call.connectedAt !== null
      ? strings.endedWithDuration(message, duration)
      : message;
  }
  return callState === 'ringing' ? strings.call.ringing : strings.call.calling;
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
  /** Room for two lines, so a long end reason does not push anything around. */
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
  statusEnded: {
    color: colors.textPrimary,
  },
  timer: {
    ...typography.timer,
    color: colors.textSecondary,
  },
  mutedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.toggleOn,
  },
  mutedBadgeText: {
    ...typography.label,
    color: colors.textOnColor,
  },
  bottom: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingBottom: spacing.xxxl,
  },
  toggles: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: spacing.xxxl,
    marginBottom: spacing.xxl - spacing.sm,
  },
  hidden: {
    opacity: 0,
    pointerEvents: 'none',
  },
  hangUpLabel: {
    ...typography.label,
    color: colors.textSecondary,
  },
});
