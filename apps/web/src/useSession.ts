import { useEffect, useState } from 'react';
import type { User } from 'oidc-client-ts';
import {
  authManager,
  publicAuth,
  logoutUrl,
  finishSignIn,
  startSignIn,
} from './auth';
const env = import.meta.env ?? {};
export function useSession() {
  const [user, setUser] = useState<User | null>(null),
    [ready, setReady] = useState(false),
    [error, setError] = useState(false);
  const enabled = env.VITE_DEPLOYMENT_ENV === 'aws';
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let dispose = () => {};
    async function load() {
      try {
        const config = publicAuth(env);
        if (!config) throw new Error();
        const manager = authManager(config);
        const changed = (value: User) => {
            if (active) setUser(value.expired ? null : value);
          },
          unloaded = () => {
            if (active) setUser(null);
          };
        manager.events.addUserLoaded(changed);
        manager.events.addUserUnloaded(unloaded);
        manager.events.addAccessTokenExpired(unloaded);
        dispose = () => {
          manager.events.removeUserLoaded(changed);
          manager.events.removeUserUnloaded(unloaded);
          manager.events.removeAccessTokenExpired(unloaded);
        };
        let current;
        if (window.location.pathname === '/auth/callback') {
          try {
            current = await finishSignIn(manager, window.location.href);
          } finally {
            window.history.replaceState(null, '', '/');
          }
        } else current = await manager.getUser();
        if (active) {
          setUser(current && !current.expired ? current : null);
          setReady(true);
        }
      } catch {
        if (active) {
          setError(true);
          setReady(true);
        }
      }
    }
    void load();
    return () => {
      active = false;
      dispose();
    };
  }, [enabled]);
  async function signIn() {
    try {
      const config = publicAuth(env);
      if (!config) throw new Error();
      await startSignIn(authManager(config));
    } catch {
      setError(true);
    }
  }
  async function signOut() {
    try {
      const config = publicAuth(env);
      if (!config) throw new Error();
      await authManager(config).removeUser();
      setUser(null);
      window.location.assign(logoutUrl(config));
    } catch {
      setError(true);
    }
  }
  return {
    enabled,
    user,
    ready: !enabled || ready,
    error,
    signIn,
    register: signIn,
    signOut,
  };
}
export type Session = ReturnType<typeof useSession>;
