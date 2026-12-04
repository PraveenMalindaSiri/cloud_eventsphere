import { useSyncExternalStore } from 'react';

export type AppDestination = '/' | '/organiser' | '/my-bookings';
export function returnDestination(value: unknown): AppDestination {
  return value === '/organiser' || value === '/my-bookings' ? value : '/';
}
export function callbackDestination(value: unknown): AppDestination {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).join() !== 'returnTo'
  )
    return '/';
  return returnDestination((value as { returnTo: unknown }).returnTo);
}
export function createRouter(browser: Window) {
  let current = browser.location.pathname;
  let position = Number.isSafeInteger(
    browser.history.state?.eventspherePosition,
  )
    ? (browser.history.state.eventspherePosition as number)
    : 0;
  browser.history.replaceState(
    { eventspherePosition: position },
    '',
    browser.location.href,
  );
  const listeners = new Set<() => void>();
  let guard: (() => boolean) | undefined;
  let reverting = false;
  const notify = () => listeners.forEach((fn) => fn());
  const pop = () => {
    const next = browser.history.state?.eventspherePosition as unknown;
    if (reverting) {
      reverting = false;
      return;
    }
    if (guard && !guard()) {
      if (
        typeof next === 'number' &&
        Number.isSafeInteger(next) &&
        next !== position
      ) {
        reverting = true;
        browser.history.go(position - next);
      } else
        browser.history.replaceState(
          { eventspherePosition: position },
          '',
          current,
        );
      return;
    }
    if (typeof next === 'number' && Number.isSafeInteger(next)) position = next;
    current = browser.location.pathname;
    notify();
  };
  browser.addEventListener('popstate', pop);
  return {
    getSnapshot: () => current,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    confirm: () => !guard || guard(),
    setGuard(fn: (() => boolean) | undefined) {
      guard = fn;
      return () => {
        if (guard === fn) guard = undefined;
      };
    },
    navigate(path: string, { replace = false, force = false } = {}) {
      if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\'))
        return false;
      const url = new URL(path, browser.location.origin);
      if (
        url.origin !== browser.location.origin ||
        (!force && guard && !guard())
      )
        return false;
      if (!replace) position++;
      browser.history[replace ? 'replaceState' : 'pushState'](
        { eventspherePosition: position },
        '',
        path,
      );
      current = url.pathname;
      notify();
      return true;
    },
    dispose() {
      browser.removeEventListener('popstate', pop);
      listeners.clear();
      guard = undefined;
    },
  };
}
let router: ReturnType<typeof createRouter> | undefined;
export const browserRouter = () => (router ??= createRouter(window));
const subscribe = (fn: () => void) => browserRouter().subscribe(fn);
const snapshot = () => browserRouter().getSnapshot();
export function usePath() {
  return useSyncExternalStore(subscribe, snapshot, () => '/');
}
export function navigate(
  path: string,
  options?: { replace?: boolean; force?: boolean },
) {
  return browserRouter().navigate(path, options);
}
export function confirmNavigation() {
  return typeof window === 'undefined' || browserRouter().confirm();
}
