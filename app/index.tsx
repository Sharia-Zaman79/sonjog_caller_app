/**
 * Dial pad. The root route (`sonjog://`).
 *
 * Talks only to useCallService(): it does not know which CallService implementation
 * is running. The registration indicator lives here and only here.
 */
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Redirect, useIsFocused, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useCallService } from '../src/call/CallServiceProvider';
import { canDial } from '../src/call/transitions';
import { checkLocationForCall } from '../src/geo/locationGate';
import { strings } from '../src/i18n/strings';
import { filterDialInput } from '../src/lib/dialInput';
import { ensureCallPermissions } from '../src/lib/permissions';
import { colors, sizes, spacing, typography } from '../src/theme/theme';
import { useCallReadiness } from '../src/lib/callReadiness';
import { useSession } from '../src/session/useSession';
import { DemoPanel } from '../src/ui/DemoPanel';
import { DialKey } from '../src/ui/DialKey';
import { showLocationProblem } from '../src/ui/locationAlert';
import { RegistrationIndicator } from '../src/ui/RegistrationIndicator';
import { RoundActionButton } from '../src/ui/RoundActionButton';

type DialChar = keyof typeof strings.dialPad.keyLabels;

const KEY_ROWS: readonly (readonly DialChar[])[] = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['*', '0', '#'],
];

/** Key diameter for the screen width: as large as fits, between dialKeyMin and dialKey. */
function keySizeFor(screenWidth: number): number {
  const available = screenWidth - spacing.xl * 2 - sizes.dialKeyGapX * 2;
  return Math.max(sizes.dialKeyMin, Math.min(sizes.dialKey, Math.floor(available / 3)));
}

/**
 * The root route: the dial pad when signed in, otherwise sign-in.
 *
 * The check lives here, not in _layout.tsx, so the cold-opened incoming-call route
 * never waits for the session (CLAUDE.md, Navigation). The dial pad mounts only when
 * signed in, so it registers with the PBX only then.
 */
export default function RootRoute() {
  const session = useSession();
  // Reading secure-store takes milliseconds; a blank screen avoids a sign-in flash.
  if (session.status === 'loading') return <View style={styles.screen} />;
  if (session.status === 'signedOut') return <Redirect href="/sign-in" />;
  return <DialPadScreen />;
}

