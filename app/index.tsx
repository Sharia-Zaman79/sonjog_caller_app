/**
 * TEMPORARY test harness for the call layer (step 1). Deleted at step 2.
 *
 * Plain text and plain buttons on purpose: this proves the service works, it is
 * not a design. It talks only to useCallService(); it does not know the fake exists.
 */
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState, type ReactNode } from 'react';
import { Button, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useCallService } from '../src/call/CallServiceProvider';
import type { RemoteEndReason } from '../src/call/types';
import { formatDuration, useCallDuration } from '../src/call/useCallDuration';

const OUTCOMES: readonly RemoteEndReason[] = [
  'busy',
  'unreachable',
  'noAnswer',
  'notACustomer',
  'declined',
  'networkLost',
  'failed',
];

export default function CallHarness() {
  const {
    registrationState,
    callState,
    call,
    isMuted,
    isSpeaker,
    actions,
    simulator,
  } = useCallService();
  const [number, setNumber] = useState('01711000000');
  const [nextOutcome, setNextOutcomeLabel] = useState<RemoteEndReason | null>(null);

  const endedAt = call !== null && call.endReason !== null ? call.endedAt : null;
  const duration = useCallDuration(call?.connectedAt ?? null, endedAt);

  const chooseOutcome = (reason: RemoteEndReason | null) => {
    simulator?.setNextOutcome(reason);
    setNextOutcomeLabel(reason);
  };

  // The fake uses a scripted outcome once, on the next outgoing call that actually starts.
  // Clear the label only then: an ignored Dial (e.g. not registered) must not reset it.
  const callId = call?.id;
  const isOutgoing = call?.direction === 'outgoing';
  useEffect(() => {
    if (callId !== undefined && isOutgoing) setNextOutcomeLabel(null);
  }, [callId, isOutgoing]);

  const dial = () => actions.dial(number);

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>Call layer test harness</Text>

        <Text style={styles.line}>registration: {registrationState}</Text>
        <Text style={styles.line}>call state: {callState}</Text>
        <Text style={styles.line}>number: {call?.number ?? '—'}</Text>
        <Text style={styles.line}>direction: {call?.direction ?? '—'}</Text>
        <Text style={styles.line}>duration: {formatDuration(duration)}</Text>
        <Text style={styles.line}>end reason: {call?.endReason ?? '—'}</Text>
        <Text style={styles.line}>muted: {String(isMuted)}</Text>
        <Text style={styles.line}>speaker: {String(isSpeaker)}</Text>
        <Text style={styles.line}>next dial outcome: {nextOutcome ?? 'connect normally'}</Text>

        <Text style={styles.section}>Registration</Text>
        <Row>
          <Button title="Register" onPress={actions.register} />
          <Button title="Unregister" onPress={actions.unregister} />
        </Row>
        {simulator !== null && (
          <Button title="Fail next registration" onPress={simulator.failNextRegistration} />
        )}

        <Text style={styles.section}>Call</Text>
        <TextInput
          style={styles.input}
          value={number}
          onChangeText={setNumber}
          keyboardType="phone-pad"
          placeholder="Number"
        />
        <Row>
          <Button title="Dial" onPress={dial} />
          {simulator !== null && (
            <Button title="Simulate incoming" onPress={() => simulator.simulateIncoming(number)} />
          )}
        </Row>
        <Row>
          <Button title="Answer" onPress={actions.answer} />
          <Button title="Decline" onPress={actions.decline} />
          <Button title="Hang up" onPress={actions.hangUp} />
        </Row>
        <Row>
          <Button title={isMuted ? 'Unmute' : 'Mute'} onPress={() => actions.setMuted(!isMuted)} />
          <Button
            title={isSpeaker ? 'Speaker off' : 'Speaker on'}
            onPress={() => actions.setSpeaker(!isSpeaker)}
          />
        </Row>
        <Button title="Clear ended call" onPress={actions.clearEndedCall} />

        {simulator !== null && (
          <>
            <Text style={styles.section}>Next dial ends with (simulator)</Text>
            <View style={styles.wrap}>
              <Button title="normal" onPress={() => chooseOutcome(null)} />
              {OUTCOMES.map((reason) => (
                <Button key={reason} title={reason} onPress={() => chooseOutcome(reason)} />
              ))}
            </View>

            <Text style={styles.section}>End current call now (simulator)</Text>
            <View style={styles.wrap}>
              {OUTCOMES.map((reason) => (
                <Button key={reason} title={reason} onPress={() => simulator.simulateEnd(reason)} />
              ))}
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Row({ children }: { children: ReactNode }) {
  return <View style={styles.row}>{children}</View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FFFFFF' },
  content: { padding: 16, gap: 8 },
  title: { fontSize: 18, fontWeight: '600', marginBottom: 8 },
  line: { fontFamily: 'monospace', fontSize: 14 },
  section: { fontSize: 15, fontWeight: '600', marginTop: 16 },
  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  input: {
    borderWidth: 1,
    borderColor: '#999999',
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 16,
  },
});
