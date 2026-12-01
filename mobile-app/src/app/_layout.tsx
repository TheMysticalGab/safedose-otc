import { SplashScreen, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SessionProvider, useSession } from '../lib/session';
import { colors } from '../theme';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <StatusBar style="dark" />
        <Screens />
      </SessionProvider>
    </SafeAreaProvider>
  );
}

function Screens() {
  const { user, isLoading } = useSession();

  // Keep the splash screen up until we know whether a parent is signed in.
  useEffect(() => {
    if (!isLoading) SplashScreen.hide();
  }, [isLoading]);
  if (isLoading) return null;

  return (
    <Stack
      screenOptions={{
        headerTintColor: colors.primary,
        headerTitleStyle: { color: colors.text },
        headerStyle: { backgroundColor: colors.background },
        headerShadowVisible: false,
        headerBackButtonDisplayMode: 'minimal',
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Protected guard={!user}>
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={!!user}>
        <Stack.Screen name="index" options={{ title: 'SafeDose' }} />
        <Stack.Screen name="add-box" options={{ title: 'Link a box', presentation: 'modal' }} />
        <Stack.Screen name="lookup" options={{ headerShown: false, presentation: 'fullScreenModal' }} />
        <Stack.Screen name="box/[id]/index" options={{ title: '' }} />
        <Stack.Screen name="box/[id]/schedule" options={{ title: 'Set the schedule' }} />
        <Stack.Screen name="box/[id]/log" options={{ title: 'Activity' }} />
      </Stack.Protected>
    </Stack>
  );
}
