import { useCallback, useEffect, useRef, useState } from 'react';
import { useAccount } from '@tetherto/wdk-react-native-core';
import { board, type FamilyRequest } from './board';
import { FAMILY, FAMILY_NETWORK, OWN_NETWORK, USDT0, child, memberFor, type Member } from './family';

/** The person using this phone, matched by their own wallet address. */
export function useMe(): { me: Member | undefined; address: string | null; isLoading: boolean } {
  const account = useAccount({ network: OWN_NETWORK, accountIndex: 0 });
  return { me: memberFor(account.address), address: account.address, isLoading: account.isLoading };
}

function usePoll<T>(load: () => Promise<T>, intervalMs: number): { data: T | undefined; error: string | null; refresh: () => Promise<void> } {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;

  const refresh = useCallback(async () => {
    try {
      setData(await loadRef.current());
      setError(null);
    } catch (e: any) {
      setError(e?.message ?? String(e));
    }
  }, []);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, intervalMs);
    return () => clearInterval(timer);
  }, [refresh, intervalMs]);

  return { data, error, refresh };
}

/** Every request on the family board, newest first. Polls once a second so the other phones see changes quickly. */
export function useRequests() {
  return usePoll(board.requests, 1000);
}

/** USD₮0 balance, in base units, of the family Safe ('family') or of this person's own wallet ('arbitrum'). */
export function useUsdtBalance(network: typeof FAMILY_NETWORK | typeof OWN_NETWORK) {
  const account = useAccount<any>({ network, accountIndex: 0 });
  const ready = !!account.address;
  const load = useCallback(async () => {
    if (!ready) return undefined;
    const balance = await account.extension().getTokenBalance(USDT0);
    return balance === undefined || balance === null ? undefined : String(balance);
  }, [account, ready]);
  return usePoll(load, 1500);
}

export type ApproveResult = { signatures: number; paid: boolean };

/**
 * A parent's "yes". The first parent proposes the transfer from the family Safe and signs it; the second
 * signs too and, with 2 of 2 signatures, executes it. All three steps are the WDK Safe module's own calls
 * (`proposeTransfer`, `approveProposal`, `executeProposal`); the board only carries the signatures between
 * the two phones.
 */
export function useParentActions() {
  const safe = useAccount<any>({ network: FAMILY_NETWORK, accountIndex: 0 });
  const own = useAccount({ network: OWN_NETWORK, accountIndex: 0 });

  const approve = useCallback(
    async (request: FamilyRequest): Promise<ApproveResult> => {
      const account = safe.extension();
      let proposalId = request.proposalId;
      let signatures: number;

      if (!proposalId) {
        const proposal = await account.proposeTransfer({ token: USDT0, recipient: request.to || child().address, amount: BigInt(request.amount) });
        proposalId = proposal.proposalId as string;
        signatures = Number(proposal.confirmations);
        await board.linkProposal(request.id, proposalId);
      } else {
        const approval = await account.approveProposal(proposalId);
        signatures = Number(approval.confirmations);
      }

      if (signatures >= FAMILY.threshold) {
        const result = await account.executeProposal(proposalId);
        await board.markPaid(request.id, String(result?.hash ?? ''));
        return { signatures, paid: true };
      }
      return { signatures, paid: false };
    },
    [safe],
  );

  const decline = useCallback(
    async (request: FamilyRequest, note?: string) => {
      if (!own.address) throw new Error('Wallet is not ready yet');
      await board.decline(request.id, own.address, note);
    },
    [own.address],
  );

  return { approve, decline, ready: !!safe.address && !!own.address };
}

export function hasSigned(request: FamilyRequest, address: string | null | undefined): boolean {
  if (!address) return false;
  return request.approvals.some((a) => a.address.toLowerCase() === address.toLowerCase());
}

/** Requests that still need this parent's answer. */
export function waitingFor(requests: FamilyRequest[] | undefined, address: string | null | undefined): FamilyRequest[] {
  return (requests ?? []).filter((r) => (r.status === 'pending' || r.status === 'approving') && !hasSigned(r, address));
}
