import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { EventRow } from '../../../components/EventRow';
import { useNow } from '../../../hooks';
import { BoxEvent, clearEvents, watchEvents } from '../../../lib/boxes';
import { colors, radius } from '../../../theme';

export default function Log() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [events, setEvents] = useState<BoxEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const now = useNow();

  useEffect(() => watchEvents(id, 200, setEvents, () => setError('Couldn’t load the activity log.')), [id]);

  const confirmClear = () =>
    Alert.alert('Clear all activity?', 'Every event for this box will be deleted. This can’t be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear all',
        style: 'destructive',
        onPress: async () => {
          setClearing(true);
          try {
            await clearEvents(id);
          } catch {
            Alert.alert('Couldn’t clear', 'Check your internet connection and try again.');
          } finally {
            setClearing(false);
          }
        },
      },
    ]);

  const header = (
    <Stack.Screen
      options={{
        headerRight: () =>
          clearing ? (
            <ActivityIndicator color={colors.primary} />
          ) : events && events.length > 0 ? (
            <Pressable onPress={confirmClear} hitSlop={10} accessibilityRole="button">
              <Text style={styles.clear}>Clear all</Text>
            </Pressable>
          ) : null,
      }}
    />
  );

  if (error) return <Text style={styles.message}>{error}</Text>;
  if (!events) return <ActivityIndicator style={styles.spinner} color={colors.primary} />;

  return (
    <>
      {header}
      <FlatList
        data={events}
        keyExtractor={(e) => e.id}
        contentContainerStyle={styles.list}
        contentInsetAdjustmentBehavior="automatic"
        ListEmptyComponent={<Text style={styles.message}>Nothing has happened yet.</Text>}
        ListFooterComponent={
          events.length >= 200 ? <Text style={styles.message}>Showing the latest 200 events.</Text> : undefined
        }
        renderItem={({ item }) => (
          <View style={styles.row}>
            <EventRow event={item} now={now} />
          </View>
        )}
      />
    </>
  );
}

const styles = StyleSheet.create({
  spinner: { marginTop: 40 },
  list: { padding: 16, gap: 8 },
  row: { backgroundColor: colors.card, borderRadius: radius.card, padding: 14 },
  clear: { color: colors.danger, fontSize: 16, fontWeight: '600' },
  message: { fontSize: 15, color: colors.textMuted, textAlign: 'center', padding: 24 },
});
