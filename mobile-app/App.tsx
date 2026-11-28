import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { LabelResult, loadLabel, lookupBarcode, LookupError } from './src/lib/dailymed';
import { ResultScreen } from './src/screens/ResultScreen';
import { ScanScreen } from './src/screens/ScanScreen';
import { SearchScreen } from './src/screens/SearchScreen';
import { colors, radius } from './src/theme';

type State =
  | { screen: 'scan' }
  | { screen: 'search'; notFoundCode?: string }
  | { screen: 'loading'; message: string }
  | { screen: 'result'; result: LabelResult }
  | { screen: 'error'; title: string; message: string; retry: () => void; code?: string };

export default function App() {
  const [state, setState] = useState<State>({ screen: 'scan' });

  const showError = (e: unknown, retry: () => void, code?: string) => {
    const kind = e instanceof LookupError ? e.kind : 'network';
    const title = kind === 'unsupported' ? 'Not a product barcode' : 'Couldn’t load the label';
    const message =
      e instanceof LookupError ? e.message : 'Something went wrong while reading the label. Please try again.';
    setState({ screen: 'error', title, message, retry, code });
  };

  const lookUp = async (code: string) => {
    setState({ screen: 'loading', message: `Barcode ${code}` });
    try {
      setState({ screen: 'result', result: await lookupBarcode(code) });
    } catch (e) {
      // Many barcodes aren't in the FDA's data: go straight to searching by name.
      if (e instanceof LookupError && e.kind === 'not-found') {
        setState({ screen: 'search', notFoundCode: code });
      } else {
        showError(e, () => lookUp(code), code);
      }
    }
  };

  const open = async (setId: string) => {
    setState({ screen: 'loading', message: 'Downloading from DailyMed' });
    try {
      setState({ screen: 'result', result: await loadLabel(setId) });
    } catch (e) {
      showError(e, () => open(setId));
    }
  };

  const scanAgain = () => setState({ screen: 'scan' });
  const search = () => setState({ screen: 'search' });

  return (
    <SafeAreaProvider>
      <StatusBar style={state.screen === 'scan' ? 'light' : 'dark'} />
      {state.screen === 'scan' && <ScanScreen onScanned={lookUp} onSearch={search} />}

      {state.screen === 'search' && (
        <SearchScreen onSelect={open} onBack={scanAgain} notFoundCode={state.notFoundCode} />
      )}

      {state.screen === 'loading' && (
        <SafeAreaView style={styles.status}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.statusTitle}>Finding the official label…</Text>
          <Text style={styles.statusBody}>{state.message}</Text>
        </SafeAreaView>
      )}

      {state.screen === 'result' && <ResultScreen result={state.result} onScanAgain={scanAgain} />}

      {state.screen === 'error' && (
        <SafeAreaView style={styles.status}>
          <Text style={styles.statusTitle}>{state.title}</Text>
          <Text style={styles.statusBody}>{state.message}</Text>
          {state.code ? <Text style={styles.code}>Barcode {state.code}</Text> : null}
          <View style={styles.actions}>
            <Pressable style={styles.button} onPress={state.retry}>
              <Text style={styles.buttonText}>Try again</Text>
            </Pressable>
            <Pressable style={styles.outlineButton} onPress={search}>
              <Text style={styles.outlineButtonText}>Search by name</Text>
            </Pressable>
            <Pressable style={styles.outlineButton} onPress={scanAgain}>
              <Text style={styles.outlineButtonText}>Scan a different barcode</Text>
            </Pressable>
          </View>
        </SafeAreaView>
      )}
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  status: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 12,
  },
  statusTitle: { fontSize: 22, fontWeight: '700', color: colors.text, textAlign: 'center' },
  statusBody: { fontSize: 16, lineHeight: 23, color: colors.textMuted, textAlign: 'center' },
  code: { fontSize: 14, color: colors.textMuted, fontVariant: ['tabular-nums'] },
  actions: { alignSelf: 'stretch', gap: 10, marginTop: 12 },
  button: { backgroundColor: colors.primary, borderRadius: radius.button, paddingVertical: 15, alignItems: 'center' },
  buttonText: { color: colors.primaryText, fontSize: 17, fontWeight: '600' },
  outlineButton: {
    borderWidth: 1.5,
    borderColor: colors.primary,
    borderRadius: radius.button,
    paddingVertical: 14,
    alignItems: 'center',
  },
  outlineButtonText: { color: colors.primary, fontSize: 16, fontWeight: '600' },
});
