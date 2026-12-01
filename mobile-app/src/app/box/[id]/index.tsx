import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { EventRow } from '../../../components/EventRow';
import { Button, Card, Pill, SectionHeading } from '../../../components/ui';
import { useNow } from '../../../hooks';
import { checkAccess, courseEndsAt } from '../../../lib/accessPolicy';
import {
  Box,
  BoxEvent,
  emergencyUnlock,
  grantTimes,
  isOnline,
  removeBox,
  toAccessPolicy,
  watchBox,
  watchEvents,
} from '../../../lib/boxes';
import { describeDecision, describePolicy, describeStatus, formatDate, formatWhen } from '../../../lib/format';
import { colors } from '../../../theme';

export default function BoxScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [box, setBox] = useState<Box | null | undefined>(undefined);
  const [events, setEvents] = useState<BoxEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const now = useNow(15000);

  useEffect(() => watchBox(id, setBox, () => setError('Couldn’t load this box.')), [id]);
  useEffect(() => watchEvents(id, 5, setEvents, () => {}), [id]);

  if (box === undefined) return <ActivityIndicator style={styles.spinner} color={colors.primary} />;
  if (box === null) {
    return (
      <View style={styles.content}>
        <Text style={styles.body}>{error ?? 'This box is no longer linked to your account.'}</Text>
        <Button title="Back to my boxes" onPress={() => router.dismissTo('/')} />
      </View>
    );
  }

  const status = describeStatus(box.status, now);
  const online = isOnline(box.status, now);
  const policy = toAccessPolicy(box.policy);
  const decision = describeDecision(checkAccess(policy, grantTimes(box.status), now), now);
  const end = policy ? courseEndsAt(policy) : null;
  const lastDose = grantTimes(box.status).sort((a, b) => b - a)[0];
  const unlockPending = !!box.command && box.command.id !== box.status?.lastCommandId;

  const confirmUnlock = () =>
    Alert.alert(
      'Unlock the box now?',
      'Use this in an emergency or when a doctor says so. It doesn’t count as a dose, and it’s recorded in the activity log.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Unlock',
          style: 'destructive',
          onPress: async () => {
            setSending(true);
            try {
              await emergencyUnlock(box.id);
            } catch {
              Alert.alert('Couldn’t send', 'Check your internet connection and try again.');
            } finally {
              setSending(false);
            }
          },
        },
      ],
    );

  const confirmRemove = () =>
    Alert.alert('Unlink this box?', 'The box will go back to showing a code so it can be linked again.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Unlink',
        style: 'destructive',
        onPress: async () => {
          await removeBox(box.id);
          router.dismissTo('/');
        },
      },
    ]);

  return (
    <>
      <Stack.Screen options={{ title: box.name }} />
      <ScrollView contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic">
        <Card>
          <View style={styles.row}>
            <Text style={styles.cardTitle}>Box</Text>
            <Pill text={status.text} tone={status.tone} />
          </View>
          {box.status ? (
            <View style={styles.facts}>
              <Fact label="Bottle" value={box.status.bottlePresent == null ? 'Unknown' : box.status.bottlePresent ? 'Inside' : 'Taken out'} warn={box.status.bottlePresent === false} />
              <Fact label="Last check-in" value={box.status.lastSeen ? formatWhen(box.status.lastSeen.toMillis(), now) : 'Never'} warn={!online} />
              <Fact label="Last dose" value={lastDose ? formatWhen(lastDose, now) : 'None yet'} />
            </View>
          ) : (
            <Text style={styles.body}>The box hasn’t reported in yet. Make sure it’s on and connected to Wi-Fi.</Text>
          )}
        </Card>

        {box.policy ? (
          <Card style={styles.medicineCard}>
            <Text style={styles.eyebrow}>Medicine</Text>
            <Text style={styles.medicine}>{box.policy.medicine.name}</Text>
            <Text style={styles.body}>For: {box.policy.forGroup}</Text>
            {box.policy.dose ? <Text style={styles.body}>Dose: {box.policy.dose}</Text> : null}
            <View style={styles.rules}>
              {describePolicy(box.policy).map((r) => (
                <Text key={r} style={styles.rule}>• {r}</Text>
              ))}
              {end ? <Text style={styles.rule}>• Last day: {formatDate(end - 1)}</Text> : null}
              <Text style={styles.rule}>• Alert if the bottle is out for more than {box.policy.returnMinutes} minutes</Text>
            </View>
            <View style={styles.next}>
              <Text style={styles.nextTitle}>{decision.title}</Text>
              {decision.detail ? <Text style={styles.body}>{decision.detail}</Text> : null}
            </View>
            <View style={styles.buttonRow}>
              <Button
                title="Edit schedule"
                variant="outline"
                style={styles.flex}
                onPress={() => router.push({ pathname: '/box/[id]/schedule', params: { id: box.id } })}
              />
              <Button
                title="Change medicine"
                variant="outline"
                style={styles.flex}
                onPress={() => router.push({ pathname: '/lookup', params: { boxId: box.id } })}
              />
            </View>
          </Card>
        ) : (
          <Card>
            <Text style={styles.cardTitle}>Set up a medicine</Text>
            <Text style={styles.body}>
              Scan the medicine that goes in this box. You’ll check the limits from its label and choose the schedule
              the box enforces. Until then, the button won’t open the box.
            </Text>
            <Button title="Scan the medicine" onPress={() => router.push({ pathname: '/lookup', params: { boxId: box.id } })} />
          </Card>
        )}

        <View style={styles.rowBetween}>
          <SectionHeading>Recent activity</SectionHeading>
          <Pressable onPress={() => router.push({ pathname: '/box/[id]/log', params: { id: box.id } })} hitSlop={10}>
            <Text style={styles.link}>See all</Text>
          </Pressable>
        </View>
        <Card style={styles.eventsCard}>
          {events.length === 0 ? <Text style={styles.body}>Nothing yet.</Text> : null}
          {events.map((e) => (
            <EventRow key={e.id} event={e} now={now} />
          ))}
        </Card>

        <SectionHeading>Emergency</SectionHeading>
        <Card>
          <Text style={styles.body}>Open the box right away, whatever the schedule says.</Text>
          {unlockPending ? (
            <Text style={styles.pending}>
              {online ? 'Unlock sent. Waiting for the box…' : 'Unlock sent. The box will open when it’s back online.'}
            </Text>
          ) : null}
          <Button title="Emergency unlock" variant="danger" onPress={confirmUnlock} busy={sending} />
        </Card>

        <Button title="Unlink this box" variant="link" onPress={confirmRemove} />
      </ScrollView>
    </>
  );
}

