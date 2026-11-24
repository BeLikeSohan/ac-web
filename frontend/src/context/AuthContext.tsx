import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../lib/api';
import { session } from '../lib/session';
import type { AuthResponse, Merchant } from '../lib/types';

interface AuthState {
  merchant: Merchant | null;
  token: string | null;
  /** True while we verify a stored token with /api/auth/me. */
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (name: string, email: string, password: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [token, setToken] = useState<string | null>(() => session.getToken());
  const [merchant, setMerchant] = useState<Merchant | null>(null);
  const [loading, setLoading] = useState<boolean>(() => session.getToken() !== null);

  // Restore the merchant for a token saved from an earlier visit.
  useEffect(() => {
    if (!token || merchant) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    api<Merchant>('/api/auth/me')
      .then((m) => !cancelled && setMerchant(m))
      .catch(() => {
        // 401 already cleared the session and redirected; other errors: treat as logged out.
        if (!cancelled) {
          session.clear();
          setToken(null);
        }
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [token, merchant]);

  const accept = useCallback((res: AuthResponse) => {
    session.setToken(res.token);
    setMerchant(res.merchant);
    setToken(res.token);
  }, []);

  const login = useCallback(
    async (email: string, password: string) =>
      accept(await api<AuthResponse>('/api/auth/login', { method: 'POST', body: { email, password } })),
    [accept],
  );

  const signup = useCallback(
    async (name: string, email: string, password: string) =>
      accept(await api<AuthResponse>('/api/auth/signup', { method: 'POST', body: { name, email, password } })),
    [accept],
  );

  const logout = useCallback(() => {
    session.clear();
    queryClient.clear();
    setMerchant(null);
    setToken(null);
  }, [queryClient]);

  const value = useMemo(
    () => ({ merchant, token, loading, login, signup, logout }),
    [merchant, token, loading, login, signup, logout],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
