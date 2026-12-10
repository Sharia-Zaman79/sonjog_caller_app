/**
 * Demo tool: scripts what the fake service does next, so every state and end reason
 * can be shown on a real phone.
 *
 * Renders nothing when the simulator is `null` (the real service), so it cannot ship
 * (CLAUDE.md hard rule 13). Visually muted and labelled "not part of the app" on
 * purpose: this screen may be screen-shared with Sonjog.
 *
 * The controls open in a bottom sheet rather than expanding in place, so the dial pad,
 * the typed number and the registration indicator never move or scroll out of view.
 * Every choice closes the sheet, so its effect is visible at once.
 */
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useCallService } from '../call/CallServiceProvider';
import { strings, type DemoOutcome } from '../i18n/strings';
import { colors, radius, spacing, typography } from '../theme/theme';

const OUTCOMES: readonly DemoOutcome[] = [
  'connects',
  'declined',
  'busy',
  'unreachable',
  'noAnswer',
  'notACustomer',
  'networkLost',
  'failed',
];

/** Caller number used by the incoming-call demo actions. */
const DEMO_CALLER = '01700000001';

/** "Push first": how long after the screen opens the call itself arrives, as after a real push. */
const DEMO_ARRIVAL_DELAY_MS = 3_000;

export function DemoPanel() {
  const { simulator, actions, registrationState, call } = useCallService();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState<DemoOutcome>('connects');
  const router = useRouter();
  const arrivalTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (arrivalTimer.current !== null) clearTimeout(arrivalTimer.current);
  }, []);

  // The service uses a scripted outcome for one call only, then forgets it.
  // Reset the selection when that call starts, so the bar never shows a stale choice.
  const callId = call?.id;
  const isOutgoing = call?.direction === 'outgoing';
  useEffect(() => {
    if (callId !== undefined && isOutgoing) setOutcome('connects');
  }, [callId, isOutgoing]);

  if (simulator === null) return null;

  /** Run a demo action, then close the sheet so its effect is visible. */
  const run = (action: () => void) => () => {
    action();
    setOpen(false);
  };

  const choose = (next: DemoOutcome) =>
    run(() => {
      setOutcome(next);
      simulator.setNextOutcome(next === 'connects' ? null : next);
    });

  /** Open the incoming screen the way a push does: from the URL, before any call exists. */
  const openIncomingScreen = () =>
    router.push({ pathname: '/incoming', params: { number: DEMO_CALLER } });

  const incomingNow = () => simulator.simulateIncoming(DEMO_CALLER);

  const incomingPushFirst = () => {
    openIncomingScreen();
    if (arrivalTimer.current !== null) clearTimeout(arrivalTimer.current);
    arrivalTimer.current = setTimeout(() => {
      arrivalTimer.current = null;
      simulator.simulateIncoming(DEMO_CALLER);
    }, DEMO_ARRIVAL_DELAY_MS);
  };

  const isOnline = registrationState !== 'unregistered' && registrationState !== 'failed';

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={strings.demo.open}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.bar, pressed && styles.barPressed]}
      >
        <MaterialIcons name="science" size={16} color={colors.textMuted} />
        <View style={styles.barText}>
          <Text style={styles.barTitle}>{strings.demo.title}</Text>
          {outcome !== 'connects' && (
            <Text style={styles.summary}>{strings.demo.nextCallSummary(strings.demo.outcomes[outcome])}</Text>
          )}
        </View>
        <MaterialIcons name="expand-less" size={20} color={colors.textMuted} />
      </Pressable>

      <Modal
        visible={open}
        transparent
        animationType="slide"
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => setOpen(false)}
      >
        <View style={styles.backdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            accessibilityRole="button"
            accessibilityLabel={strings.demo.close}
            onPress={() => setOpen(false)}
          />
          <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.lg }]}>
            <View style={styles.sheetHeader}>
              <MaterialIcons name="science" size={16} color={colors.textMuted} />
              <Text style={styles.title}>{strings.demo.title}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={strings.demo.close}
                onPress={() => setOpen(false)}
                hitSlop={spacing.md}
              >
                <MaterialIcons name="close" size={20} color={colors.textMuted} />
              </Pressable>
            </View>

            <Text style={styles.heading}>{strings.demo.nextCallHeading}</Text>
            <View style={styles.chips}>
              {OUTCOMES.map((o) => (
                <Chip key={o} label={strings.demo.outcomes[o]} selected={o === outcome} onPress={choose(o)} />
              ))}
            </View>

            <Text style={styles.heading}>{strings.demo.incomingHeading}</Text>
            <View style={styles.chips}>
              <Chip label={strings.demo.incomingNow} onPress={run(incomingNow)} />
              <Chip label={strings.demo.incomingPushFirst} onPress={run(incomingPushFirst)} />
              <Chip label={strings.demo.incomingPushOnly} onPress={run(openIncomingScreen)} />
            </View>

            <Text style={styles.heading}>{strings.demo.registrationHeading}</Text>
            <View style={styles.chips}>
              <Chip label={strings.demo.failNextRegistration} onPress={run(simulator.failNextRegistration)} />
              {isOnline ? (
                <Chip label={strings.demo.goOffline} onPress={run(actions.unregister)} />
              ) : (
                <Chip label={strings.demo.reconnect} onPress={run(actions.register)} />
              )}
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

interface ChipProps {
  readonly label: string;
  readonly onPress: () => void;
  /** Omitted for one-shot actions, which have no selected state. */
  readonly selected?: boolean;
}

function Chip({ label, onPress, selected }: ChipProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={selected === undefined ? undefined : { selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        selected === true && styles.chipSelected,
        pressed && styles.chipPressed,
      ]}
    >
      <Text style={[styles.chipLabel, selected === true && styles.chipLabelSelected]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 48,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.sm,
    borderTopWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.demoSurface,
  },
  barPressed: {
    backgroundColor: colors.surface,
  },
  barText: {
    flex: 1,
  },
  barTitle: {
    ...typography.caption,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  title: {
    ...typography.caption,
    flex: 1,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  summary: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
  },
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: colors.scrim,
  },
  sheet: {
    backgroundColor: colors.demoSurface,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
    gap: spacing.sm,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 48,
  },
  heading: {
    ...typography.caption,
    color: colors.textMuted,
    marginTop: spacing.sm,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  chip: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  chipSelected: {
    borderColor: colors.accent,
    backgroundColor: colors.accentSoft,
  },
  chipPressed: {
    backgroundColor: colors.surfacePressed,
  },
  chipLabel: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  chipLabelSelected: {
    color: colors.textPrimary,
  },
});
