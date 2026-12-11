import React, { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Stack } from 'expo-router';
import * as NavigationBar from 'expo-navigation-bar';
import { WdkAppProvider } from '@tetherto/wdk-react-native-core';
import { ThemeProvider, useTheme } from '@/theme';
import { wdkConfigs } from '@/wdk/config';
// Generated worklet bundle (produced by `wdk-worklet-bundler generate`).
import wdkBundle from '../../.wdk-bundle/wdk-worklet.bundle.js';
import AutoLockOnBackground from '@/wdk/hooks/AutoLockOnBackground';
import { WdkSessionGate } from '@/wdk/hooks/WdkSessionGate';
import 'react-native-get-random-values';
import { CloudBackupProvider } from '@/wdk/cloud-backup/CloudBackupContext';
import { Toast } from '@/components';
import { AccountDiscovery } from '@/wdk/hooks/AccountDiscovery';
import { useFonts } from 'expo-font';
import { TouchIndicators } from '@/sprout/ui';
import { Fredoka_500Medium, Fredoka_600SemiBold, Fredoka_700Bold } from '@expo-google-fonts/fredoka';
import {
  Manrope_400Regular,
  Manrope_600SemiBold,
  Manrope_700Bold,
  Manrope_800ExtraBold,
} from '@expo-google-fonts/manrope';

// Demo recordings: draw a circle at every tap (see TouchIndicators).
const SHOW_TOUCHES = process.env.EXPO_PUBLIC_SPROUT_SHOW_TOUCHES === '1';

function useEdgeToEdge() {
  const theme = useTheme();
  useEffect(() => {
    (async () => {
      try {
        await NavigationBar.setStyle(theme.mode === 'dark' ? 'light' : 'dark');
      } catch {}
    })();
  }, [theme.mode]);
}

function RootStack() {
  const theme = useTheme();
  useEdgeToEdge();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: theme.colors.bgPrimary },
      }}
    >
      <Stack.Screen name="(onboarding)" />
      <Stack.Screen name="(app)" />
      <Stack.Screen name="unlock" />
      <Stack.Screen name="send" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
      <Stack.Screen name="receive" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
      <Stack.Screen name="deposit" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
      <Stack.Screen name="accounts" />
      <Stack.Screen name="tx" />
      <Stack.Screen name="family" />
      <Stack.Screen name="family-setup" />
    </Stack>
  );
}

export default function RootLayout() {
  // Sprout fonts. Text renders in the system font until these load (no
  // blocking splash), so a slow font load never hides the wallet.
  useFonts({
    Fredoka_500Medium,
    Fredoka_600SemiBold,
    Fredoka_700Bold,
    Manrope_400Regular,
    Manrope_600SemiBold,
    Manrope_700Bold,
    Manrope_800ExtraBold,
  });
  return (
    <WdkAppProvider wdkConfigs={wdkConfigs} bundle={{ bundle: wdkBundle as string }}>
      <AutoLockOnBackground />
        <AccountDiscovery />
        <GestureHandlerRootView style={{ flex: 1 }}>
          <SafeAreaProvider>
            <ThemeProvider>
              <CloudBackupProvider>
                <WdkSessionGate />
                {SHOW_TOUCHES ? (
                  <TouchIndicators>
                    <RootStack />
                  </TouchIndicators>
                ) : (
                  <RootStack />
                )}
                <Toast />
              </CloudBackupProvider>
            </ThemeProvider>
          </SafeAreaProvider>
        </GestureHandlerRootView>
    </WdkAppProvider>
  );
}
