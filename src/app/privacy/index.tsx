import React, { useCallback, useEffect, useState } from 'react';
import { View, Pressable, ActivityIndicator, Linking } from 'react-native';
import { useRouter } from 'expo-router';
import { ShieldCheck, Globe, ExternalLink, RefreshCw, Info } from 'lucide-react-native';
import { Screen, ScreenHeader, Text, Card, Button, Pill, LoadingState, ErrorState, EmptyState } from '@/components';
import { useTheme } from '@/theme';
import { useResponsive } from '@/theme/responsive';
import {
  isPrivacyConfigured,
  fetchPrivacyBalances,
  shield,
  payPrivately,
  withdraw,
  shortAddress,
  shortAmount,
  type PrivacyBalances,
  type PrivacyTx,
} from '@/privacy/client';

type Action = 'shield' | 'pay' | 'withdraw';
type Done = { action: Action; label: string; tx: PrivacyTx };

const MEMO = 'Invoice 42';

/**
 * Private payments with Bermuda on Plasma testnet — the flow from the
 * "Privacy in WDK" article: shield into your own shielded account, pay a
 * designer privately with an encrypted memo, and let the designer withdraw
 * to a fresh public address.
 *
 * Bermuda's prover can't load in the app's WDK worklet bundle yet, so the
 * shielded side runs in privacy/server (testnet seed, proofs, notes). This
 * screen only shows balances and asks the server to act.
 */
