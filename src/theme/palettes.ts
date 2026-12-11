/**
 * Color palettes. Both themes expose the SAME token names, so components
 * reference semantic tokens (e.g. `colors.textPrimary`) and never raw hex.
 * Adding/adjusting a theme means editing only this file.
 *
 * The `light` palette is extracted verbatim from the v2 prototype.
 * The `dark` palette is a first-pass mapping of the same tokens; tune freely.
 */

export interface Palette {
  // Brand
  brand: string;
  brandPressed: string;
  brandTint: string;
  brandTintPressed: string;

  // Text
  textPrimary: string;
  textSecondary: string;
  textDisabled: string;

  // Backgrounds / surfaces
  bgPrimary: string;
  bgSecondary: string;
  bgTertiary: string;

  // Borders / interaction
  border: string;
  borderStrong: string;
  pressed: string;
  disabledBg: string;

  // Status
  success: string;
  successTint: string;
  error: string;

  // Token brand colors (chain/token identity — same across themes)
  usdt: string;
  ethereum: string;
  bitcoin: string;
  tron: string;

  // Sprout buckets: solid colour, light tint, and text that passes 4.5:1 on the tint
  allowance: string;
  allowanceTint: string;
  allowanceText: string;
  save: string;
  saveTint: string;
  saveText: string;
  spend: string;
  spendTint: string;
  spendText: string;
  grow: string;
  growTint: string;
  growText: string;

  // Fixed
  white: string;
  black: string;
}

const buckets = {
  allowance: '#F5A524',
  allowanceTint: '#FFF4D6',
  allowanceText: '#7A4E00',
  save: '#2F6BFF',
  saveTint: '#E6EEFF',
  saveText: '#1D47B8',
  spend: '#12A150',
  spendTint: '#DDF7E6',
  spendText: '#0F6B37',
  grow: '#8B5CF6',
  growTint: '#F1EAFF',
  growText: '#5B2BC4',
} as const;

/**
 * Sprout light palette: Barbie-inspired hot pink on a blush ground, plum ink.
 * Tokens generated and contrast-checked with taste-skill's brand tool; see
 * docs/sprout/DESIGN.md. (The starter's original orange palette is in git history.)
 */
export const lightPalette: Palette = {
  brand: '#E0218A',
  brandPressed: '#B8186F',
  brandTint: '#FFE1F0',
  brandTintPressed: '#FFC2E1',

  textPrimary: '#2A0A1E',
  textSecondary: '#7A4A64',
  textDisabled: 'rgba(42,10,30,0.3)',

  bgPrimary: '#FFF5FA',
  bgSecondary: '#FFFFFF',
  bgTertiary: 'rgba(255,255,255,0.75)',

  border: '#F6E3EE',
  borderStrong: '#FFC2E1',
  pressed: 'rgba(224,33,138,0.08)',
  disabledBg: 'rgba(42,10,30,0.06)',

  success: '#12A150',
  successTint: '#DDF7E6',
  error: '#B42318',

  usdt: '#26A17B',
  ethereum: '#627EEA',
  bitcoin: '#F7931A',
  tron: '#FF060A',

  ...buckets,

  white: '#FFFFFF',
  black: '#2A0A1E',
};

export const darkPalette: Palette = {
  brand: '#FF4FA8',
  brandPressed: '#E0218A',
  brandTint: 'rgba(255,79,168,0.18)',
  brandTintPressed: 'rgba(224,33,138,0.22)',

  textPrimary: '#F5F5F5',
  textSecondary: 'rgba(245,245,245,0.6)',
  textDisabled: 'rgba(245,245,245,0.3)',

  bgPrimary: '#0E0E10',
  bgSecondary: '#18181B',
  bgTertiary: 'rgba(24,24,27,0.75)',

  border: '#27272A',
  borderStrong: '#3F3F46',
  pressed: 'rgba(255,255,255,0.08)',
  disabledBg: 'rgba(255,255,255,0.06)',

  success: '#34C759',
  successTint: 'rgba(52,199,89,0.14)',
  error: '#FF6B6B',

  usdt: '#26A17B',
  ethereum: '#627EEA',
  bitcoin: '#F7931A',
  tron: '#FF060A',

  ...buckets,

  white: '#FFFFFF',
  black: '#000000',
};
