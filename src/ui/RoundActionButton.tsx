import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet } from 'react-native';

import { colors, sizes } from '../theme/theme';

type IconName = ComponentProps<typeof MaterialIcons>['name'];

interface RoundActionButtonProps {
  readonly icon: IconName;
  readonly color: string;
  readonly pressedColor: string;
  readonly accessibilityLabel: string;
  readonly onPress: () => void;
  readonly disabled?: boolean;
}

/** The large round call and hang-up buttons. */
export function RoundActionButton({
  icon,
  color,
  pressedColor,
  accessibilityLabel,
  onPress,
  disabled = false,
}: RoundActionButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: disabled ? colors.disabled : pressed ? pressedColor : color },
      ]}
    >
      <MaterialIcons name={icon} size={sizes.actionIcon} color={colors.textOnColor} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: sizes.actionButton,
    height: sizes.actionButton,
    borderRadius: sizes.actionButton / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
