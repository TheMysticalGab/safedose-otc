import { BarcodeScanningResult, CameraView, useCameraPermissions } from 'expo-camera';
import { useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius } from '../theme';

type Props = { onScanned: (code: string) => void; onSearch: () => void; onClose?: () => void };

export function ScanScreen({ onScanned, onSearch, onClose }: Props) {
  const [permission, requestPermission] = useCameraPermissions();
  const [manual, setManual] = useState(false);
  const [typed, setTyped] = useState('');
  // The camera fires many events per second; only act on the first one.
  const handled = useRef(false);

  const handleScan = ({ data }: BarcodeScanningResult) => {
    if (handled.current) return;
    handled.current = true;
    onScanned(data);
  };

  const submitTyped = () => {
    const digits = typed.replace(/\D/g, '');
    if (digits.length >= 8) onScanned(digits);
  };

  const manualEntry = (
    <View style={styles.manualCard}>
      <Text style={styles.manualLabel}>Barcode number</Text>
      <TextInput
        style={styles.input}
        value={typed}
        onChangeText={setTyped}
        keyboardType="number-pad"
        placeholder="e.g. 300450528018"
        placeholderTextColor={colors.textMuted}
        maxLength={14}
        autoFocus
        returnKeyType="search"
        onSubmitEditing={submitTyped}
      />
      <Pressable
        style={[styles.button, typed.replace(/\D/g, '').length < 8 && styles.buttonDisabled]}
        onPress={submitTyped}
      >
        <Text style={styles.buttonText}>Look up label</Text>
      </Pressable>
    </View>
  );

  // Permission still loading.
  if (!permission) return <View style={styles.fill} />;

  if (!permission.granted) {
    return (
      <SafeAreaView style={[styles.fill, styles.center]}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.permission}>
          <Text style={styles.title}>Scan your medicine</Text>
          <Text style={styles.body}>
            SafeDose uses the camera to read the barcode on an over-the-counter medicine and find its official label.
          </Text>
          {permission.canAskAgain ? (
            <Pressable style={styles.button} onPress={requestPermission}>
              <Text style={styles.buttonText}>Allow camera</Text>
            </Pressable>
          ) : (
            <Pressable style={styles.button} onPress={() => Linking.openSettings()}>
              <Text style={styles.buttonText}>Open Settings to allow camera</Text>
            </Pressable>
          )}
          <Pressable onPress={onSearch} style={styles.linkButton}>
            <Text style={styles.link}>Search by name instead</Text>
          </Pressable>
          <Pressable onPress={() => setManual((m) => !m)} style={styles.linkButton}>
            <Text style={styles.link}>Type the barcode number instead</Text>
          </Pressable>
          {manual && manualEntry}
          {onClose ? (
            <Pressable onPress={onClose} style={styles.linkButton}>
              <Text style={styles.mutedLink}>Cancel</Text>
            </Pressable>
          ) : null}
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.fill}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['upc_a', 'upc_e', 'ean13', 'ean8'] }}
        onBarcodeScanned={manual ? undefined : handleScan}
      />
      <SafeAreaView style={styles.overlay} pointerEvents="box-none">
        <View style={styles.header}>
          {onClose ? (
            <Pressable onPress={onClose} hitSlop={12} style={styles.close} accessibilityRole="button">
              <Text style={styles.closeText}>Cancel</Text>
            </Pressable>
          ) : null}
          <Text style={styles.overlayTitle}>Scan the barcode</Text>
          <Text style={styles.overlayBody}>Line up the barcode on the medicine box or bottle inside the frame.</Text>
        </View>

        {!manual && <View style={styles.frame} />}

        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          {manual ? (
            <>
              {manualEntry}
              <Pressable onPress={() => setManual(false)} style={styles.linkButton}>
                <Text style={styles.overlayLink}>Use the camera instead</Text>
              </Pressable>
            </>
          ) : (
            <View style={styles.ghostRow}>
              <Pressable onPress={onSearch} style={[styles.ghostButton, styles.ghostFlex]}>
                <Text style={styles.ghostButtonText}>Search by name</Text>
              </Pressable>
              <Pressable onPress={() => setManual(true)} style={[styles.ghostButton, styles.ghostFlex]}>
                <Text style={styles.ghostButtonText}>Type the number</Text>
              </Pressable>
            </View>
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#000' },
  center: { justifyContent: 'center', backgroundColor: colors.background },
  permission: { padding: 24, gap: 16 },
  title: { fontSize: 28, fontWeight: '700', color: colors.text },
  body: { fontSize: 17, lineHeight: 24, color: colors.textMuted },
  overlay: { flex: 1, justifyContent: 'space-between', padding: 20 },
  header: { backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: radius.card, padding: 16, gap: 4 },
  overlayTitle: { color: '#fff', fontSize: 22, fontWeight: '700' },
  overlayBody: { color: '#E8EDF1', fontSize: 15, lineHeight: 21 },
  frame: {
    alignSelf: 'center',
    width: '88%',
    aspectRatio: 2.2,
    borderWidth: 3,
    borderColor: '#fff',
    borderRadius: 18,
  },
  button: {
    backgroundColor: colors.primary,
    borderRadius: radius.button,
    paddingVertical: 15,
    alignItems: 'center',
  },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { color: colors.primaryText, fontSize: 17, fontWeight: '600' },
  ghostButton: {
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: radius.button,
    paddingVertical: 15,
    alignItems: 'center',
  },
  ghostButtonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  ghostRow: { flexDirection: 'row', gap: 10 },
  ghostFlex: { flex: 1 },
  linkButton: { paddingVertical: 10, alignItems: 'center' },
  link: { color: colors.primary, fontSize: 16, fontWeight: '600' },
  mutedLink: { color: colors.textMuted, fontSize: 16, fontWeight: '600' },
  close: { alignSelf: 'flex-end', marginBottom: -4 },
  closeText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  overlayLink: { color: '#fff', fontSize: 16, fontWeight: '600' },
  manualCard: { backgroundColor: colors.card, borderRadius: radius.card, padding: 16, gap: 12 },
  manualLabel: { fontSize: 15, fontWeight: '600', color: colors.text },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.button,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 20,
    letterSpacing: 1,
    color: colors.text,
  },
});
