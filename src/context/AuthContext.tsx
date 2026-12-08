import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, getToken, setToken } from '../lib/api';

export interface User {
  id: string;
  email: string;
  is_guest: boolean;
}

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (email: string, password: string) => Promise<void>;
  tryDemo: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>(null as unknown as AuthContextValue);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!getToken()) { setLoading(false); return; }
    api<{ user: User }>('/auth/me')
      .then(({ user }) => setUser(user))
      .catch(() => setToken(null))
      .finally(() => setLoading(false));
  }, []);

  const startSession = useCallback(async (path: string, body?: unknown) => {
    const res = await api<{ token: string; user: User }>(path, { method: 'POST', body: body ?? {} });
    setToken(res.token);
    setUser(res.user);
  }, []);

  const value: AuthContextValue = {
    user,
    loading,
    login: (email, password) => startSession('/auth/login', { email, password }),
    signup: (email, password) => startSession('/auth/signup', { email, password }),
    tryDemo: () => startSession('/auth/demo'),
    logout: async () => {
      const revocation = api('/auth/logout', { method: 'POST', body: {} });
      setToken(null);
      setUser(null);
      await revocation.catch(() => {});
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  return useContext(AuthContext);
}
