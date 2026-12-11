import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, LoadingState, Screen, Text } from '@/components';
import { useTheme } from '@/theme';
import { useFamily } from '@/sprout/FamilyProvider';
import { useUsdtBalance, waitingFor, hasSigned } from '@/sprout/useFamily';
import { FAMILY, child, formatUsdt, member } from '@/sprout/family';
import { Avatar, RoleBadge, StatusPill, timeAgo } from '@/sprout/ui';
import type { FamilyRequest } from '@/sprout/board';

export default function FamilyHome() {
  const { me } = useFamily();
  if (!me) return <LoadingState message="Opening Sprout" />;
  return me.role === 'child' ? <ChildHome /> : <ParentHome />;
}

function ChildHome() {
  const theme = useTheme();
  const router = useRouter();
  const { me, requests } = useFamily();
  const { data: balance } = useUsdtBalance('arbitrum');
  const mine = (requests ?? []).filter((r) => r.kind === 'request');

  return (
    <Screen scroll>
      <RoleBadge member={me} />
      <Text variant="h1" style={styles.hello}>Hi {child().name}!</Text>

      <View style={[styles.balanceCard, { backgroundColor: theme.colors.spendTint }]} testID="child-balance">
        <Text variant="label" style={{ color: theme.colors.spendText, fontWeight: '700' }}>My Spend money</Text>
        <Text variant="balance" style={{ color: theme.colors.spendText }}>{formatUsdt(balance)} <Text variant="h2" style={{ color: theme.colors.spendText }}>USD₮</Text></Text>
        <Text variant="small" style={{ color: theme.colors.spendText }}>USD₮0 · Arbitrum One</Text>
      </View>

      <Button label="Ask for money" onPress={() => router.push('/family/ask')} />

      <Text variant="h2" style={styles.section}>My requests</Text>
      {mine.length === 0 ? <Text color="textSecondary">Nothing yet. Ask when you need something.</Text> : null}
      {mine.map((r) => <ChildRequestRow key={r.id} request={r} />)}
    </Screen>
  );
}

function ChildRequestRow({ request }: { request: FamilyRequest }) {
  const theme = useTheme();
  const detail =
    request.status === 'paid' ? `Both parents said yes · ${timeAgo(request.paidAt ?? request.createdAt)}`
    : request.status === 'declined' ? `${request.rejectedBy} said not this time`
    : request.status === 'approving' ? `${request.approvals.map((a) => a.name).join(' and ')} said yes · waiting for the other parent`
    : 'Sent to Parent 1 and Parent 2';
  return (
    <View style={[styles.row, { backgroundColor: theme.colors.bgSecondary, borderColor: theme.colors.border }]}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="tokenName">{request.reason}</Text>
        <Text variant="small" color="textSecondary">{detail}</Text>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 6 }}>
        <Text variant="tokenName">{formatUsdt(request.amount)} USD₮</Text>
        <StatusPill request={request} />
      </View>
    </View>
  );
}

function ParentHome() {
  const theme = useTheme();
  const router = useRouter();
  const { me, address, requests } = useFamily();
  const { data: balance } = useUsdtBalance('family');
  const waiting = waitingFor(requests, address);
  const history = (requests ?? []).filter((r) => !waiting.includes(r));

  return (
    <Screen scroll>
      <RoleBadge member={me} />
      <Text variant="h1" style={styles.hello}>Family Safe</Text>

      <View style={[styles.balanceCard, { backgroundColor: theme.colors.saveTint }]} testID="safe-balance">
        <Text variant="label" style={{ color: theme.colors.saveText, fontWeight: '700' }}>Shared by both parents</Text>
        <Text variant="balance" style={{ color: theme.colors.saveText }}>{formatUsdt(balance)} <Text variant="h2" style={{ color: theme.colors.saveText }}>USD₮</Text></Text>
        <View style={styles.signers}>
          <Avatar name="Parent 1" role="parent1" size={28} />
          <Avatar name="Parent 2" role="parent2" size={28} />
          <Text variant="small" style={{ color: theme.colors.saveText, fontWeight: '700' }}>2 of 2 sign every payment · Arbitrum One</Text>
        </View>
      </View>

      <Text variant="h2" style={styles.section}>Needs your OK</Text>
      {waiting.length === 0 ? <Text color="textSecondary">Nothing waiting for you.</Text> : null}
      {waiting.map((r) => (
        <Pressable
          key={r.id}
          onPress={() => router.push({ pathname: '/family/request/[id]', params: { id: r.id } })}
          style={({ pressed }) => [styles.row, styles.waiting, { backgroundColor: pressed ? theme.colors.brandTintPressed : theme.colors.brandTint, borderColor: theme.colors.borderStrong }]}
        >
          <Avatar name={child().name} role="child" />
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="tokenName">{child().name} asks for {formatUsdt(r.amount)} USD₮</Text>
            <Text variant="small" color="textSecondary">
              {r.reason} · {r.approvals.length ? `${r.approvals.map((a) => a.name).join(', ')} signed` : timeAgo(r.createdAt)}
            </Text>
          </View>
          <Text variant="h2" color="brand">›</Text>
        </Pressable>
      ))}

      <Text variant="h2" style={styles.section}>History</Text>
      {history.map((r) => <HistoryRow key={r.id} request={r} mine={hasSigned(r, address)} />)}
      <Text variant="small" color="textSecondary" style={{ marginTop: 8 }}>
        Safe {FAMILY.safeAddress.slice(0, 6)}…{FAMILY.safeAddress.slice(-4)} · owners {member('parent1').label} and {member('parent2').label}
      </Text>
    </Screen>
  );
}

function HistoryRow({ request }: { request: FamilyRequest; mine: boolean }) {
  const theme = useTheme();
  const detail =
    request.status === 'paid' ? `Signed by ${request.approvals.map((a) => a.name).join(' and ')} · ${timeAgo(request.paidAt ?? request.createdAt)}`
    : request.status === 'declined' ? `Declined by ${request.rejectedBy}`
    : `${request.approvals.map((a) => a.name).join(', ') || 'Nobody'} signed so far`;
  return (
    <View style={[styles.row, { backgroundColor: theme.colors.bgSecondary, borderColor: theme.colors.border }]}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="tokenName">{request.kind === 'allowance' ? 'Allowance' : request.reason}</Text>
        <Text variant="small" color="textSecondary">{request.kind === 'allowance' ? `${request.reason} · ` : ''}{detail}</Text>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 6 }}>
        <Text variant="tokenName">{request.status === 'declined' ? '' : '−'}{formatUsdt(request.amount)}</Text>
        <StatusPill request={request} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hello: { marginTop: 12, marginBottom: 14 },
  balanceCard: { borderRadius: 24, padding: 20, gap: 6, marginBottom: 16 },
  signers: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  section: { marginTop: 24, marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, borderWidth: 1, marginBottom: 10 },
  waiting: { borderWidth: 1.5 },
});
