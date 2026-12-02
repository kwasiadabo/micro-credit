import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { can as canDo } from '@mc/shared';
import { api, setUnauthorizedHandler, tokenStore } from './api.js';

const AuthContext = createContext(null);

// Last signed-in user, so the field app can open with no signal. Cleared on sign-out.
const USER_KEY = 'mc.user';
const cachedUser = {
  get: () => { try { return JSON.parse(localStorage.getItem(USER_KEY) ?? 'null'); } catch { return null; } },
  set: (u) => { try { if (u) localStorage.setItem(USER_KEY, JSON.stringify(u)); else localStorage.removeItem(USER_KEY); } catch { /* storage blocked */ } },
};

export function AuthProvider({ children }) {
  const qc = useQueryClient();
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(!!tokenStore.get());

  // Local sign-out only (used when the server already rejected the session).
  const clearSession = useCallback(() => {
    tokenStore.set(null);
    cachedUser.set(null);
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
    api
      .get('/auth/me')
      .then((u) => { cachedUser.set(u); setUser(u); })
      .catch((err) => {
        // No connection (no HTTP status): keep working offline as the last signed-in user.
        const offline = !err?.status && cachedUser.get();
        if (offline) setUser({ ...offline, offline: true });
        else clearSession();
      })
      .finally(() => setLoading(false));
  }, [clearSession]);

  /** Start a session from a sign-in result ({ token, user }). */
  const begin = useCallback(({ token, user: u }, { remember = false } = {}) => {
    tokenStore.set(token, { remember });
    cachedUser.set(u);
    setUser(u);
    return u;
  }, []);

  /**
   * Password step. Returns the user when signed in, or { mfa: 'VERIFY' | 'ENROL', mfaToken } when a code from an
   * authenticator app is needed (or must first be set up).
   */
  const login = useCallback(async (username, password, { remember = false } = {}) => {
    const r = await api.post('/auth/login', { username, password });
    if (r.mfa) return r;
    return begin(r, { remember });
  }, [begin]);

  const refresh = useCallback(async () => {
    const u = await api.get('/auth/me');
    cachedUser.set(u);
    setUser(u);
    return u;
  }, []);

  const value = useMemo(() => ({ user, loading, login, begin, refresh, logout, can: (p) => !!user && canDo(user.role, p) }), [user, loading, login, begin, refresh, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