function DialPadScreen() {
  const router = useRouter();
  const callService = useCallService();
  const { registrationState, callState, call, actions } = callService;
  const [number, setNumber] = useState('');
  const keySize = keySizeFor(useWindowDimensions().width);
  /** Phone settings an incoming call depends on; the settings button warns when one is off. */
  const readiness = useCallReadiness();

  // Connect to the PBX when the dial pad first appears. Mount only: if the demo tool
  // later takes the app offline, it stays offline until "Reconnect" is pressed.
  // The dial pad mounts only when signed in (RootRoute), so this runs after sign-in.
  useEffect(() => {
    if (callService.registrationState === 'unregistered') actions.register();
    // Ask for the microphone and notifications now, not when a call arrives (src/lib/permissions.ts).
    // Then read the settings again, so the warning reflects what the user just chose.
    void ensureCallPermissions().then(readiness.refresh);
  }, []); // Mount only, on purpose. See above.

  // Open the call screen when the service reports a new outgoing call, not when the
  // button is pressed: a dial the service refuses must not open an empty call screen.
  // Also for an incoming call already answered on the lock screen: it skips the
  // incoming screen and its ringer.
  const openedCallId = useRef<string | null>(null);
  useEffect(() => {
    if (call === null || callState === 'ended') return;
    if (call.direction !== 'outgoing' && call.answeredInSystemUi !== true) return;
    if (openedCallId.current === call.id) return;
    openedCallId.current = call.id;
    router.push('/call');
  }, [call, callState, router]);

  // App open and registered: the PBX delivers an incoming call straight to the service.
  // Show the incoming screen for it. Only while this screen is focused, so a screen
  // that is already showing (opened from a deep link or the demo tool) is not doubled.
  const isFocused = useIsFocused();
  const openedIncomingId = useRef<string | null>(null);
  useEffect(() => {
    if (!isFocused || call === null || call.direction !== 'incoming' || callState !== 'ringing') return;
    if (call.answeredInSystemUi === true) return; // Already answered; the effect above opens the call.
    if (call.ringsInSystemUi === true) return; // The system's incoming-call UI is already ringing.
    if (openedIncomingId.current === call.id) return;
    openedIncomingId.current = call.id;
    router.push({ pathname: '/incoming', params: { number: call.number } });
  }, [isFocused, call, callState, router]);

  const typeChar = useCallback((c: string) => setNumber((n) => filterDialInput(n + c)), []);
  const typePlus = useCallback(() => typeChar('+'), [typeChar]);
  const deleteLast = () => setNumber((n) => n.slice(0, -1));
  const clearAll = () => setNumber('');

  // Calls work only inside Bangladesh: check the location before dialling
  // (src/geo/locationGate.ts). Usually instant; while it runs, Call is disabled.
  const [checkingLocation, setCheckingLocation] = useState(false);
  const checkingRef = useRef(false);
  const placeCall = useCallback(
    async (target: string) => {
      if (checkingRef.current) return;
      checkingRef.current = true;
      setCheckingLocation(true);
      try {
        const result = await checkLocationForCall();
        if (result.ok) actions.dial(target);
        else showLocationProblem(result.problem, () => void placeCall(target));
      } finally {
        checkingRef.current = false;
        setCheckingLocation(false);
      }
    },
    [actions],
  );

  const isEmpty = number.length === 0;
  const callEnabled = !isEmpty && !checkingLocation && canDial(callService);

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.scroll} bounces={false}>
        <View style={styles.appBar}>
          <Text style={styles.appName} accessibilityRole="header">
            {strings.appName}
          </Text>
          <View style={styles.appBarEnd}>
            <RegistrationIndicator state={registrationState} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                readiness.needsAction ? strings.callSettings.openNeedsAction : strings.callSettings.open
              }
              onPress={() => router.push('/call-settings')}
              style={({ pressed }) => [styles.iconButton, pressed && styles.iconButtonPressed]}
            >
              <MaterialIcons
                name={readiness.needsAction ? 'error' : 'settings'}
                size={sizes.iconButtonIcon}
                color={readiness.needsAction ? colors.statusWarn : colors.textSecondary}
              />
            </Pressable>
          </View>
        </View>

        <View style={styles.main}>
          <View style={styles.display}>
            {isEmpty ? (
              <Text style={styles.placeholder}>{strings.dialPad.placeholder}</Text>
            ) : (
              <Text
                style={styles.number}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={typography.numberDisplayMin.fontSize / typography.numberDisplay.fontSize}
                ellipsizeMode="head"
                accessibilityLiveRegion="polite"
              >
                {number}
              </Text>
            )}
            {checkingLocation && (
              <Text style={styles.checking} accessibilityLiveRegion="polite">
                {strings.location.checking}
              </Text>
            )}
          </View>

          <View style={styles.keypad}>
            {KEY_ROWS.map((row) => (
              <View key={row.join('')} style={styles.keyRow}>
                {row.map((c) => (
                  <DialKey
                    key={c}
                    digit={c}
                    sub={c === '0' ? '+' : undefined}
                    size={keySize}
                    accessibilityLabel={strings.dialPad.keyLabels[c]}
                    accessibilityHint={c === '0' ? strings.dialPad.zeroHint : undefined}
                    onPress={typeChar}
                    onLongPress={c === '0' ? typePlus : undefined}
                  />
                ))}
              </View>
            ))}
          </View>

          <View style={styles.keyRow}>
            <View style={{ width: keySize }} />
            <View style={[styles.actionCell, { width: keySize }]}>
              <RoundActionButton
                icon="call"
                color={colors.callGreen}
                pressedColor={colors.callGreenPressed}
                accessibilityLabel={strings.dialPad.callButton}
                disabled={!callEnabled}
                onPress={() => void placeCall(number)}
              />
            </View>
            <View style={[styles.actionCell, { width: keySize }]}>
              {!isEmpty && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={strings.dialPad.backspace}
                  accessibilityHint={strings.dialPad.backspaceHint}
                  onPress={deleteLast}
                  onLongPress={clearAll}
                  style={({ pressed }) => [styles.backspace, pressed && styles.backspacePressed]}
                >
                  <MaterialIcons name="backspace" size={sizes.secondaryIcon} color={colors.textSecondary} />
                </Pressable>
              )}
            </View>
          </View>
        </View>

        <DemoPanel />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scroll: {
    flexGrow: 1,
  },
  appBar: {
    height: sizes.appBarHeight,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
  },
  appName: {
    ...typography.title,
    color: colors.textPrimary,
  },
  appBarEnd: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    // Pull the icon button's padding to the screen edge, so its icon lines up with the content.
    marginRight: -spacing.md,
  },
  iconButton: {
    width: sizes.iconButton,
    height: sizes.iconButton,
    borderRadius: sizes.iconButton / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconButtonPressed: {
    backgroundColor: colors.surfacePressed,
  },
  main: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xl,
    gap: spacing.xl,
  },
  display: {
    height: sizes.numberDisplayHeight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  number: {
    ...typography.numberDisplay,
    color: colors.textPrimary,
    textAlign: 'center',
    alignSelf: 'stretch',
  },
  placeholder: {
    ...typography.numberPlaceholder,
    color: colors.textMuted,
  },
  checking: {
    ...typography.caption,
    color: colors.textSecondary,
    position: 'absolute',
    bottom: 0,
  },
  keypad: {
    gap: sizes.dialKeyGapY,
  },
  keyRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: sizes.dialKeyGapX,
  },
  actionCell: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  backspace: {
    width: sizes.secondaryButton,
    height: sizes.secondaryButton,
    borderRadius: sizes.secondaryButton / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backspacePressed: {
    backgroundColor: colors.surfacePressed,
  },
});
