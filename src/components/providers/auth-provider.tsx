"use client";

/**
 * FinApp web — the session.
 *
 * The backend keeps the tokens in httpOnly cookies, so this holds only what the interface needs:
 * the signed-in account, whether the check has finished, and whether the instance still waits for
 * its first user (the initial setup). A refresh on mount restores the session after a reload.
 */

import { useRouter } from "next/navigation";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { rememberLocale } from "@/i18n/remember-locale";
import { API_BASE, api } from "@/lib/api";

export interface AuthUser {
  id: number;
  login: string;
  role: string;
  language?: string;
  base_currency?: string;
  [key: string]: unknown;
}

interface AuthValue {
  user: AuthUser | null;
  checked: boolean;
  setupRequired: boolean;
  signIn: (
    login: string,
    password: string,
    totpCode?: string,
    backupCode?: string,
    trustDevice?: boolean,
  ) => Promise<AuthUser>;
  /** The first run: creates the administrator (only while the instance has no account). */
  setup: (login: string, email: string, password: string, language: string) => Promise<void>;
  /** Creates an account from an invitation link. */
  acceptInvite: (
    code: string,
    login: string,
    email: string,
    password: string,
    language: string,
  ) => Promise<void>;
  signOut: () => Promise<void>;
  reload: () => Promise<void>;
}

const AuthContext = createContext<AuthValue>({
  user: null,
  checked: false,
  setupRequired: false,
  signIn: async () => ({}) as AuthUser,
  setup: async () => {},
  acceptInvite: async () => {},
  signOut: async () => {},
  reload: async () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [setupRequired, setSetupRequired] = useState<boolean | null>(null);

  // The refresh cookie is the only way to learn who is signed in after a reload.
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const data = await api<{ user: AuthUser }>("/auth/refresh", { method: "POST" });
        if (active) setUser(data.user);
      } catch (error) {
        // A network failure is not a logout: fetch rejects with TypeError, an auth rejection does not.
        if (active && !(error instanceof TypeError)) setUser(null);
      } finally {
        if (active) setSessionChecked(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      let required = false;
      try {
        const res = await fetch(`${API_BASE}/auth/setup-required`, { cache: "no-store" });
        if (res.ok) {
          const data = (await res.json()) as { required?: boolean };
          required = data.required === true;
        }
      } catch {
        // Keep sign-in available if the setup check fails.
      }
      // A late response cannot reopen setup after successful registration or sign-in.
      if (active) setSetupRequired((current) => current ?? required);
    })();
    return () => {
      active = false;
    };
  }, []);

  const signIn = useCallback<AuthValue["signIn"]>(
    async (login, password, totpCode, backupCode, trustDevice) => {
      const body: Record<string, string | boolean> = { login, password };
      if (totpCode) body.totp_code = totpCode;
      if (backupCode) body.backup_code = backupCode;
      if (trustDevice !== undefined) body.trust_device = trustDevice;
      const data = await api<{ user: AuthUser }>("/auth/login", { method: "POST", body });
      setUser(data.user);
      setSetupRequired(false);
      if (data.user?.language) {
        await rememberLocale(data.user.language);
        router.refresh();
      }
      return data.user;
    },
    [router],
  );

  const setup = useCallback<AuthValue["setup"]>(async (login, email, password, language) => {
    await api("/setup", { method: "POST", body: { login, email, password, language } });
    setSetupRequired(false);
  }, []);

  const acceptInvite = useCallback<AuthValue["acceptInvite"]>(
    async (code, login, email, password, language) => {
      await api(`/invite/${encodeURIComponent(code)}`, {
        method: "POST",
        body: { login, email, password, language },
      });
    },
    [],
  );

  const signOut = useCallback<AuthValue["signOut"]>(async () => {
    // Unsubscribe this browser's push endpoint first (the HomeHub pattern): the row
    // belongs to this account, and a later different account in the same browser
    // reassigns it on subscribe either way.
    try {
      if ("serviceWorker" in navigator) {
        const registration = await navigator.serviceWorker.getRegistration("/sw.js");
        const subscription = await registration?.pushManager.getSubscription();
        if (subscription) {
          await api("/unsubscribe", { method: "POST", body: { endpoint: subscription.endpoint } });
          await subscription.unsubscribe();
        }
      }
    } catch {
      // Signing out must remain possible when push is unavailable.
    }
    await api("/users/logout", { method: "POST" });
    setUser(null);
    window.localStorage.removeItem("base_currency");
    router.replace("/login");
  }, [router]);

  const reload = useCallback<AuthValue["reload"]>(async () => {
    const me = await api<AuthUser>("/users/me");
    setUser(me);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        checked: sessionChecked && setupRequired !== null,
        setupRequired: setupRequired === true,
        signIn,
        setup,
        acceptInvite,
        signOut,
        reload,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthValue {
  return useContext(AuthContext);
}
