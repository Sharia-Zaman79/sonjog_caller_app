import { Stack } from 'expo-router';

/**
 * Root layout. Runs before every route, including routes opened cold from a deep
 * link or a push. Keep it free of sign-in checks, data fetching and app state:
 * anything placed here also runs on the cold-open path.
 */
export default function RootLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
