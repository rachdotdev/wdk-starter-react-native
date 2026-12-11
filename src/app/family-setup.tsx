import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Screen, Text } from '@/components';
import { useTheme } from '@/theme';
import { useWalletActions } from '@/wdk/hooks/useWalletActions';
import { DEMO_SEEDS, FAMILY, type Role } from '@/sprout/family';
import { Avatar } from '@/sprout/ui';

/**
 * Demo only: "Who's using this phone?". One tap restores that person's demo wallet, so three simulators
 * become Parent 1, Parent 2 and Child without typing recovery phrases. Shown only when the demo seeds are
 * set (see `src/sprout/family.ts`).
 */
export default function FamilySetup() {
  const theme = useTheme();
  const router = useRouter();
  const { importWallet } = useWalletActions();
  const [busy, setBusy] = useState<Role | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function choose(role: Role) {
    const seed = DEMO_SEEDS[role];
    if (!seed) return;
    setBusy(role);
    setError(null);
    try {
      await importWallet(seed);
      router.replace('/family');
    } catch (e: any) {
      setError(e?.message ?? 'Setup failed');
      setBusy(null);
    }
  }

  return (
    <Screen>
      <Text variant="h1" style={{ marginTop: 24 }}>Who's using this phone?</Text>
      <Text variant="body" color="textSecondary" style={{ marginBottom: 20 }}>Sprout demo · each phone holds one family member's own wallet.</Text>
      {FAMILY.members.map((m) => (
        <Pressable
          key={m.role}
          testID={`setup-${m.role}`}
          onPress={() => choose(m.role)}
          disabled={!!busy}
          style={({ pressed }) => [styles.option, { backgroundColor: pressed ? theme.colors.brandTint : theme.colors.bgSecondary, borderColor: theme.colors.border }]}
        >
          <Avatar name={m.role === 'child' ? m.name : m.label} role={m.role} size={44} />
          <View style={{ flex: 1 }}>
            <Text variant="tokenName">{m.label}</Text>
            <Text variant="small" color="textSecondary">{m.role === 'child' ? `${m.name} · asks for money` : 'Owner of the Family Safe'}</Text>
          </View>
          <Text variant="label" color="brand">{busy === m.role ? 'Setting up…' : '›'}</Text>
        </Pressable>
      ))}
      {error ? <Text color="error">{error}</Text> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  option: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 20, borderWidth: 1, marginBottom: 12 },
});
