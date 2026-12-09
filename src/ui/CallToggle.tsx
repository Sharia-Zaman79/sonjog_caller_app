import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, disabledOpacity, sizes, spacing, typography } from '../theme/theme';

type IconName = ComponentProps<typeof MaterialIcons>['name'];

interface CallToggleProps {
  readonly label: string;
  /** Icon while off, and while on. Different shapes, so the state never depends on colour. */
  readonly iconOff: IconName;
  readonly iconOn: IconName;
  readonly value: boolean;
  readonly onChange: (next: boolean) => void;
  readonly disabled?: boolean;
  /** Read by the screen reader, e.g. why the control is disabled. */
  readonly accessibilityHint?: string;
}

/**
 * A round on/off button for the call screen (mute, speaker).
 *
 * On is a filled dark circle with a white icon; off is a light grey circle with a dark
 * icon. The label stays the same in both states. The button and its label are one
 * touch target, and the screen reader hears "Mute, switch, on/off".
 *
 * Holds no state: `value` comes from the call service.
 */
export function CallToggle({
  label,
  iconOff,
  iconOn,
  value,
  onChange,
  disabled = false,
  accessibilityHint,
}: CallToggleProps) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={() => onChange(!value)}
      style={[styles.container, disabled && styles.disabled]}
    >
      {({ pressed }) => (
        <>
          <View
            style={[
              styles.circle,
              {
                backgroundColor: value
                  ? pressed
                    ? colors.toggleOnPressed
                    : colors.toggleOn
                  : pressed
                    ? colors.toggleOffPressed
                    : colors.toggleOff,
              },
            ]}
          >
            <MaterialIcons
              name={value ? iconOn : iconOff}
              size={sizes.toggleIcon}
              color={value ? colors.textOnColor : colors.textPrimary}
            />
          </View>
          <Text style={styles.label}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    gap: spacing.sm,
    minWidth: sizes.toggleButton + spacing.lg,
  },
  disabled: {
    opacity: disabledOpacity,
  },
  circle: {
    width: sizes.toggleButton,
    height: sizes.toggleButton,
    borderRadius: sizes.toggleButton / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    ...typography.label,
    color: colors.textSecondary,
  },
});
