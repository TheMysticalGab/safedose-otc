import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text } from 'react-native';
import { Button, Field } from '../components/ui';
import { linkBox, PairingError } from '../lib/boxes';
import { colors } from '../theme';

export default function AddBox() {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const digits = code.replace(/\D/g, '');

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const id = await linkBox(digits, name);
      router.dismissTo(`/box/${id}`);
    } catch (e) {
      setError(
        e instanceof PairingError
          ? e.message
          : 'Couldn’t link the box. Check the code and your internet connection, then try again.',
      );
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.body}>
          Turn on the box and connect it to Wi-Fi. When it isn’t linked to anyone, it shows a 6-digit code on its
          screen.
        </Text>
        <Field
          label="Code on the box"
          value={code}
          onChangeText={setCode}
          keyboardType="number-pad"
          maxLength={6}
          placeholder="123456"
          autoFocus
          style={styles.code}
        />
        <Field
          label="Name for this box"
          value={name}
          onChangeText={setName}
          placeholder="e.g. Kitchen box"
          returnKeyType="done"
          onSubmitEditing={() => digits.length === 6 && submit()}
        />
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <Button title="Link box" onPress={submit} busy={busy} disabled={digits.length !== 6} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, gap: 18 },
  body: { fontSize: 16, lineHeight: 23, color: colors.textMuted },
  code: { fontSize: 28, letterSpacing: 8, fontVariant: ['tabular-nums'], textAlign: 'center' },
  error: { fontSize: 15, lineHeight: 21, color: colors.danger },
});
