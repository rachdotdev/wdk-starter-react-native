import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '@/components';
import { useTheme } from '@/theme';
import { DEMO_MODE, type Member, type Role } from './family';
import type { FamilyRequest } from './board';

const ROLE_COLORS: Record<Role, { bg: string; fg: string }> = {
  parent1: { bg: '#FFE1F0', fg: '#B8186F' },
  parent2: { bg: '#E6EEFF', fg: '#1D47B8' },
  child: { bg: '#DDF7E6', fg: '#0F6B37' },
};

/** "Parent 1", "Parent 2" or "Child", pinned to the top of every family screen so the video reads at a glance. */
export function RoleBadge({ member }: { member: Member | undefined }) {
  if (!member) return null;
  const c = ROLE_COLORS[member.role];
  return (
    <View style={[styles.badge, { backgroundColor: c.bg }]} testID="role-badge">
      <View style={[styles.badgeDot, { backgroundColor: c.fg }]} />
      <Text variant="small" style={{ color: c.fg, fontWeight: '800' }}>{member.label}</Text>
    </View>
  );
}

export function Avatar({ name, role, size = 36, done }: { name: string; role?: Role; size?: number; done?: boolean }) {
  const theme = useTheme();
  const c = role ? ROLE_COLORS[role] : { bg: theme.colors.brandTint, fg: theme.colors.brandPressed };
  const initials = name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: c.bg }]}>
      <Text variant="small" style={{ color: c.fg, fontWeight: '800', fontSize: size * 0.36 }}>{initials}</Text>
      {done ? (
        <View style={[styles.tick, { backgroundColor: theme.colors.spend }]}>
          <Text variant="small" style={{ color: 'white', fontSize: 10, lineHeight: 12, fontWeight: '800' }}>✓</Text>
        </View>
      ) : null}
    </View>
  );
}

export function StatusPill({ request }: { request: FamilyRequest }) {
  const theme = useTheme();
  const map = {
    pending: { label: 'Waiting', bg: theme.colors.allowanceTint, fg: theme.colors.allowanceText },
    approving: { label: `${request.approvals.length} of ${request.threshold} signed`, bg: theme.colors.saveTint, fg: theme.colors.saveText },
    paid: { label: 'Paid', bg: theme.colors.spendTint, fg: theme.colors.spendText },
    declined: { label: 'Declined', bg: '#F3E8EE', fg: theme.colors.textSecondary },
  }[request.status];
  return (
    <View style={[styles.pill, { backgroundColor: map.bg }]}>
      <Text variant="small" style={{ color: map.fg, fontWeight: '700' }}>{map.label}</Text>
    </View>
  );
}

// In the recorded demo the banner stays until it is tapped (or 30 s), so a slow test driver never misses it.
const BANNER_MS = DEMO_MODE ? 120000 : 6000;

/**
 * An iOS-style notification banner that drops in from the top of the screen. The app shows it when the
 * family board has news for this person (a new request, a signature, a payment), so the demo needs no push
 * service.
 */
export function NotificationBanner({ title, body, onPress, onHide }: { title: string; body: string; onPress?: () => void; onHide: () => void }) {
  const insets = useSafeAreaInsets();
  const y = useRef(new Animated.Value(-160)).current;

  useEffect(() => {
    Animated.spring(y, { toValue: 0, useNativeDriver: true, friction: 9, tension: 60 }).start();
    const timer = setTimeout(() => {
      Animated.timing(y, { toValue: -160, duration: 250, useNativeDriver: true }).start(onHide);
    }, BANNER_MS);
    return () => clearTimeout(timer);
  }, [y, onHide]);

  return (
    <Animated.View style={[styles.bannerWrap, { top: insets.top + 6, transform: [{ translateY: y }] }]}>
      <Pressable onPress={onPress} style={styles.banner} testID="notification-banner">
        <View style={styles.appIcon}>
          <Text style={{ color: 'white', fontWeight: '800', fontSize: 16 }}>S</Text>
        </View>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text variant="small" style={{ fontWeight: '800', color: '#2A0A1E' }}>{title}</Text>
            <Text variant="small" style={{ color: '#7A4A64' }}>now</Text>
          </View>
          <Text variant="body" style={{ color: '#2A0A1E' }} numberOfLines={2}>{body}</Text>
        </View>
      </Pressable>
    </Animated.View>
  );
}

/**
 * Draws a fading circle wherever the screen is touched, so every tap shows in the demo recording.
 * Switched on by EXPO_PUBLIC_SPROUT_SHOW_TOUCHES=1.
 */
export function TouchIndicators({ children }: { children: React.ReactNode }) {
  const [touches, setTouches] = useState<{ id: number; x: number; y: number }[]>([]);
  const nextId = useRef(0);
  return (
    <View
      style={{ flex: 1 }}
      onStartShouldSetResponderCapture={(e) => {
        const { pageX, pageY } = e.nativeEvent;
        const id = nextId.current++;
        setTouches((t) => [...t, { id, x: pageX, y: pageY }]);
        setTimeout(() => setTouches((t) => t.filter((p) => p.id !== id)), 700);
        return false;
      }}
    >
      {children}
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {touches.map((t) => <TouchDot key={t.id} x={t.x} y={t.y} />)}
      </View>
    </View>
  );
}

function TouchDot({ x, y }: { x: number; y: number }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: 650, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [v]);
  const size = 46;
  return (
    <Animated.View
      style={{
        position: 'absolute',
        left: x - size / 2,
        top: y - size / 2,
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: 'rgba(42,10,30,0.28)',
        borderWidth: 2,
        borderColor: 'rgba(255,255,255,0.9)',
        opacity: v.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0.95, 0.85, 0] }),
        transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1.5] }) }],
      }}
    />
  );
}

export function timeAgo(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}

const styles = StyleSheet.create({
  badge: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  badgeDot: { width: 8, height: 8, borderRadius: 4 },
  avatar: { alignItems: 'center', justifyContent: 'center' },
  tick: { position: 'absolute', right: -3, bottom: -3, width: 16, height: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'white' },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, alignSelf: 'flex-start' },
  bannerWrap: { position: 'absolute', left: 10, right: 10, zIndex: 100 },
  banner: {
    flexDirection: 'row', gap: 10, alignItems: 'center', padding: 12, borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.97)', shadowColor: '#2A0A1E', shadowOpacity: 0.18, shadowRadius: 18, shadowOffset: { width: 0, height: 6 },
  },
  appIcon: { width: 38, height: 38, borderRadius: 9, backgroundColor: '#E0218A', alignItems: 'center', justifyContent: 'center' },
});
