import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Pressable, ActivityIndicator, Linking } from 'react-native';
import { useRouter } from 'expo-router';
import { EyeOff, Globe, ExternalLink, RefreshCw, Info, TriangleAlert, LifeBuoy } from 'lucide-react-native';
import { Screen, ScreenHeader, Text, Card, Button, Pill, LoadingState, ErrorState, EmptyState } from '@/components';
import { useTheme } from '@/theme';
import { useResponsive } from '@/theme/responsive';
import {
  isPrivacyConfigured,
  fetchHinkalStatus,
  hinkalPrivateSend,
  fetchHinkalSendStatus,
  hinkalRecover,
  isFinalHinkalStatus,
  shortAddress,
  shortAmount,
  type HinkalStatus,
  type HinkalSend,
  type HinkalSendStatus,
} from '@/privacy/client';

const POLL_MS = 10_000;
const POLL_TIMEOUT_MS = 15 * 60_000;

const CHAIN_NAMES: Record<number, string> = { 1: 'Ethereum', 42161: 'Arbitrum', 137: 'Polygon', 10: 'Optimism' };

/**
 * Private send with Hinkal — the second approach in the "Privacy in WDK"
 * article. One call deposits into Hinkal's pool from a normal EVM account,
 * and Hinkal's relayer later pays the recipient's ordinary address, so the
 * payment can't be linked to the sender on-chain.
 *
 * Hinkal has no testnet: this moves real funds. The server fixes and caps
 * the amount and the recipient; this screen only shows them and asks it to
 * send, then tracks the scheduled withdrawal with getSendStatus().
 */
