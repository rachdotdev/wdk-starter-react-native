import React, { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Screen, ScreenHeader, Text } from '@/components';
import { useTheme } from '@/theme';
import { useFamily } from '@/sprout/FamilyProvider';
import { board } from '@/sprout/board';
import { toBaseUnits } from '@/sprout/family';
import { Avatar, RoleBadge } from '@/sprout/ui';

const AMOUNTS = ['5', '10', '20', '50'];

export default function AskForMoney() {
  const theme = useTheme();
  const router = useRouter();
  const { me, refresh } = useFamily();
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const valid = Number(amount) > 0 && reason.trim().length > 0;

  async function send() {
    setSending(true);
    setError(null);
    try {
      await board.ask(toBaseUnits(amount), reason.trim());
      await refresh();
      setSent(true);
      setTimeout(() => router.back(), 1600);
    } catch (e: any) {
      setError(e?.message ?? 'Could not send the request');
    } finally {
      setSending(false);
    }
  }

  if (sent) {
    return (
      <Screen>
        <RoleBadge member={me} />
        <View style={styles.sent}>
          <View style={[styles.check, { backgroundColor: theme.colors.spend }]}>
            <Text style={{ color: 'white', fontSize: 34, fontWeight: '800' }}>✓</Text>
          </View>
          <Text variant="h1" center>Request sent</Text>
          <Text variant="bodyLg" color="textSecondary" center>{amount} USD₮ for {reason.trim()}</Text>
          <View style={styles.parents}>
            <Avatar name="Parent 1" role="parent1" />
            <Avatar name="Parent 2" role="parent2" />
          </View>
          <Text variant="body" color="textSecondary" center>Parent 1 and Parent 2 both need to say yes.</Text>
        </View>
      </Screen>
    );
  }

  return (
    <Screen scroll>
      <ScreenHeader backStyle="circle" onBack={() => router.back()} right={<RoleBadge member={me} />} />
      <Text variant="h1" style={{ marginTop: 8 }}>Ask for money</Text>
      <Text variant="body" color="textSecondary">It comes from the Family Safe once both parents say yes.</Text>

      <View style={[styles.amountBox, { backgroundColor: theme.colors.bgSecondary, borderColor: theme.colors.border }]}>
        <TextInput
          testID="amount-input"
          value={amount}
          onChangeText={(t) => setAmount(t.replace(/[^0-9.]/g, ''))}
          placeholder="0"
          placeholderTextColor={theme.colors.textDisabled}
          keyboardType="decimal-pad"
          style={[styles.amountInput, { color: theme.colors.textPrimary, fontFamily: theme.fonts.display }]}
        />
        <Text variant="h2" color="textSecondary">USD₮</Text>
      </View>
      <View style={styles.chips}>
        {AMOUNTS.map((a) => (
          <Pressable
            key={a}
            onPress={() => setAmount(a)}
            style={[styles.chip, { backgroundColor: amount === a ? theme.colors.brand : theme.colors.brandTint }]}
          >
            <Text variant="button" style={{ color: amount === a ? 'white' : theme.colors.brandPressed }}>{a} USD₮</Text>
          </Pressable>
        ))}
      </View>

      <Text variant="label" style={{ marginTop: 22, marginBottom: 6, fontWeight: '700' }}>What's it for?</Text>
      <TextInput
        testID="reason-input"
        value={reason}
        onChangeText={setReason}
        placeholder="A school trip, a book, a gift…"
        placeholderTextColor={theme.colors.textDisabled}
        maxLength={40}
        style={[styles.reason, { backgroundColor: theme.colors.bgSecondary, borderColor: theme.colors.border, color: theme.colors.textPrimary, fontFamily: theme.fonts.medium }]}
      />

      {error ? <Text color="error" style={{ marginTop: 10 }}>{error}</Text> : null}
      <View style={{ height: 24 }} />
      <Button label="Send request" onPress={send} disabled={!valid} loading={sending} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  amountBox: { marginTop: 22, borderRadius: 24, borderWidth: 1, paddingHorizontal: 20, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
  amountInput: { flex: 1, fontSize: 44, paddingVertical: 0 },
  chips: { flexDirection: 'row', gap: 8, marginTop: 12, flexWrap: 'wrap' },
  chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999 },
  reason: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 14, fontSize: 16 },
  sent: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  check: { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  parents: { flexDirection: 'row', gap: 8, marginVertical: 6 },
});