function Fact({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <View style={styles.fact}>
      <Text style={styles.factLabel}>{label}</Text>
      <Text style={[styles.factValue, warn && styles.warn]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  spinner: { marginTop: 40 },
  content: { padding: 16, gap: 14, paddingBottom: 40 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginRight: 4 },
  cardTitle: { fontSize: 20, fontWeight: '700', color: colors.text },
  body: { fontSize: 16, lineHeight: 23, color: colors.textMuted },
  facts: { gap: 8 },
  fact: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  factLabel: { fontSize: 16, color: colors.textMuted },
  factValue: { fontSize: 16, fontWeight: '600', color: colors.text },
  warn: { color: colors.caution },
  medicineCard: { borderWidth: 2, borderColor: colors.primary },
  eyebrow: { fontSize: 13, fontWeight: '700', color: colors.primary, textTransform: 'uppercase', letterSpacing: 0.6 },
  medicine: { fontSize: 22, fontWeight: '800', color: colors.text },
  rules: { gap: 4 },
  rule: { fontSize: 16, lineHeight: 22, color: colors.text },
  next: { backgroundColor: colors.primarySoft, borderRadius: 12, padding: 14, gap: 4 },
  nextTitle: { fontSize: 18, fontWeight: '700', color: colors.primary },
  buttonRow: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
  link: { color: colors.primary, fontSize: 15, fontWeight: '600' },
  eventsCard: { gap: 14 },
  pending: { fontSize: 15, color: colors.caution, fontWeight: '600' },
});
