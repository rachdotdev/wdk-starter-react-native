/**
 * Client for the privacy demo server in privacy/server. Bermuda's prover
 * can't load in the app's WDK worklet bundle yet, so the shielded side
 * (proofs, notes, the testnet seed) runs there, on Plasma testnet.
 */
const SERVER_URL = process.env.EXPO_PUBLIC_PRIVACY_SERVER_URL?.replace(/\/+$/, '');

export const isPrivacyConfigured = Boolean(SERVER_URL);

export type Amount = { units: string; formatted: string };

export type PrivacyBalances = {
  network: { name: string; chainId: number; explorer: string };
  /** 'usdt0' when the wallet holds USD₮0; 'xpl' shields the native currency (held as WXPL). */
  mode: 'usdt0' | 'xpl';
  token: { symbol: string; decimals: number; shieldedSymbol: string };
  amounts: { shield: string; pay: string; withdraw: string };
  public: { address: string; xpl: Amount; usdt0: Amount };
  you: { address: string; balance: Amount };
  designer: { address: string; balance: Amount };
  fresh: { address: string; balance: Amount };
};

export type PrivacyTx = {
  mode: 'usdt0' | 'xpl';
  hash: string;
  success: boolean | null;
  explorerUrl: string;
  approval?: string | null;
};

async function request<T>(method: 'GET' | 'POST', path: string, body?: object): Promise<T> {
  if (!SERVER_URL) throw new Error('EXPO_PUBLIC_PRIVACY_SERVER_URL is not set');
  const res = await fetch(`${SERVER_URL}${path}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error ?? `Request failed (${res.status})`);
  return json as T;
}

export const fetchPrivacyBalances = () => request<PrivacyBalances>('GET', '/balances');
export const shield = (amount: string) => request<PrivacyTx>('POST', '/shield', { amount });
export const payPrivately = (amount: string, memo: string) => request<PrivacyTx>('POST', '/pay', { amount, memo });
export const withdraw = (amount: string) => request<PrivacyTx>('POST', '/withdraw', { amount });

/** 0x1234…abcd, for both public and (very long) shielded addresses. */
export const shortAddress = (address: string) =>
  address.length > 14 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address;

/** Up to 4 decimals, trailing zeros dropped. */
export const shortAmount = (formatted: string) => {
  const [whole, fraction = ''] = formatted.split('.');
  const trimmed = fraction.slice(0, 4).replace(/0+$/, '');
  return trimmed ? `${whole}.${trimmed}` : whole;
};

// ── Hinkal private send (real funds, see privacy/server/hinkal.js) ──────────

export type HinkalStatus =
  | { enabled: false }
  | {
      enabled: true;
      network: { chainId: number; explorer: string };
      token: { address: string; symbol: string; decimals: number };
      amount: Amount;
      sender: { address: string; eth: Amount; balance: Amount };
      recipient: string;
      stuck: { token: string; balance: Amount }[];
    };

export type HinkalSend = { depositTxHash: string; scheduleId: string; explorerUrl: string };

export type HinkalSendStatus = {
  scheduleId: string;
  transactions: { status: string; scheduledTime: string; txHash: string | null; explorerUrl: string | null }[];
};

export const fetchHinkalStatus = () => request<HinkalStatus>('GET', '/hinkal/status');
export const hinkalPrivateSend = () => request<HinkalSend>('POST', '/hinkal/send', {});
export const fetchHinkalSendStatus = (scheduleId: string) =>
  request<HinkalSendStatus>('GET', `/hinkal/send-status?scheduleId=${encodeURIComponent(scheduleId)}`);
export const hinkalRecover = () => request<{ hashes: string[]; explorerUrls: string[] }>('POST', '/hinkal/recover', {});

/** A scheduled leg that won't change any more. */
export const isFinalHinkalStatus = (status: string) => ['completed', 'failed', 'deposit_failed'].includes(status);
