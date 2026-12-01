import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LookupError, searchByName, SearchResult } from '../lib/dailymed';
import { colors, radius } from '../theme';

type Props = {
  onSelect: (setId: string) => void;
  onBack: () => void;
  /** Shown when the user arrived here because a barcode wasn't found. */
  notFoundCode?: string;
};

export function SearchScreen({ onSelect, onBack, notFoundCode }: Props) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const changeQuery = (text: string) => {
    setQuery(text);
    if (text.trim().length < 2) {
      latest.current++; // ignore any search still in flight
      setResults(null);
      setError(null);
      setLoading(false);
    }
  };

  // Search as the user types, waiting for a short pause.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    const id = ++latest.current;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const found = await searchByName(q);
        if (id === latest.current) setResults(found);
      } catch (e) {
        if (id === latest.current) {
          setError(e instanceof LookupError ? e.message : 'Search failed. Please try again.');
        }
      } finally {
        if (id === latest.current) setLoading(false);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [query]);

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <Pressable onPress={onBack} hitSlop={12}>
          <Text style={styles.back}>‹ Back to scanner</Text>
        </Pressable>
        <Text style={styles.title}>Search by name</Text>
        {notFoundCode ? (
          <Text style={styles.note}>
            Barcode {notFoundCode} isn’t linked to a label in the FDA’s data. Search for the product name printed
            on the box instead.
          </Text>
        ) : (
          <Text style={styles.note}>Type the brand or active ingredient printed on the box.</Text>
        )}
        <TextInput
          style={styles.input}
          value={query}
          onChangeText={changeQuery}
          placeholder="e.g. Children’s Tylenol, ibuprofen"
          placeholderTextColor={colors.textMuted}
          autoFocus
          autoCorrect={false}
          returnKeyType="search"
          clearButtonMode="while-editing"
        />
      </View>

      {loading && <ActivityIndicator style={styles.spinner} color={colors.primary} />}
      {error && <Text style={styles.error}>{error}</Text>}

      <FlatList
        data={results ?? []}
        keyExtractor={(r) => r.setId}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          results && !loading && !error ? (
            <Text style={styles.empty}>No labels found. Try a shorter name or the active ingredient.</Text>
          ) : undefined
        }
        ListFooterComponent={
          results && results.length >= 30 ? (
            <Text style={styles.empty}>Showing the first 30 results. Add more of the name to narrow it down.</Text>
          ) : undefined
        }
        renderItem={({ item }) => (
          <Pressable
            style={({ pressed }) => [styles.result, pressed && styles.resultPressed]}
            onPress={() => onSelect(item.setId)}
          >
            <Text style={styles.resultName}>{item.name}</Text>
            {item.ingredients ? <Text style={styles.resultDetail}>{item.ingredients}</Text> : null}
            <Text style={styles.resultMeta}>{[item.form, item.company].filter(Boolean).join(' · ')}</Text>
          </Pressable>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: { padding: 16, gap: 10 },
  back: { fontSize: 16, fontWeight: '600', color: colors.primary },
  title: { fontSize: 28, fontWeight: '800', color: colors.text, marginTop: 4 },
  note: { fontSize: 15, lineHeight: 21, color: colors.textMuted },
  input: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.button,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 17,
    color: colors.text,
  },
  spinner: { marginVertical: 8 },
  error: { color: colors.danger, fontSize: 15, paddingHorizontal: 16 },
  list: { paddingHorizontal: 16, paddingBottom: 32, gap: 10 },
  result: { backgroundColor: colors.card, borderRadius: radius.card, padding: 14, gap: 3 },
  resultPressed: { opacity: 0.6 },
  resultName: { fontSize: 17, fontWeight: '700', color: colors.text },
  resultDetail: { fontSize: 15, color: colors.text },
  resultMeta: { fontSize: 13, color: colors.textMuted },
  empty: { fontSize: 15, lineHeight: 21, color: colors.textMuted, textAlign: 'center', marginTop: 12 },
});
