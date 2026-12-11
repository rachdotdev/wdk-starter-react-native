import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import type { FamilyRequest } from './board';
import { child, formatUsdt, type Member } from './family';
import { hasSigned, useMe, useRequests } from './useFamily';
import { NotificationBanner } from './ui';

interface FamilyContextValue {
  me: Member | undefined;
  address: string | null;
  requests: FamilyRequest[] | undefined;
  error: string | null;
  refresh: () => Promise<void>;
}

const FamilyContext = createContext<FamilyContextValue | null>(null);

export function useFamily(): FamilyContextValue {
  const value = useContext(FamilyContext);
  if (!value) throw new Error('useFamily must be used inside FamilyProvider');
  return value;
}

type Notice = { key: string; title: string; body: string; requestId?: string };

/** What changed on the board since the last poll, worded for the person holding this phone. */
function noticesFor(me: Member, address: string | null, before: FamilyRequest[], after: FamilyRequest[]): Notice[] {
  const prev = new Map(before.map((r) => [r.id, r]));
  const name = child().name;
  const notices: Notice[] = [];
  for (const r of after) {
    const old = prev.get(r.id);
    const amount = `${formatUsdt(r.amount)} USD₮`;
    if (me.role === 'child') {
      if (r.status === 'paid' && old?.status !== 'paid') {
        notices.push({ key: `${r.id}:paid`, title: 'Sprout', body: `+${amount} arrived for ${r.reason}. Both parents said yes!` });
      } else if (r.status === 'declined' && old && old.status !== 'declined') {
        notices.push({ key: `${r.id}:declined`, title: 'Sprout', body: `${r.rejectedBy} said not this time: ${r.reason}.` });
      }
      continue;
    }
    if (!old && r.status === 'pending') {
      notices.push({ key: `${r.id}:new`, title: 'Sprout · Request', body: `${name} asks for ${amount} for ${r.reason}.`, requestId: r.id });
    } else if (old && r.approvals.length > old.approvals.length && !hasSigned(r, address) && r.status === 'approving') {
      const who = r.approvals[r.approvals.length - 1]?.name ?? 'A parent';
      notices.push({ key: `${r.id}:signed:${r.approvals.length}`, title: 'Sprout · Needs you', body: `${who} approved ${amount} for ${r.reason}. Your signature sends it.`, requestId: r.id });
    } else if (old && r.status === 'paid' && old.status !== 'paid' && !hasSigned(r, address)) {
      notices.push({ key: `${r.id}:paid`, title: 'Sprout', body: `${amount} sent to ${name} for ${r.reason}.` });
    }
  }
  return notices;
}

export function FamilyProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { me, address } = useMe();
  const { data: requests, error, refresh } = useRequests();
  const [notice, setNotice] = useState<Notice | null>(null);
  const last = useRef<FamilyRequest[] | null>(null);

  useEffect(() => {
    if (!requests || !me) return;
    if (last.current) {
      const fresh = noticesFor(me, address, last.current, requests);
      if (fresh.length) setNotice(fresh[fresh.length - 1]);
    }
    last.current = requests;
  }, [requests, me, address]);

  const hide = useCallback(() => setNotice(null), []);

  return (
    <FamilyContext.Provider value={{ me, address, requests, error, refresh }}>
      {children}
      {notice ? (
        <NotificationBanner
          key={notice.key}
          title={notice.title}
          body={notice.body}
          onHide={hide}
          onPress={() => {
            const id = notice.requestId;
            setNotice(null);
            if (id) router.push({ pathname: '/family/request/[id]', params: { id } });
          }}
        />
      ) : null}
    </FamilyContext.Provider>
  );
}
