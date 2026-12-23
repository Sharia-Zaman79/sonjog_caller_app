/**
 * Shows why a call cannot go ahead under the Bangladesh-only rule, with the button that
 * fixes it. `onRetry` runs after a fix that the app can see finish (a permission
 * answered, location turned on, "Try again"), so the user does not have to tap Call
 * again. After "Open settings" the user comes back and taps Call themselves.
 */
import { Alert } from 'react-native';

import { fixLocationProblem, type LocationProblem } from '../geo/locationGate';
import { strings } from '../i18n/strings';

/** Fixes whose end the app sees; after these the call is retried automatically. */
const RETRY_AFTER_FIX: ReadonlySet<LocationProblem> = new Set(['permissionDenied', 'serviceOff', 'noFix']);

export function showLocationProblem(problem: LocationProblem, onRetry: () => void): void {
  const text = strings.location.problems[problem];
  const action = text.action;
  if (action === null) {
    Alert.alert(text.title, text.message, [{ text: strings.location.ok }]);
    return;
  }
  Alert.alert(text.title, text.message, [
    { text: strings.location.cancel, style: 'cancel' },
    {
      text: action,
      onPress: () => {
        void fixLocationProblem(problem).then((fixed) => {
          if (fixed && RETRY_AFTER_FIX.has(problem)) onRetry();
        });
      },
    },
  ]);
}
