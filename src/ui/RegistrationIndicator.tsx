import { StyleSheet, Text, View } from 'react-native';

import type { RegistrationState } from '../call/types';
import { strings } from '../i18n/strings';
import { colors, sizes, spacing, typography } from '../theme/theme';

const DOT_COLOR: Record<RegistrationState, string> = {
  registered: colors.statusOk,
  registering: colors.statusWarn,
  retrying: colors.statusWarn,
  failed: colors.statusError,
  unregistered: colors.statusOff,
};

/**
 * "Can people reach me right now." Dial pad only: never on a call screen, where a
 * registration blip is irrelevant and "Reconnecting…" would make a healthy call look
 * like it is dropping (CLAUDE.md, "Showing registration state").
 *
 * Dot plus word, so the state never depends on seeing colour.
 */
export function RegistrationIndicator({ state }: { readonly state: RegistrationState }) {
  return (
    <View style={styles.row} accessibilityLiveRegion="polite">
      <View style={[styles.dot, { backgroundColor: DOT_COLOR[state] }]} />
      <Text style={styles.label}>{strings.registration[state]}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  dot: {
    width: sizes.statusDot,
    height: sizes.statusDot,
    borderRadius: sizes.statusDot / 2,
  },
  label: {
    ...typography.label,
    color: colors.textSecondary,
  },
});
