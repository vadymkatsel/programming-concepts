import { useSyncExternalStore } from 'react';

function detectDarkTheme(): boolean {
  if (typeof document === 'undefined') return true;
  const root = document.documentElement;
  if (root.getAttribute('data-printing') === 'true') return false;
  const dataTheme = root.getAttribute('data-theme');
  if (dataTheme === 'light') return false;
  if (dataTheme === 'dark') return true;
  if (root.classList.contains('light')) return false;
  if (root.classList.contains('dark')) return true;
  return true;
}

const listeners = new Set<() => void>();
let sharedObserver: MutationObserver | null = null;
let cachedSnapshot: boolean = detectDarkTheme();

function notifyIfChanged(): void {
  const next = detectDarkTheme();
  if (next === cachedSnapshot) return;
  cachedSnapshot = next;
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);

  if (typeof document !== 'undefined' && sharedObserver === null) {
    cachedSnapshot = detectDarkTheme();
    sharedObserver = new MutationObserver(notifyIfChanged);
    sharedObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme', 'data-printing'],
    });
  }

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && sharedObserver !== null) {
      sharedObserver.disconnect();
      sharedObserver = null;
    }
  };
}

function getSnapshot(): boolean {
  return cachedSnapshot;
}

function getServerSnapshot(): boolean {
  return true;
}

export function useIsDarkTheme(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
