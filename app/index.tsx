import { StatusBar } from 'expo-status-bar';
import { StyleSheet, View } from 'react-native';

/**
 * Home route. Intentionally empty in step 0: this step only proves that the
 * development build installs and launches on a real device.
 */
export default function Home() {
  return (
    <View style={styles.container}>
      <StatusBar style="dark" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
});
