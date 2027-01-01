import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computePopoverPosition, type RectLike } from './engine';
import { getSeenTours, isTourSeen, markTourSeen, resetTourSeen } from './storage';

const STORAGE_KEY = 'pc_tours_seen_v1';

function rect(left: number, top: number, width: number, height: number): RectLike {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
  };
}

function createMemoryStorage(initial: Record<string, string> = {}) {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    getItem: vi.fn((key: string) => data.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      data.set(key, value);
    }),
    removeItem: vi.fn((key: string) => {
      data.delete(key);
    }),
  };
}

describe('computePopoverPosition', () => {
  const viewport = { width: 1200, height: 800 };
  const popover = { width: 300, height: 160 };

  it('prefers bottom for auto placement when there is enough space', () => {
    const pos = computePopoverPosition(rect(450, 200, 100, 40), popover, viewport, 'auto');
    expect(pos).toEqual({
      placement: 'bottom',
      top: 254,
      left: 350,
    });
  });

  it('flips preferred side to opposite when near viewport edges', () => {
    // Near bottom edge -> bottom flips to top
    expect(computePopoverPosition(rect(450, 720, 100, 40), popover, viewport, 'bottom')).toEqual({
      placement: 'top',
      top: 546,
      left: 350,
    });

    // Near top edge -> top flips to bottom
    expect(computePopoverPosition(rect(450, 20, 100, 40), popover, viewport, 'top')).toEqual({
      placement: 'bottom',
      top: 74,
      left: 350,
    });

    // Near right edge -> right flips to left
    expect(computePopoverPosition(rect(1080, 300, 100, 40), popover, viewport, 'right')).toEqual({
      placement: 'left',
      top: 240,
      left: 766,
    });

    // Near left edge -> left flips to right
    expect(computePopoverPosition(rect(20, 300, 100, 40), popover, viewport, 'left')).toEqual({
      placement: 'right',
      top: 240,
      left: 134,
    });
  });

  it('falls back to perpendicular side when preferred and opposite do not fit', () => {
    const shortViewport = { width: 900, height: 220 };
    const tallTarget = rect(100, 40, 80, 140);
    const pos = computePopoverPosition(tallTarget, { width: 280, height: 150 }, shortViewport, 'top');
    expect(pos.placement).toBe('right');
    expect(pos.left).toBe(194);
    expect(pos.top).toBe(35);
  });

  it('clamps coordinates inside viewport margin on small screens', () => {
    const mobileViewport = { width: 360, height: 640 };
    const widePopover = { width: 320, height: 200 };

    const leftEdgePos = computePopoverPosition(rect(0, 100, 40, 40), widePopover, mobileViewport);
    expect(leftEdgePos.left).toBe(12);

    const rightEdgePos = computePopoverPosition(
      rect(320, 100, 40, 40),
      widePopover,
      mobileViewport,
    );
    expect(rightEdgePos.left).toBe(28);
  });

  it('picks side with best clearance and clamps safely when no side fits', () => {
    const tinyViewport = { width: 260, height: 200 };
    const bigPopover = { width: 300, height: 180 };
    const pos = computePopoverPosition(rect(20, 150, 100, 40), bigPopover, tinyViewport, 'bottom');

    expect(pos.placement).toBe('top');
    expect(pos.left).toBe(12);
    expect(pos.top).toBe(12);
  });
});

describe('tour storage', () => {
  let storage: ReturnType<typeof createMemoryStorage>;

  beforeEach(() => {
    storage = createMemoryStorage();
    vi.stubGlobal('window', { localStorage: storage });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns empty map when window is undefined', () => {
    vi.unstubAllGlobals();
    vi.stubGlobal('window', undefined);
    expect(getSeenTours()).toEqual({});
    expect(isTourSeen('home', 1)).toBe(false);
    expect(() => markTourSeen('home', 1)).not.toThrow();
    expect(() => resetTourSeen('home')).not.toThrow();
  });

  it('persists, checks, and resets seen tour versions', () => {
    expect(getSeenTours()).toEqual({});
    expect(isTourSeen('reader', 1)).toBe(false);

    markTourSeen('reader', 2);
    markTourSeen('defenses', 1);

    expect(getSeenTours()).toEqual({ reader: 2, defenses: 1 });
    expect(isTourSeen('reader', 1)).toBe(true);
    expect(isTourSeen('reader', 2)).toBe(true);
    expect(isTourSeen('reader', 3)).toBe(false);
    expect(isTourSeen('missing', 1)).toBe(false);

    // Non-finite versions are ignored
    markTourSeen('bad', Number.NaN);
    markTourSeen('inf', Number.POSITIVE_INFINITY);
    expect(getSeenTours()).toEqual({ reader: 2, defenses: 1 });

    // Resetting an unknown tour does not write back
    const callsBefore = storage.setItem.mock.calls.length;
    resetTourSeen('nonexistent');
    expect(storage.setItem).toHaveBeenCalledTimes(callsBefore);

    // Resetting a single tour preserves the rest
    resetTourSeen('reader');
    expect(getSeenTours()).toEqual({ defenses: 1 });

    // Resetting all tours clears the storage key
    resetTourSeen();
    expect(storage.removeItem).toHaveBeenCalledWith(STORAGE_KEY);
    expect(getSeenTours()).toEqual({});
  });

  it('returns empty object for malformed or non-object JSON payloads', () => {
    const invalidValues = ['{not-json', '[]', '"str"', 'null', '42', 'true'];
    for (const raw of invalidValues) {
      storage.data.set(STORAGE_KEY, raw);
      expect(getSeenTours(), `raw: ${raw}`).toEqual({});
    }
  });

  it('filters out non-numeric or non-finite version values', () => {
    storage.data.set(
      STORAGE_KEY,
      JSON.stringify({
        valid: 3,
        zero: 0,
        str: '2',
        nil: null,
        bool: true,
        obj: { v: 1 },
      }),
    );

    expect(getSeenTours()).toEqual({ valid: 3, zero: 0 });
  });

  it('handles throwing localStorage gracefully', () => {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => {
          throw new Error('SecurityError');
        },
        setItem: () => {
          throw new Error('QuotaExceededError');
        },
        removeItem: () => {
          throw new Error('SecurityError');
        },
      },
    });

    expect(getSeenTours()).toEqual({});
    expect(isTourSeen('home', 1)).toBe(false);
    expect(() => markTourSeen('home', 1)).not.toThrow();
    expect(() => resetTourSeen('home')).not.toThrow();
    expect(() => resetTourSeen()).not.toThrow();
  });
});
