import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { api } from '../lib/api';
import { session } from '../lib/session';
import type { Store } from '../lib/types';

interface StoreState {
  stores: Store[];
  /** The currently selected store, or null if the merchant has none. */
  store: Store | null;
  loading: boolean;
  error: Error | null;
  select: (id: string) => void;
  /** Add a freshly created store to the list and select it. */
  created: (store: Store) => void;
}

const StoreContext = createContext<StoreState | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(() => session.getStoreId());

  const query = useQuery({ queryKey: ['stores'], queryFn: () => api<Store[]>('/api/stores') });
  const stores = useMemo(() => query.data ?? [], [query.data]);

  // Fall back to the first store when nothing (or a stale id) is saved.
  const store = stores.find((s) => s.id === selectedId) ?? stores[0] ?? null;

  const select = useCallback((id: string) => {
    session.setStoreId(id);
    setSelectedId(id);
  }, []);

  const created = useCallback(
    (s: Store) => {
      queryClient.setQueryData<Store[]>(['stores'], (old) => [...(old ?? []), s]);
      select(s.id);
    },
    [queryClient, select],
  );

  const value = useMemo(
    () => ({ stores, store, loading: query.isLoading, error: query.error, select, created }),
    [stores, store, query.isLoading, query.error, select, created],
  );
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreState {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}
