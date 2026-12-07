import { Stack } from 'expo-router';

import { callService, callSimulator } from '../src/call';
import { CallServiceProvider } from '../src/call/CallServiceProvider';

/**
 * Root layout. Runs before every route, including routes opened cold from a deep
 * link or a push. Keep it free of sign-in checks, data fetching and app state:
 * anything placed here also runs on the cold-open path.
 *
 * CallServiceProvider is safe here: it only hands an in-memory object to the tree.
 * It does no network, storage or sign-in work.
 */
export default function RootLayout() {
  return (
    <CallServiceProvider service={callService} simulator={callSimulator}>
      <Stack screenOptions={{ headerShown: false }} />
    </CallServiceProvider>
  );
}
