import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Field } from '../components/ui';
import { authErrorMessage, useSession } from '../lib/session';
import { colors } from '../theme';

export default function SignIn() {
  const { signIn, signUp, resetPassword } = useSession();
  const [mode, setMode] = useState<'sign-in' | 'sign-up'>('sign-in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  const creating = mode === 'sign-up';

  const submit = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await (creating ? signUp : signIn)(email, password);
      // The layout switches to the home screen when the sign-in lands.
    } catch (e) {
      setMessage({ text: authErrorMessage(e), error: true });
      setBusy(false);
    }
  };

  const forgot = async () => {
    if (!email.trim()) {
      setMessage({ text: 'Type your email above, then tap “Forgot password?” again.', error: true });
      return;
    }
    try {
      await resetPassword(email);
      setMessage({ text: `We sent a link to reset your password to ${email.trim()}.`, error: false });
    } catch (e) {
      setMessage({ text: authErrorMessage(e), error: true });
    }
  };

  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.hero}>
            <Text style={styles.brand}>SafeDose</Text>
            <Text style={styles.title}>{creating ? 'Create a parent account' : 'Welcome back'}</Text>
            <Text style={styles.body}>
              The parent account controls the medicine box: its schedule, emergency unlock and activity.
            </Text>
          </View>

          <Field
            label="Email"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
            placeholder="parent@example.com"
            returnKeyType="next"
          />
          <Field
            label="Password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete={creating ? 'new-password' : 'current-password'}
            textContentType={creating ? 'newPassword' : 'password'}
            placeholder={creating ? 'At least 6 characters' : ''}
            returnKeyType="go"
            onSubmitEditing={submit}
          />

          {message ? <Text style={message.error ? styles.error : styles.info}>{message.text}</Text> : null}

          <Button
            title={creating ? 'Create account' : 'Sign in'}
            onPress={submit}
            busy={busy}
            disabled={!email.trim() || !password}
          />
          {!creating && <Button title="Forgot password?" variant="link" onPress={forgot} />}

          <View style={styles.switch}>
            <Text style={styles.body}>{creating ? 'Already have an account?' : 'New to SafeDose?'}</Text>
            <Button
              title={creating ? 'Sign in' : 'Create an account'}
              variant="link"
              onPress={() => {
                setMode(creating ? 'sign-in' : 'sign-up');
                setMessage(null);
              }}
            />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 24, gap: 16, flexGrow: 1, justifyContent: 'center' },
  hero: { gap: 8, marginBottom: 8 },
  brand: { fontSize: 15, fontWeight: '800', color: colors.primary, textTransform: 'uppercase', letterSpacing: 1 },
  title: { fontSize: 30, fontWeight: '800', color: colors.text },
  body: { fontSize: 16, lineHeight: 23, color: colors.textMuted },
  error: { fontSize: 15, lineHeight: 21, color: colors.danger },
  info: { fontSize: 15, lineHeight: 21, color: colors.primary },
  switch: { alignItems: 'center', marginTop: 8 },
});
