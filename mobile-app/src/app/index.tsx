import { Link, router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, Card, Pill, SectionHeading } from '../components/ui';
import { useNow } from '../hooks';
import { checkAccess } from '../lib/accessPolicy';
import { Box, grantTimes, toAccessPolicy, watchMyBoxes } from '../lib/boxes';
import { describeDecision, describeStatus } from '../lib/format';
import { addPhoneToBoxes, removePhoneFromBoxes } from '../lib/notifications';
import { useSession } from '../lib/session';
import { colors } from '../theme';

export default function Home() {
  const { user, signOut } = useSession();
  const [boxes, setBoxes] = useState<Box[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const now = useNow();

  // Send each box's alerts to this phone.
  const boxKey = boxes?.map((b) => `${b.id}:${b.notifyTokens.length}`).join(',');
  useEffect(() => {
    if (boxes?.length) addPhoneToBoxes(boxes);
    // Only when the list of boxes (or their phones) changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boxKey]);

  const leave = async () => {
    await removePhoneFromBoxes(boxes?.map((b) => b.id) ?? []);
    await signOut();
  };

  useEffect(
    () =>
      watchMyBoxes(
        (b) => {
          setBoxes(b);
          setError(null);
        },
        () => setError('Couldn’t load your boxes. Check your internet connection.'),
      ),
    [],
  );

  return (
    <>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable onPress={leave} hitSlop={10}>
              <Text style={styles.headerLink}>Sign out</Text>
            </Pressable>
          ),
        }}
      />
      <ScrollView contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic">
        <Text style={styles.signedIn}>Signed in as {user?.email}</Text>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        {boxes === null && !error ? <ActivityIndicator color={colors.primary} style={styles.spinner} /> : null}

        {boxes?.length === 0 && (
          <Card>
            <Text style={styles.cardTitle}>Link your medicine box</Text>
            <Text style={styles.body}>
              Turn on the SafeDose box. It shows a 6-digit code. Enter that code here to control the box from this
              phone.
            </Text>
            <Button title="Link a box" onPress={() => router.push('/add-box')} />
          </Card>
        )}

        {boxes?.map((box) => {
          const status = describeStatus(box.status, now);
          const decision = box.policy
            ? describeDecision(checkAccess(toAccessPolicy(box.policy), grantTimes(box.status), now), now)
            : null;
          return (
            <Link key={box.id} href={`/box/${box.id}`} asChild>
              <Pressable style={({ pressed }) => [styles.boxCard, pressed && styles.pressed]}>
                <View style={styles.boxHeader}>
                  <Text style={styles.cardTitle}>{box.name}</Text>
                  <Pill text={status.text} tone={status.tone} />
                </View>
                {box.policy ? (
                  <>
                    <Text style={styles.medicine}>{box.policy.medicine.name}</Text>
                    <Text style={styles.body}>{decision?.title}</Text>
                  </>
                ) : (
                  <Text style={styles.body}>No medicine set up yet. Tap to choose one.</Text>
                )}
              </Pressable>
            </Link>
          );
        })}

        {boxes && boxes.length > 0 && <Button title="Link another box" variant="outline" onPress={() => router.push('/add-box')} />}

        <SectionHeading>Look something up</SectionHeading>
        <Card>
          <Text style={styles.body}>Scan any over-the-counter medicine to read its official label and dosing limits.</Text>
          <Button title="Scan a medicine" variant="outline" onPress={() => router.push('/lookup')} />
        </Card>

        <Text style={styles.footnote}>SafeDose is a science fair prototype, not a medical device.</Text>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 14, paddingBottom: 40 },
  headerLink: { color: colors.primary, fontSize: 16, fontWeight: '600' },
  signedIn: { fontSize: 14, color: colors.textMuted, marginLeft: 4 },
  error: { fontSize: 15, color: colors.danger },
  spinner: { marginVertical: 24 },
  cardTitle: { fontSize: 20, fontWeight: '700', color: colors.text, flexShrink: 1 },
  body: { fontSize: 16, lineHeight: 23, color: colors.textMuted },
  boxCard: { backgroundColor: colors.card, borderRadius: 16, padding: 18, gap: 6 },
  pressed: { opacity: 0.7 },
  boxHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  medicine: { fontSize: 17, fontWeight: '600', color: colors.text },
  footnote: { fontSize: 13, color: colors.textMuted, textAlign: 'center', marginTop: 8 },
});
