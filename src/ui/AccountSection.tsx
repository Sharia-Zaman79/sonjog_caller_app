/**
 * The signed-in account and the Sign out button, at the end of Call settings.
 *
 * Sign-out asks first, because afterwards this phone stops ringing for the account.
 * It needs the internet (the backend must stop the pushes); if that fails, the user
 * stays signed in and sees why.
 *
 * After sign-out every screen above the dial pad is dismissed; the root route then
 * shows sign-in by itself, because the session is gone.
 */
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { signOut } from '../call';
import { strings } from '../i18n/strings';
import { createLogger } from '../lib/logger';
import { useSession } from '../session/useSession';
import { colors, radius, sizes, spacing, typography } from '../theme/theme';

const log = createLogger('AccountSection');
const text = strings.callSettings.account;

export function AccountSection() {
  const router = useRouter();
  const session = useSession();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  if (session.status !== 'signedIn') return null;
  const { device } = session.session;
  const name = device.displayName !== '' ? `${device.displayName} · ${device.didNumber}` : device.didNumber;

  const run = async (): Promise<void> => {
    setBusy(true);
    setFailed(false);
    try {
      await signOut();
      if (router.canDismiss()) router.dismissAll();
      else router.replace('/sign-in');
    } catch (error) {
      log.debug('sign-out failed', { error: String(error) });
      setFailed(true);
      setBusy(false);
    }
  };

  const confirm = (): void => {
    Alert.alert(text.confirmTitle, text.confirmMessage, [
      { text: text.confirmCancel, style: 'cancel' },
      { text: text.confirmSignOut, style: 'destructive', onPress: () => void run() },
    ]);
  };

  return (
    <View style={styles.section}>
      <Text style={styles.heading} accessibilityRole="header">
        {text.heading}
      </Text>
      <View style={styles.card}>
        <Text style={styles.account}>{text.signedInAs(name)}</Text>
        {failed && (
          <Text style={styles.error} accessibilityLiveRegion="polite">
            {text.failed}
          </Text>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={busy ? text.signingOut : text.signOut}
          accessibilityState={{ disabled: busy, busy }}
          disabled={busy}
          onPress={confirm}
          style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
        >
          {busy && <ActivityIndicator color={colors.hangUpRed} />}
          <Text style={styles.buttonText}>{busy ? text.signingOut : text.signOut}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: spacing.md,
  },
  heading: {
    ...typography.label,
    color: colors.textPrimary,
    marginTop: spacing.lg,
  },
  card: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
  },
  account: {
    ...typography.body,
    color: colors.textPrimary,
  },
  error: {
    ...typography.body,
    color: colors.statusError,
  },
  button: {
    minHeight: sizes.pillButtonHeight,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.hangUpRed,
    alignSelf: 'flex-start',
  },
  buttonPressed: {
    backgroundColor: colors.surfacePressed,
  },
  buttonText: {
    ...typography.label,
    color: colors.hangUpRed,
  },
});
