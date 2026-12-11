import React from 'react';
import { Stack } from 'expo-router';
import { FamilyProvider } from '@/sprout/FamilyProvider';
import { useTheme } from '@/theme';

export default function FamilyLayout() {
  const theme = useTheme();
  return (
    <FamilyProvider>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.colors.bgPrimary } }} />
    </FamilyProvider>
  );
}