export default function Privacy() {
  const router = useRouter();
  const theme = useTheme();
  const { moderateScale } = useResponsive();

  const [data, setData] = useState<PrivacyBalances | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<Action | null>(null);
  const [busy, setBusy] = useState<Action | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [done, setDone] = useState<Done[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await fetchPrivacyBalances());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load balances');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isPrivacyConfigured) load();
  }, [load]);

  const header = <ScreenHeader title="Private payments" onBack={() => router.back()} />;

  if (!isPrivacyConfigured) {
    return (
      <Screen>
        {header}
        <EmptyState
          title="The privacy demo isn't set up"
          message="Start privacy/server and set EXPO_PUBLIC_PRIVACY_SERVER_URL to it."
        />
      </Screen>
    );
  }
  if (!data && loading) {
    return (
      <Screen>
        {header}
        <LoadingState message="Reading public and shielded balances…" />
      </Screen>
    );
  }
  if (!data) {
    return (
      <Screen>
        {header}
        <ErrorState message={error ?? 'No balances yet'} onRetry={load} />
      </Screen>
    );
  }

  const sym = data.token.symbol; // what gets shielded: USD₮0 or XPL
  const shieldedSym = data.token.shieldedSymbol; // what the pool holds: USD₮0 or WXPL
  const { amounts } = data;

  const steps: Record<Action, { title: string; button: string; confirm: string; busy: string }> = {
    shield: {
      title: '1. Shield',
      button: `Shield ${amounts.shield} ${sym}`,
      confirm: `Move ${amounts.shield} ${sym} from your public account into your shielded account. The deposit is public; what you do with it afterwards is not.`,
      busy: 'Shielding: generating a zero-knowledge proof…',
    },
    pay: {
      title: '2. Pay privately',
      button: `Pay ${amounts.pay} ${shieldedSym} privately`,
      confirm: `Send ${amounts.pay} ${shieldedSym} to the designer's shielded account with the memo "${MEMO}". Sender, recipient, amount and memo stay private.`,
      busy: 'Paying privately: generating a zero-knowledge proof…',
    },
    withdraw: {
      title: '3. Withdraw',
      button: `Withdraw ${amounts.withdraw} ${shieldedSym}`,
      confirm: `The designer withdraws ${amounts.withdraw} ${shieldedSym} to a fresh public address (${shortAddress(data.fresh.address)}) that has never been used.`,
      busy: 'Withdrawing: generating a zero-knowledge proof…',
    },
  };

  const run = async (action: Action) => {
    setConfirming(null);
    setActionError(null);
    setBusy(action);
    try {
      const tx =
        action === 'shield' ? await shield(amounts.shield)
        : action === 'pay' ? await payPrivately(amounts.pay, MEMO)
        : await withdraw(amounts.withdraw);
      setDone((d) => [{ action, label: steps[action].button, tx }, ...d]);
      await load();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'The transaction failed');
    } finally {
      setBusy(null);
    }
  };

  const iconSize = moderateScale(18);

  return (
    <Screen scroll>
      {header}

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <Pill label="Plasma testnet · demo" active />
        <Pressable onPress={load} hitSlop={10} disabled={loading || !!busy}>
          {loading ? <ActivityIndicator color={theme.colors.textSecondary} /> : <RefreshCw size={iconSize} color={theme.colors.textSecondary} />}
        </Pressable>
      </View>

      {/* Public: anyone can see this account and its balances. */}
      <Card style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Globe size={iconSize} color={theme.colors.textSecondary} />
          <Text variant="tokenName" style={{ flex: 1 }}>Public</Text>
          <Text variant="mono" mono color="textSecondary">{shortAddress(data.public.address)}</Text>
        </View>
        <Row label="USD₮0" value={shortAmount(data.public.usdt0.formatted)} />
        <Row label="XPL" value={shortAmount(data.public.xpl.formatted)} />
      </Card>

      {/* Shielded: only the holder of the viewing key sees these. */}
      <Card style={{ gap: 6, marginTop: 10, borderColor: theme.colors.brand, backgroundColor: theme.colors.brandTint }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <ShieldCheck size={iconSize} color={theme.colors.brand} />
          <Text variant="tokenName" style={{ flex: 1 }}>Shielded</Text>
          <Text variant="mono" mono color="textSecondary">{shortAddress(data.you.address)}</Text>
        </View>
        <Row label={`You · ${shieldedSym}`} value={shortAmount(data.you.balance.formatted)} strong />
        <Row label={`Designer · ${shieldedSym}`} value={shortAmount(data.designer.balance.formatted)} />
        <Row label={`Fresh public address · ${shieldedSym}`} value={shortAmount(data.fresh.balance.formatted)} />
      </Card>

      {/* Steps */}
      <Text variant="label" style={{ fontWeight: 'bold', marginTop: 20, marginBottom: 2 }}>Try it</Text>
      {(['shield', 'pay', 'withdraw'] as Action[]).map((action) => (
        <View key={action} style={{ marginTop: 6 }}>
          {confirming === action ? (
            <Card style={{ gap: 4 }}>
              <Text variant="tokenName">{steps[action].title}</Text>
              <Text variant="body" color="textSecondary">{steps[action].confirm}</Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Button label="Cancel" variant="secondary" onPress={() => setConfirming(null)} />
                </View>
                <View style={{ flex: 1 }}>
                  <Button label="Confirm" onPress={() => run(action)} />
                </View>
              </View>
            </Card>
          ) : busy === action ? (
            <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <ActivityIndicator color={theme.colors.brand} />
              <Text variant="body" style={{ flex: 1 }}>{steps[action].busy}</Text>
            </Card>
          ) : (
            <Button
              label={steps[action].button}
              variant={action === 'shield' ? 'primary' : 'tinted'}
              disabled={!!busy || (confirming !== null && confirming !== action)}
              onPress={() => {
                setActionError(null);
                setConfirming(action);
              }}
            />
          )}
        </View>
      ))}

      {actionError ? (
        <Card style={{ marginTop: 12, borderColor: theme.colors.error }}>
          <Text variant="small" color="error">{actionError}</Text>
        </Card>
      ) : null}

      {done.length > 0 && (
        <>
          <Text variant="label" style={{ fontWeight: 'bold', marginTop: 20, marginBottom: 6 }}>Transactions</Text>
          {done.map(({ label, tx }) => (
            <Pressable key={tx.hash} onPress={() => Linking.openURL(tx.explorerUrl)}>
              <Card style={{ marginBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text variant="body">{label}</Text>
                  <Text variant="small" color={tx.success === false ? 'error' : 'success'}>
                    {tx.success === false ? 'Failed' : 'Confirmed'} · {shortAddress(tx.hash)}
                  </Text>
                </View>
                <ExternalLink size={iconSize} color={theme.colors.textSecondary} />
              </Card>
            </Pressable>
          ))}
        </>
      )}

      <View style={{ flexDirection: 'row', gap: 8, marginTop: 16, marginBottom: 8, alignItems: 'flex-start' }}>
        <Info size={moderateScale(14)} color={theme.colors.textSecondary} style={{ marginTop: 1 }} />
        <Text variant="small" color="textSecondary" style={{ flex: 1 }}>
          {"The shielded side runs in a local service because Bermuda's prover can't load in the app bundle yet. Testnet funds only."}
        </Text>
      </View>
    </Screen>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      <Text variant="body" color="textSecondary">{label}</Text>
      <Text variant={strong ? 'tokenName' : 'body'}>{value}</Text>
    </View>
  );
}
