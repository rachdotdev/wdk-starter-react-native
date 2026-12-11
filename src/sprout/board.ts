import { FAMILY } from './family';

/** A money request as the family board returns it (see `server/family-board.js`). */
export interface FamilyRequest {
  id: string;
  kind: 'request' | 'allowance';
  amount: string;
  reason: string;
  to: string;
  createdAt: number;
  /** pending: nobody has signed. approving: a Safe proposal has some signatures. paid: executed. declined: a parent said no. */
  status: 'pending' | 'approving' | 'paid' | 'declined';
  proposalId: string | null;
  executionHash: string | null;
  paidAt?: number;
  rejectedBy: string | null;
  note: string | null;
  closedAt?: number;
  approvals: { address: string; name: string; at: string }[];
  threshold: number;
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${FAMILY.boardUrl}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await response.json().catch(() => null);
  if (!response.ok) throw new Error(json?.detail ?? `Family board error ${response.status}`);
  return json as T;
}

export const board = {
  requests: () => call<FamilyRequest[]>('/requests'),
  ask: (amount: bigint, reason: string) => call<FamilyRequest>('/requests', { amount: amount.toString(), reason }),
  linkProposal: (id: string, proposalId: string) => call<FamilyRequest>(`/requests/${id}/proposal`, { proposalId }),
  markPaid: (id: string, executionHash: string) => call<FamilyRequest>(`/requests/${id}/paid`, { executionHash }),
  decline: (id: string, by: string, note?: string) => call<FamilyRequest>(`/requests/${id}/reject`, { by, note }),
};
