/**
 * TEMPORARY test panel for modules/device-settings: one button per settings screen, and
 * what the module reads. Replaced by the "Call settings" screen in the next step.
 *
 * Debug builds only (`__DEV__`), so it cannot reach a release build.
 */
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  canUseFullScreenIntent,
  getManufacturer,
  isAvailable,
  openSettings,
  type SettingsScreen,
} from '../../modules/device-settings';
import { createLogger } from '../lib/logger';
import { colors, radius, spacing, typography } from '../theme/theme';

const log = createLogger('DeviceSettingsTest');

const SCREENS: readonly SettingsScreen[] = [
  'notifications',
  'fullScreenIntent',
  'xiaomiAutostart',
  'xiaomiOtherPermissions',
  'xiaomiBattery',
  'appDetails',
];

export function DeviceSettingsTestPanel() {
  const [last, setLast] = useState('');
  if (!__DEV__) return null;

  const info = isAvailable
    ? `module OK · ${getManufacturer()} · fullScreen=${String(canUseFullScreenIntent())}`
    : 'module missing (old build?)';

  const open = (screen: SettingsScreen) => () => {
    const exact = openSettings(screen);
    log.debug('open', { screen, exact });
    setLast(`${screen}: ${exact ? 'opened' : 'fell back to app info'}`);
  };

  return (
    <View style={styles.panel}>
      <Text style={styles.title}>Device settings test (temporary)</Text>
      <Text style={styles.info}>{info}</Text>
      {last !== '' && <Text style={styles.info}>{last}</Text>}
      <View style={styles.chips}>
        {SCREENS.map((s) => (
          <Pressable key={s} onPress={open(s)} style={({ pressed }) => [styles.chip, pressed && styles.chipPressed]}>
            <Text style={styles.chipLabel}>{s}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    gap: spacing.sm,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderTopWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.demoSurface,
  },
  title: {
    ...typography.caption,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  info: {
    ...typography.caption,
    color: colors.textSecondary,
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
  chipPressed: {
    backgroundColor: colors.surfacePressed,
  },
  chipLabel: {
    ...typography.caption,
    color: colors.textSecondary,
  },
});
