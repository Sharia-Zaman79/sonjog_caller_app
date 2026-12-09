import { memo } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import { colors, typography } from '../theme/theme';

interface DialKeyProps {
  /** The character this key types: 0-9, * or #. */
  readonly digit: string;
  /** Small text under the digit. The 0 key shows "+", its long-press character. */
  readonly sub?: string;
  readonly size: number;
  readonly accessibilityLabel: string;
  readonly accessibilityHint?: string;
  readonly onPress: (digit: string) => void;
  readonly onLongPress?: () => void;
}

/**
 * One round key of the dial pad.
 *
 * Press feedback is the darker circle, not `android_ripple`: on a round key Android
 * draws the ripple as a square behind the circle.
 */
function DialKeyComponent({
  digit,
  sub,
  size,
  accessibilityLabel,
  accessibilityHint,
  onPress,
  onLongPress,
}: DialKeyProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      onPress={() => onPress(digit)}
      onLongPress={onLongPress}
      style={({ pressed }) => [
        styles.key,
        { width: size, height: size, borderRadius: size / 2 },
        pressed && styles.pressed,
      ]}
    >
      <Text style={styles.digit}>{digit}</Text>
      {sub !== undefined && <Text style={styles.sub}>{sub}</Text>}
    </Pressable>
  );
}

export const DialKey = memo(DialKeyComponent);

const styles = StyleSheet.create({
  key: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  pressed: {
    backgroundColor: colors.surfacePressed,
  },
  digit: {
    ...typography.keyDigit,
    color: colors.textPrimary,
  },
  sub: {
    ...typography.keySub,
    color: colors.textSecondary,
  },
});
