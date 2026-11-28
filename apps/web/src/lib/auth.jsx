import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { can as canDo } from '@mc/shared';
import { api, setUnauthorizedHandler, tokenStore } from './api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const qc = useQueryClient();
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(!!tokenStore.get());

  // Local sign-out only (used when the server already rejected the session).
  const clearSession = useCallback(() => {
    tokenStore.set(null);
    setUser(null);
    qc.clear();
  }, [qc]);

  /** Sign out: revoke the session on the server (all devices), then clear it locally. */
  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      /* already invalid — still clear locally */
    }
    clearSession();
  }, [clearSession]);

  useEffect(() => {
    setUnauthorizedHandler(clearSession);
    if (!tokenStore.get()) return;
    api.get('/auth/me').then(setUser).catch(clearSession).finally(() => setLoading(false));
  }, [clearSession]);

  const login = useCallback(async (username, password, { remember = false } = {}) => {
    const { token, user: u } = await api.post('/auth/login', { username, password });
    tokenStore.set(token, { remember });
    setUser(u);
    return u;
  }, []);

  const value = useMemo(() => ({ user, loading, login, logout, can: (p) => !!user && canDo(user.role, p) }), [user, loading, login, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
