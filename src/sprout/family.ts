/**
 * Sprout family setup: who is in the family, where the family Safe is, and where the board lives.
 *
 * Every value comes from `.env.local`, which `demo/seed.mjs` writes. Each `process.env.EXPO_PUBLIC_*`
 * read is a literal so Expo can inline it at build time (see RULE 1 in `src/wdk/networks.ts`).
 */

export type Role = 'parent1' | 'parent2' | 'child';

export interface Member {
  role: Role;
  /** Label shown on screen and in the demo video. */
  label: string;
  /** Name the family uses for this person. */
  name: string;
  address: string;
}

/** USD₮0 on Arbitrum One. The family Safe and the child's Spend wallet both hold it. */
export const USDT0 = '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9';
export const USDT0_DECIMALS = 6;

/** The WDK network key for the family Safe. Must match `wdk.config.js`. */
export const FAMILY_NETWORK = 'family';
/** The WDK network key for each person's own wallet. */
export const OWN_NETWORK = 'arbitrum';

export const FAMILY = {
  enabled: process.env.EXPO_PUBLIC_SPROUT_FAMILY === '1',
  boardUrl: process.env.EXPO_PUBLIC_FAMILY_BOARD_URL ?? '',
  safeAddress: process.env.EXPO_PUBLIC_FAMILY_SAFE_ADDRESS ?? '',
  threshold: 2,
  members: [
    { role: 'parent1', label: 'Parent 1', name: 'Parent 1', address: process.env.EXPO_PUBLIC_FAMILY_PARENT1_ADDRESS ?? '' },
    { role: 'parent2', label: 'Parent 2', name: 'Parent 2', address: process.env.EXPO_PUBLIC_FAMILY_PARENT2_ADDRESS ?? '' },
    { role: 'child', label: 'Child', name: process.env.EXPO_PUBLIC_FAMILY_CHILD_NAME || 'Maya', address: process.env.EXPO_PUBLIC_FAMILY_CHILD_ADDRESS ?? '' },
  ] as Member[],
};

/**
 * Demo only: the recovery phrase for each role, so each simulator can be set up with one tap on the
 * "Who's using this phone?" screen. These wallets live on a local copy of Arbitrum One that `demo/up.sh`
 * starts; `demo/seed.mjs` makes fresh ones for every setup. Never set these for a real build.
 */
export const DEMO_SEEDS: Partial<Record<Role, string>> = {
  parent1: process.env.EXPO_PUBLIC_SPROUT_DEMO_SEED_PARENT1,
  parent2: process.env.EXPO_PUBLIC_SPROUT_DEMO_SEED_PARENT2,
  child: process.env.EXPO_PUBLIC_SPROUT_DEMO_SEED_CHILD,
};

export const DEMO_MODE = FAMILY.enabled && !!DEMO_SEEDS.parent1;

export function memberFor(address: string | undefined | null): Member | undefined {
  if (!address) return undefined;
  return FAMILY.members.find((m) => m.address.toLowerCase() === address.toLowerCase());
}

export function member(role: Role): Member {
  return FAMILY.members.find((m) => m.role === role)!;
}

export const child = () => member('child');

/** 20000000n → "20.00". */
export function formatUsdt(baseUnits: string | bigint | number | null | undefined): string {
  if (baseUnits === null || baseUnits === undefined || baseUnits === '') return '–';
  const value = BigInt(baseUnits);
  const whole = value / 1_000_000n;
  const cents = (value % 1_000_000n) / 10_000n;
  return `${whole.toLocaleString('en-US')}.${cents.toString().padStart(2, '0')}`;
}

/** "20" or "20.5" → base units. */
export function toBaseUnits(amount: string): bigint {
  const [whole, fraction = ''] = amount.trim().split('.');
  return BigInt(whole || '0') * 1_000_000n + BigInt((fraction + '000000').slice(0, 6));
}
