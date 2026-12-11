import React, { useEffect, useState } from 'react';
import { ErrorState, LoadingState } from '@/components';
import { useWalletActions } from '@/wdk/hooks/useWalletActions';

/** Demo only: reopens the stored demo wallet without the app password, so a relaunch goes straight back in. */
export function DemoAutoUnlock() {
  const { unlock } = useWalletActions();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    unlock().catch((e: any) => setError(e?.message ?? 'Unlock failed'));
  }, [unlock]);
  return error ? <ErrorState message={error} /> : <LoadingState message="Opening Sprout" />;
}
