import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { AuthenticatedActor } from '@spotmypic/shared-types';
import type { AcceptInvitationInput, LoginInput } from '@spotmypic/validation';
import { apiClient, tokenStorage } from '../services/api';

interface AuthContextValue {
  actor: AuthenticatedActor | null;
  loading: boolean;
  login: (input: LoginInput) => Promise<AuthenticatedActor>;
  acceptInvitation: (input: AcceptInvitationInput) => Promise<AuthenticatedActor>;
  refreshActor: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [actor, setActor] = useState<AuthenticatedActor | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    async function restore() {
      const access = tokenStorage.getAccessToken();
      const refresh = tokenStorage.getRefreshToken();
      try {
        if (access) {
          const me = await apiClient.getMe();
          if (mounted) setActor(me);
          return;
        }
        if (refresh) {
          const refreshed = await apiClient.refresh(refresh);
          tokenStorage.setTokens(refreshed.tokens.accessToken, refreshed.tokens.refreshToken);
          if (mounted) setActor(refreshed.actor);
        }
      } catch {
        tokenStorage.clear();
        if (mounted) setActor(null);
      } finally {
        if (mounted) setLoading(false);
      }
    }
    void restore();
    return () => {
      mounted = false;
    };
  }, []);

  const login = useCallback(async (input: LoginInput) => {
    const res = await apiClient.login(input);
    tokenStorage.setTokens(res.tokens.accessToken, res.tokens.refreshToken);
    setActor(res.actor);
    return res.actor;
  }, []);

  const acceptInvitation = useCallback(async (input: AcceptInvitationInput) => {
    const res = await apiClient.acceptInvitation(input);
    tokenStorage.setTokens(res.tokens.accessToken, res.tokens.refreshToken);
    setActor(res.actor);
    return res.actor;
  }, []);

  const refreshActor = useCallback(async () => {
    try {
      const me = await apiClient.getMe();
      setActor(me);
    } catch {
      // Ignore transient errors
    }
  }, []);

  const logout = useCallback(async () => {
    const refresh = tokenStorage.getRefreshToken();
    try {
      if (refresh) {
        await apiClient.logout(refresh);
      }
    } finally {
      tokenStorage.clear();
      setActor(null);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{ actor, loading, login, acceptInvitation, refreshActor, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
