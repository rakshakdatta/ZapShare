'use client';

import { useCallback, useEffect, useState } from 'react';
import { ApiError, loadProfile, sessionChangeKey } from '@/lib/device';
import type { Profile } from '@/lib/device';

// `account` is undefined while loading, null for a guest.
export function useAccount() {
  const [account, setAccount] = useState<Profile | null>();
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    try {
      setAccount(await loadProfile());
      setError('');
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 401) setAccount(null);
      else {
        setAccount((previous) => previous ?? null);
        setError('Could not reach the ZapShare server.');
      }
    }
  }, []);

  useEffect(() => {
    void refresh();
    // Another tab may log in or out.
    const onStorage = (event: StorageEvent) => {
      if (event.key === sessionChangeKey) void refresh();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [refresh]);

  return { account, setAccount, refresh, error };
}
