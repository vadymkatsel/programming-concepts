import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LAST_MODULE_STORAGE_KEY,
  type LastModuleRecord,
  readLastModule,
  writeLastModule,
} from './lastModule';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: vi.fn((key: string) => map.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      map.set(key, value);
    }),
    map,
  };
}

const SAMPLE_RECORD: LastModuleRecord = {
  courseSlug: 'be',
  courseCode: 'BE',
  moduleSlug: '01-intro/index',
  title: 'Вступ до Python',
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('lastModule storage helper', () => {
  it('writes and reads back a valid LastModuleRecord', () => {
    const storage = createMemoryStorage();
    vi.stubGlobal('window', { localStorage: storage });

    writeLastModule(SAMPLE_RECORD);
    expect(storage.setItem).toHaveBeenCalledWith(
      LAST_MODULE_STORAGE_KEY,
      JSON.stringify(SAMPLE_RECORD),
    );
    expect(readLastModule()).toEqual(SAMPLE_RECORD);
  });

  it('returns null when storage is empty or JSON is invalid / non-object', () => {
    const storage = createMemoryStorage();
    vi.stubGlobal('window', { localStorage: storage });

    expect(readLastModule()).toBeNull();

    for (const raw of ['not-json', 'null', '123', '"text"', 'true', '[]']) {
      storage.map.set(LAST_MODULE_STORAGE_KEY, raw);
      expect(readLastModule(), `raw: ${raw}`).toBeNull();
    }
  });

  it('returns null for partial, empty-string, or non-string fields', () => {
    const storage = createMemoryStorage();
    vi.stubGlobal('window', { localStorage: storage });

    const invalidPayloads: unknown[] = [
      { courseSlug: 'be', moduleSlug: 'index', title: 'Test' },
      { ...SAMPLE_RECORD, courseSlug: '' },
      { ...SAMPLE_RECORD, courseCode: '   ' },
      { ...SAMPLE_RECORD, moduleSlug: '' },
      { ...SAMPLE_RECORD, title: '' },
      { ...SAMPLE_RECORD, courseCode: 42 },
      { ...SAMPLE_RECORD, title: null },
    ];

    for (const payload of invalidPayloads) {
      storage.map.set(LAST_MODULE_STORAGE_KEY, JSON.stringify(payload));
      expect(readLastModule(), `payload: ${JSON.stringify(payload)}`).toBeNull();
    }
  });

  it('handles missing window gracefully', () => {
    vi.stubGlobal('window', undefined);

    expect(readLastModule()).toBeNull();
    expect(() => writeLastModule(SAMPLE_RECORD)).not.toThrow();
  });

  it('handles throwing localStorage gracefully', () => {
    const throwingStorage = {
      getItem: vi.fn(() => {
        throw new Error('SecurityError');
      }),
      setItem: vi.fn(() => {
        throw new Error('QuotaExceededError');
      }),
    };
    vi.stubGlobal('window', { localStorage: throwingStorage });

    expect(readLastModule()).toBeNull();
    expect(() => writeLastModule(SAMPLE_RECORD)).not.toThrow();
  });
});
