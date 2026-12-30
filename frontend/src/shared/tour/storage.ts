const STORAGE_KEY = 'pc_tours_seen_v1';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function getSeenTours(): Record<string, number> {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return {};
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {};
    }
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed)) {
      return {};
    }
    const validated: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'number' && Number.isFinite(value)) {
        validated[key] = value;
      }
    }
    return validated;
  } catch {
    return {};
  }
}

export function isTourSeen(tourId: string, version: number): boolean {
  const seen = getSeenTours()[tourId];
  return typeof seen === 'number' && seen >= version;
}

export function markTourSeen(tourId: string, version: number): void {
  if (!Number.isFinite(version)) return;
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    const current = getSeenTours();
    current[tourId] = version;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage quota or privacy mode errors.
  }
}

export function resetTourSeen(tourId?: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    if (!tourId) {
      window.localStorage.removeItem(STORAGE_KEY);
      return;
    }
    const current = getSeenTours();
    if (tourId in current) {
      delete current[tourId];
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
    }
  } catch {
    // Ignore storage quota or privacy mode errors.
  }
}
