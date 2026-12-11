import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, LoadingState, Screen, ScreenHeader, Text } from '@/components';
import { useTheme } from '@/theme';
import { useFamily } from '@/sprout/FamilyProvider';
import { hasSigned, useParentActions } from '@/sprout/useFamily';
import { FAMILY, child, formatUsdt, member } from '@/sprout/family';
import { Avatar, RoleBadge, timeAgo } from '@/sprout/ui';

export default function ReviewRequest() {
  const theme = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me, address, requests, refresh } = useFamily();
  const { approve, decline, ready } = useParentActions();
  const [busy, setBusy] = useState<'approve' | 'decline' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const request = requests?.find((r) => r.id === id);
  if (!request || !me) return <LoadingState message="Loading request" />;

  const signed = hasSigned(request, address);
  const others = request.approvals.filter((a) => a.address.toLowerCase() !== address?.toLowerCase());
  const closed = request.status === 'paid' || request.status === 'declined';
  const amount = `${formatUsdt(request.amount)} USD₮`;

  async function onApprove() {
    setBusy('approve');
    setError(null);
    try {
      await approve(request!);
      await refresh();
    } catch (e: any) {
      setError(e?.message ?? 'Signing failed');
    } finally {
      setBusy(null);
    }
  }

  async function onDecline() {
    setBusy('decline');
    setError(null);
    try {
      await decline(request!, 'Let’s save up for this one');
      await refresh();
    } catch (e: any) {
      setError(e?.message ?? 'Could not decline');
    } finally {
      setBusy(null);
    }
  }

  const signers = [member('parent1'), member('parent2')];

  return (
    <Screen scroll>
      <ScreenHeader backStyle="circle" onBack={() => router.back()} right={<RoleBadge member={me} />} />

      <View style={styles.hero}>
        <Avatar name={child().name} role="child" size={56} />
        <Text variant="bodyLg" color="textSecondary">{child().name} asks for</Text>
        <Text variant="balance" testID="request-amount">{amount}</Text>
        <View style={[styles.reason, { backgroundColor: theme.colors.allowanceTint }]}>
          <Text variant="label" style={{ color: theme.colors.allowanceText, fontWeight: '700' }}>{request.reason}</Text>
        </View>
        <Text variant="small" color="textSecondary">{timeAgo(request.createdAt)}</Text>
      </View>

      <View style={[styles.card, { backgroundColor: theme.colors.bgSecondary, borderColor: theme.colors.border }]}>
        <Detail label="From" value="Family Safe" />
        <Detail label="To" value={`${child().name}'s Spend wallet`} />
        <Detail label="Network" value="Arbitrum One" />
        <Detail label="Fee" value="Paid by the Family Safe" last />
      </View>

      <View style={[styles.card, { backgroundColor: theme.colors.bgSecondary, borderColor: theme.colors.border }]}>
        <View style={styles.sigHead}>
          <Text variant="tokenName">Signatures</Text>
          <Text variant="label" style={{ fontWeight: '800', color: request.approvals.length >= FAMILY.threshold ? theme.colors.spendText : theme.colors.saveText }} testID="signature-count">
            {request.approvals.length} of {FAMILY.threshold}
          </Text>
        </View>
        {signers.map((s) => {
          const done = request.approvals.some((a) => a.address.toLowerCase() === s.address.toLowerCase());
          const isMe = s.address.toLowerCase() === address?.toLowerCase();
          return (
            <View key={s.role} style={styles.signer}>
              <Avatar name={s.label} role={s.role} done={done} />
              <Text variant="tokenName" style={{ flex: 1 }}>{s.label}{isMe ? ' (you)' : ''}</Text>
              <Text variant="label" style={{ fontWeight: '700', color: done ? theme.colors.spendText : theme.colors.textSecondary }}>
                {done ? 'Signed' : request.status === 'declined' ? '–' : 'Waiting'}
              </Text>
            </View>
          );
        })}
      </View>

      {error ? <Text color="error" style={{ marginBottom: 10 }}>{error}</Text> : null}

      {request.status === 'paid' ? (
        <Outcome tone="spend" title={`Sent · ${request.approvals.length} of ${FAMILY.threshold}`} body={`${amount} is on its way to ${child().name}.`} />
      ) : request.status === 'declined' ? (
        <Outcome tone="muted" title="Declined" body={`${request.rejectedBy} said not this time. Nothing left the Safe.`} />
      ) : signed ? (
        <Outcome tone="save" title={`You signed · ${request.approvals.length} of ${FAMILY.threshold}`} body={`Waiting for ${signers.find((s) => !hasSigned(request, s.address))?.label ?? 'the other parent'} to sign.`} />
      ) : (
        <View style={{ gap: 10 }}>
          <Button
            label={busy === 'approve' ? 'Signing…' : others.length > 0 ? 'Approve and send' : 'Approve'}
            onPress={onApprove}
            loading={busy === 'approve'}
            disabled={!ready || !!busy || closed}
          />
          <Button label="Decline" variant="secondary" onPress={onDecline} loading={busy === 'decline'} disabled={!!busy || closed} />
          <Text variant="small" color="textSecondary" center>
            {others.length > 0 ? `${others.map((o) => o.name).join(', ')} already signed. Your signature sends the money.` : 'Both parents must sign before anything leaves the Safe.'}
          </Text>
        </View>
      )}
    </Screen>
  );
}

function Detail({ label, value, last }: { label: string; value: string; last?: boolean }) {
  const theme = useTheme();
  return (
    <View style={[styles.detail, !last && { borderBottomWidth: 1, borderBottomColor: theme.colors.border }]}>
      <Text variant="label" color="textSecondary">{label}</Text>
      <Text variant="label" style={{ fontWeight: '700' }}>{value}</Text>
    </View>
  );
}

function Outcome({ tone, title, body }: { tone: 'spend' | 'save' | 'muted'; title: string; body: string }) {
  const theme = useTheme();
  const c = tone === 'spend' ? [theme.colors.spendTint, theme.colors.spendText] : tone === 'save' ? [theme.colors.saveTint, theme.colors.saveText] : ['#F3E8EE', theme.colors.textSecondary];
  return (
    <View style={[styles.outcome, { backgroundColor: c[0] }]} testID="request-outcome">
      <Text variant="h2" style={{ color: c[1] }}>{tone === 'muted' ? '' : '✓ '}{title}</Text>
      <Text variant="body" style={{ color: c[1] }}>{body}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: 6, marginTop: 6, marginBottom: 18 },
  reason: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 999, marginTop: 2 },
  card: { borderWidth: 1, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 6, marginBottom: 14 },
  detail: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 11 },
  sigHead: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10 },
  signer: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  outcome: { borderRadius: 20, padding: 18, gap: 4 },
});
