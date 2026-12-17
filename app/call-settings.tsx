/**
 * Call settings: every phone setting an incoming call depends on, whether it is on,
 * and a button that opens the place to turn it on. Optional ones (Bluetooth) come last.
 *
 * Read again each time the user comes back from Android settings, so a setting just
 * turned on shows as on at once.
 */
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { strings } from '../src/i18n/strings';
import {
  fixReadinessItem,
  OPTIONAL_ITEMS,
  useCallReadiness,
  type ReadinessItem,
  type ReadinessStatus,
} from '../src/lib/callReadiness';
import { colors, radius, sizes, spacing, typography } from '../src/theme/theme';
import { AccountSection } from '../src/ui/AccountSection';

const STATUS_ICON: Record<ReadinessStatus, keyof typeof MaterialIcons.glyphMap> = {
  ok: 'check-circle',
  needsAction: 'error',
  unknown: 'info',
};

const STATUS_COLOR: Record<ReadinessStatus, string> = {
  ok: colors.statusOk,
  needsAction: colors.statusWarn,
  unknown: colors.accent,
};

const STATUS_LABEL: Record<ReadinessStatus, string> = {
  ok: strings.callSettings.statusOk,
  needsAction: strings.callSettings.statusNeedsAction,
  unknown: strings.callSettings.statusUnknown,
};

const XIAOMI_ITEMS: ReadonlySet<ReadinessItem['id']> = new Set(['xiaomiAutostart', 'xiaomiPopups', 'xiaomiBattery']);

export default function CallSettingsScreen() {
  const router = useRouter();
  const { items, refresh } = useCallReadiness();

  const general = items.filter((i) => !XIAOMI_ITEMS.has(i.id) && !OPTIONAL_ITEMS.has(i.id));
  const xiaomi = items.filter((i) => XIAOMI_ITEMS.has(i.id));
  const optional = items.filter((i) => OPTIONAL_ITEMS.has(i.id));

  const fix = (item: ReadinessItem) => () => {
    // A system dialog answered in place does not send the app to the background, so read again here too.
    void fixReadinessItem(item.id).then(refresh);
  };

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <View style={styles.appBar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={strings.callSettings.back}
          onPress={goBack}
          hitSlop={spacing.sm}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
        >
          <MaterialIcons name="arrow-back" size={sizes.iconButtonIcon} color={colors.textPrimary} />
        </Pressable>
        <Text style={styles.title} accessibilityRole="header">
          {strings.callSettings.title}
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.intro}>{strings.callSettings.intro}</Text>

        <View style={styles.list}>
          {general.map((item) => (
            <Row key={item.id} item={item} onFix={fix(item)} />
          ))}
        </View>

        {xiaomi.length > 0 && (
          <>
            <Text style={styles.heading} accessibilityRole="header">
              {strings.callSettings.xiaomiHeading}
            </Text>
            <Text style={styles.intro}>{strings.callSettings.xiaomiIntro}</Text>
            <View style={styles.list}>
              {xiaomi.map((item) => (
                <Row key={item.id} item={item} onFix={fix(item)} />
              ))}
            </View>
          </>
        )}

        {optional.length > 0 && (
          <>
            <Text style={styles.heading} accessibilityRole="header">
              {strings.callSettings.optionalHeading}
            </Text>
            <Text style={styles.intro}>{strings.callSettings.optionalIntro}</Text>
            <View style={styles.list}>
              {optional.map((item) => (
                <Row key={item.id} item={item} onFix={fix(item)} />
              ))}
            </View>
          </>
        )}

        <AccountSection />
      </ScrollView>
    </SafeAreaView>
  );
}

function Row({ item, onFix }: { readonly item: ReadinessItem; readonly onFix: () => void }) {
  const text = strings.callSettings.items[item.id];
  const label = STATUS_LABEL[item.status];
  return (
    <View style={styles.row}>
      <MaterialIcons name={STATUS_ICON[item.status]} size={sizes.statusIcon} color={STATUS_COLOR[item.status]} />
      <View style={styles.rowText} accessible accessibilityLabel={`${text.title}. ${label}. ${text.description}`}>
        <Text style={styles.rowTitle}>{text.title}</Text>
        <Text style={[styles.rowStatus, { color: STATUS_COLOR[item.status] }]}>{label}</Text>
        <Text style={styles.rowDescription}>{text.description}</Text>
      </View>
      {item.status !== 'ok' && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${item.status === 'needsAction' ? strings.callSettings.turnOn : strings.callSettings.openSettings}: ${text.title}`}
          onPress={onFix}
          style={({ pressed }) => [styles.fixButton, pressed && styles.fixButtonPressed]}
        >
          <Text style={styles.fixLabel}>
            {item.status === 'needsAction' ? strings.callSettings.turnOn : strings.callSettings.openSettings}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  appBar: {
    height: sizes.appBarHeight,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  backButton: {
    width: sizes.iconButton,
    height: sizes.iconButton,
    borderRadius: sizes.iconButton / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    backgroundColor: colors.surfacePressed,
  },
  title: {
    ...typography.title,
    color: colors.textPrimary,
  },
  content: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xxl,
    gap: spacing.md,
  },
  intro: {
    ...typography.body,
    color: colors.textSecondary,
  },
  heading: {
    ...typography.label,
    color: colors.textPrimary,
    marginTop: spacing.lg,
  },
  list: {
    gap: spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    ...typography.label,
    color: colors.textPrimary,
  },
  rowStatus: {
    ...typography.caption,
  },
  rowDescription: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: spacing.xs,
  },
  fixButton: {
    minHeight: sizes.pillButtonHeight,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    alignSelf: 'center',
  },
  fixButtonPressed: {
    opacity: 0.8,
  },
  fixLabel: {
    ...typography.label,
    color: colors.textOnColor,
  },
});