export default function PrivateSend() {
  const router = useRouter();
  const theme = useTheme();
  const { moderateScale } = useResponsive();

  const [data, setData] = useState<HinkalStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState<'send' | 'recover' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [sent, setSent] = useState<HinkalSend | null>(null);
  const [sendStatus, setSendStatus] = useState<HinkalSendStatus | null>(null);
  const [recovered, setRecovered] = useState<string[]>([]);
  const pollStarted = useRef(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await fetchHinkalStatus());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the Hinkal account');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isPrivacyConfigured) load();
  }, [load]);

  // Track the scheduled withdrawal until it settles, every 10 s, for up to 15 min.
  useEffect(() => {
    if (!sent) return;
    pollStarted.current = Date.now();
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const status = await fetchHinkalSendStatus(sent.scheduleId);
        if (stopped) return;
        setSendStatus(status);
        const settled = status.transactions.length > 0 && status.transactions.every((t) => isFinalHinkalStatus(t.status));
        if (settled) {
          load();
          return;
        }
      } catch {
        // keep polling; the status endpoint can lag right after the deposit
      }
      if (!stopped && Date.now() - pollStarted.current < POLL_TIMEOUT_MS) timer = setTimeout(poll, POLL_MS);
    };
    poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [sent, load]);

  const header = <ScreenHeader title="Private send" onBack={() => router.back()} />;

  if (!isPrivacyConfigured) {
    return (
      <Screen>
        {header}
        <EmptyState title="The privacy demo isn't set up" message="Start privacy/server and set EXPO_PUBLIC_PRIVACY_SERVER_URL to it." />
      </Screen>
    );
  }
  if (!data && loading) {
    return (
      <Screen>
        {header}
        <LoadingState message="Connecting to Hinkal…" />
      </Screen>
    );
  }
  if (!data) {
    return (
      <Screen>
        {header}
        <ErrorState message={error ?? 'No data yet'} onRetry={load} />
      </Screen>
    );
  }
  if (!data.enabled) {
    return (
      <Screen>
        {header}
        <EmptyState
          title="Hinkal isn't set up"
          message="Set HINKAL_SEED_PHRASE and HINKAL_RECIPIENT in privacy/server/.env and restart the server."
        />
      </Screen>
    );
  }

  const { token, amount, sender, recipient, stuck, network } = data;
  const chain = CHAIN_NAMES[network.chainId] ?? `Chain ${network.chainId}`;
  const sendLabel = `Send ${shortAmount(amount.formatted)} ${token.symbol} privately`;
  const iconSize = moderateScale(18);

  const send = async () => {
    setConfirming(false);
    setActionError(null);
    setBusy('send');
    try {
      setSendStatus(null);
      setSent(await hinkalPrivateSend());
      await load();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'The private send failed');
    } finally {
      setBusy(null);
    }
  };

  const recover = async () => {
    setActionError(null);
    setBusy('recover');
    try {
      const { explorerUrls } = await hinkalRecover();
      setRecovered(explorerUrls);
      await load();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Recovery failed');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen scroll>
      {header}

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <Pill label={`${chain} · real funds`} active />
        <Pressable onPress={load} hitSlop={10} disabled={loading || !!busy}>
          {loading ? <ActivityIndicator color={theme.colors.textSecondary} /> : <RefreshCw size={iconSize} color={theme.colors.textSecondary} />}
        </Pressable>
      </View>

      {/* Sender: a normal EVM account; Hinkal adds privateSend() to it. */}
      <Card style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Globe size={iconSize} color={theme.colors.textSecondary} />
          <Text variant="tokenName" style={{ flex: 1 }}>From</Text>
          <Text variant="mono" mono color="textSecondary">{shortAddress(sender.address)}</Text>
        </View>
        <Row label={token.symbol} value={shortAmount(sender.balance.formatted)} strong />
        <Row label="ETH (gas)" value={shortAmount(sender.eth.formatted)} />
      </Card>

      {/* Recipient: an ordinary address that never touches Hinkal. */}
      <Card style={{ gap: 6, marginTop: 10, borderColor: theme.colors.brand, backgroundColor: theme.colors.brandTint }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <EyeOff size={iconSize} color={theme.colors.brand} />
          <Text variant="tokenName" style={{ flex: 1 }}>To</Text>
          <Text variant="mono" mono color="textSecondary">{shortAddress(recipient)}</Text>
        </View>
        <Text variant="small" color="textSecondary">
          {"An ordinary address. It receives from Hinkal's pool, not from you, so the payment isn't linked to your account on-chain."}
        </Text>
      </Card>

      <View style={{ marginTop: 20 }}>
        {confirming ? (
          <Card style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <TriangleAlert size={iconSize} color={theme.colors.error} />
              <Text variant="tokenName">Confirm a real payment</Text>
            </View>
            <Text variant="body" color="textSecondary">
              {`Send ${shortAmount(amount.formatted)} ${token.symbol} on ${chain} to ${shortAddress(recipient)} through Hinkal. Hinkal's fees and gas come on top, with no quote or cap. This can't be undone.`}
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Button label="Cancel" variant="secondary" onPress={() => setConfirming(false)} />
              </View>
              <View style={{ flex: 1 }}>
                <Button label="Send" onPress={send} />
              </View>
            </View>
          </Card>
        ) : busy === 'send' ? (
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <ActivityIndicator color={theme.colors.brand} />
            <Text variant="body" style={{ flex: 1 }}>Depositing into Hinkal and scheduling the private withdrawal…</Text>
          </Card>
        ) : (
          <Button label={sendLabel} disabled={!!busy} onPress={() => { setActionError(null); setConfirming(true); }} />
        )}
      </View>

      {actionError ? (
        <Card style={{ marginTop: 12, borderColor: theme.colors.error }}>
          <Text variant="small" color="error">{actionError}</Text>
        </Card>
      ) : null}

      {sent && (
        <>
          <Text variant="label" style={{ fontWeight: 'bold', marginTop: 20, marginBottom: 6 }}>Private send</Text>
          <TxRow label="1. Deposit into Hinkal (public)" detail={`Confirmed · ${shortAddress(sent.depositTxHash)}`} url={sent.explorerUrl} />
          {(sendStatus?.transactions ?? []).map((t, i) => (
            <TxRow
              key={`${t.scheduledTime}-${i}`}
              label="2. Private withdrawal to the recipient"
              detail={t.txHash ? `${statusLabel(t.status)} · ${shortAddress(t.txHash)}` : `${statusLabel(t.status)} · scheduled ${new Date(t.scheduledTime).toLocaleTimeString()}`}
              tone={t.status === 'completed' ? 'success' : t.status.includes('failed') ? 'error' : 'textSecondary'}
              url={t.explorerUrl}
            />
          ))}
          {!sendStatus && <TxRow label="2. Private withdrawal to the recipient" detail="Waiting for Hinkal's schedule…" tone="textSecondary" />}
        </>
      )}

      {/* Stuck funds: a withdrawal that couldn't reach the recipient stays in the pool, recoverable only by the sender. */}
      {stuck.length > 0 && (
        <Card style={{ marginTop: 16, gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <LifeBuoy size={iconSize} color={theme.colors.textSecondary} />
            <Text variant="tokenName" style={{ flex: 1 }}>Recoverable funds</Text>
          </View>
          {stuck.map((s) => (
            <Row key={s.token} label={s.token.toLowerCase() === token.address.toLowerCase() ? token.symbol : shortAddress(s.token)} value={shortAmount(s.balance.formatted)} />
          ))}
          {busy === 'recover' ? (
            <ActivityIndicator color={theme.colors.brand} />
          ) : (
            <Button label="Recover to my address" variant="tinted" disabled={!!busy} onPress={recover} />
          )}
        </Card>
      )}
      {recovered.map((url) => (
        <TxRow key={url} label="Recovered to your address" detail={shortAddress(url.split('/').pop() ?? '')} url={url} />
      ))}

      <View style={{ flexDirection: 'row', gap: 8, marginTop: 16, marginBottom: 8, alignItems: 'flex-start' }}>
        <Info size={moderateScale(14)} color={theme.colors.textSecondary} style={{ marginTop: 1 }} />
        <Text variant="small" color="textSecondary" style={{ flex: 1 }}>
          {'Demo only: a local service signs with a seed from its .env, which makes this setup custodial. In a real wallet the seed stays on the device.'}
        </Text>
      </View>
    </Screen>
  );
}

const statusLabel = (status: string) =>
  ({
    pending: 'Scheduled',
    processing: 'Processing',
    waiting_for_relayer: 'Waiting for relayer',
    sent_on_chain: 'Sent',
    completed: 'Completed',
    failed: 'Failed',
    deposit_failed: 'Deposit failed',
  })[status] ?? status;

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      <Text variant="body" color="textSecondary">{label}</Text>
      <Text variant={strong ? 'tokenName' : 'body'}>{value}</Text>
    </View>
  );
}

function TxRow({ label, detail, url, tone = 'success' }: { label: string; detail: string; url?: string | null; tone?: 'success' | 'error' | 'textSecondary' }) {
  const theme = useTheme();
  const { moderateScale } = useResponsive();
  const body = (
    <Card style={{ marginBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ flex: 1 }}>
        <Text variant="body">{label}</Text>
        <Text variant="small" color={tone}>{detail}</Text>
      </View>
      {url ? <ExternalLink size={moderateScale(18)} color={theme.colors.textSecondary} /> : null}
    </Card>
  );
  return url ? <Pressable onPress={() => Linking.openURL(url)}>{body}</Pressable> : body;
}
