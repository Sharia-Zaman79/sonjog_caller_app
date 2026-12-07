/**
 * App entry point.
 *
 * Kept as our own file (rather than pointing "main" at expo-router/entry directly)
 * so that code which must run outside the React tree — such as push and call
 * event registration — has a place to live before the router starts.
 */
import 'expo-router/entry';
