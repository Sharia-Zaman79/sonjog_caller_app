/**
 * Sign-in. Shown whenever there is no session (the dial pad redirects here).
 *
 * Talks only to the session store: it never sees tokens or SIP credentials. The
 * password lives in this screen's state until it is sent, then is dropped; it is
 * never stored or logged.
 *
 * On success the dial pad replaces this screen, so Back does not return here.
 */
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Stack, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isApiError } from '../src/api/ApiClient';
import { useCallService } from '../src/call/CallServiceProvider';
import { strings } from '../src/i18n/strings';
import { createLogger } from '../src/lib/logger';
import { sessionStore } from '../src/session';
import { colors, disabledOpacity, radius, sizes, spacing, typography } from '../src/theme/theme';

const log = createLogger('SignIn');

export default function SignInScreen() {
  const router = useRouter();
  // The demo hint shows only with the fake service, whose backend is fake too.
  const { simulator } = useCallService();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const passwordRef = useRef<TextInput>(null);

  const canSubmit = identifier.trim() !== '' && password !== '' && !busy;

  const submit = async (): Promise<void> => {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      await sessionStore.signIn(identifier.trim(), password);
      setPassword('');
      router.replace('/');
    } catch (e) {
      const kind = isApiError(e) ? e.kind : 'unexpected';
      // The kind and the server's own reason; never the identifier or password.
      log.debug('sign-in failed', { kind, detail: isApiError(e) ? e.message : String(e) });
      setError(strings.signIn.errors[kind]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      {/* Nothing to go back to, and a swipe must not reveal a screen that needs a session. */}
      <Stack.Screen options={{ animation: 'fade', gestureEnabled: false }} />
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        bounces={false}
      >
        <Text style={styles.appName}>{strings.appName}</Text>

        <View style={styles.form}>
          <Text style={styles.title} accessibilityRole="header">
            {strings.signIn.title}
          </Text>
          <Text style={styles.intro}>{strings.signIn.intro}</Text>

          <View style={styles.field}>
            <Text style={styles.label} nativeID="identifierLabel">
              {strings.signIn.identifierLabel}
            </Text>
            <TextInput
              style={styles.input}
              value={identifier}
              onChangeText={setIdentifier}
              accessibilityLabelledBy="identifierLabel"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="username"
              textContentType="username"
              keyboardType="email-address"
              returnKeyType="next"
              editable={!busy}
              onSubmitEditing={() => passwordRef.current?.focus()}
              submitBehavior="submit"
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.label} nativeID="passwordLabel">
              {strings.signIn.passwordLabel}
            </Text>
            <View style={styles.passwordRow}>
              <TextInput
                ref={passwordRef}
                style={[styles.input, styles.passwordInput]}
                value={password}
                onChangeText={setPassword}
                accessibilityLabelledBy="passwordLabel"
                secureTextEntry={!passwordVisible}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="current-password"
                textContentType="password"
                returnKeyType="go"
                editable={!busy}
                onSubmitEditing={() => void submit()}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={passwordVisible ? strings.signIn.hidePassword : strings.signIn.showPassword}
                onPress={() => setPasswordVisible((v) => !v)}
                style={({ pressed }) => [styles.eyeButton, pressed && styles.eyeButtonPressed]}
              >
                <MaterialIcons
                  name={passwordVisible ? 'visibility-off' : 'visibility'}
                  size={sizes.iconButtonIcon}
                  color={colors.textSecondary}
                />
              </Pressable>
            </View>
          </View>

          {error !== null && (
            <View style={styles.errorBox} accessibilityLiveRegion="polite">
              <MaterialIcons name="error" size={sizes.badgeIcon} color={colors.statusError} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          )}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={busy ? strings.signIn.submitting : strings.signIn.submit}
            accessibilityState={{ disabled: !canSubmit, busy }}
            disabled={!canSubmit}
            onPress={() => void submit()}
            style={({ pressed }) => [
              styles.submit,
              pressed && styles.submitPressed,
              !canSubmit && !busy && styles.submitDisabled,
            ]}
          >
            {busy && <ActivityIndicator color={colors.textOnColor} />}
            <Text style={styles.submitText}>{busy ? strings.signIn.submitting : strings.signIn.submit}</Text>
          </Pressable>

          {__DEV__ && simulator !== null && <Text style={styles.demoHint}>{strings.signIn.demoHint}</Text>}
        </View>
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
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xl,
  },
  appName: {
    ...typography.title,
    color: colors.textPrimary,
    height: sizes.appBarHeight,
    textAlignVertical: 'center',
  },
  form: {
    flex: 1,
    justifyContent: 'center',
    gap: spacing.lg,
  },
  title: {
    ...typography.callNumber,
    color: colors.textPrimary,
  },
  intro: {
    ...typography.body,
    color: colors.textSecondary,
  },
  field: {
    gap: spacing.xs,
  },
  label: {
    ...typography.label,
    color: colors.textSecondary,
  },
  input: {
    ...typography.body,
    height: sizes.inputHeight,
    paddingHorizontal: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    color: colors.textPrimary,
    backgroundColor: colors.background,
  },
  passwordRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  passwordInput: {
    flex: 1,
    // Room for the eye button, which sits over the field's right end.
    paddingRight: sizes.iconButton + spacing.xs,
  },
  eyeButton: {
    position: 'absolute',
    right: spacing.xs,
    width: sizes.iconButton,
    height: sizes.iconButton,
    borderRadius: sizes.iconButton / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eyeButtonPressed: {
    backgroundColor: colors.surfacePressed,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  errorText: {
    ...typography.body,
    color: colors.statusError,
    flex: 1,
  },
  submit: {
    height: sizes.primaryButtonHeight,
    borderRadius: radius.sm,
    backgroundColor: colors.accent,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  submitPressed: {
    backgroundColor: colors.accentPressed,
  },
  submitDisabled: {
    opacity: disabledOpacity,
  },
  submitText: {
    ...typography.label,
    fontSize: typography.body.fontSize,
    color: colors.textOnColor,
  },
  demoHint: {
    ...typography.caption,
    color: colors.textMuted,
    textAlign: 'center',
  },
});
