import { describe, expect, it } from 'vitest';
import { buildMiniSearch, highlightSegments, querySearchIndex } from './searchIndex';
import type { SearchRecord } from './types';

// NOTE: querySearchIndex filters against visibleModuleMetaMap derived from coursesManifest at import time,
// so fixture module slugs below reference real visible entries (be/loops/*, ebd/index).

describe('highlightSegments', () => {
  it('returns empty array for empty text and unmatched segment when no valid terms exist', () => {
    expect(highlightSegments('', ['python'])).toEqual([]);
    expect(highlightSegments('Hello world', [])).toEqual([{ text: 'Hello world', matched: false }]);
    expect(highlightSegments('Hello world', ['a', ' '])).toEqual([
      { text: 'Hello world', matched: false },
    ]);
  });

  it('escapes regex special characters like c++ and [0]', () => {
    expect(highlightSegments('Compare C++ with arr[0] and arr(1)', ['c++', '[0]'])).toEqual([
      { text: 'Compare ', matched: false },
      { text: 'C++', matched: true },
      { text: ' with arr', matched: false },
      { text: '[0]', matched: true },
      { text: ' and arr(1)', matched: false },
    ]);
  });

  it('matches longest terms first to prevent partial shadowing', () => {
    expect(highlightSegments('програмування програм', ['програм', 'програмування'])).toEqual([
      { text: 'програмування', matched: true },
      { text: ' ', matched: false },
      { text: 'програм', matched: true },
    ]);
  });
});

describe('querySearchIndex', () => {
  const records: SearchRecord[] = [
    {
      id: 1,
      courseSlug: 'be',
      courseCode: 'BE',
      courseTheme: 'amber',
      moduleSlug: 'loops/while-loops-ps',
      sectionTitle: 'Цикли: while та for',
      moduleTitle: 'Цикл while: повторення за логічною умовою',
      heading: '',
      headingId: '',
      text: 'Цикл while виконується поки умова істинна. Часто використовується лічильник.',
    },
    {
      id: 2,
      courseSlug: 'be',
      courseCode: 'BE',
      courseTheme: 'amber',
      moduleSlug: 'loops/while-loops-ps',
      sectionTitle: 'Цикли: while та for',
      moduleTitle: 'Цикл while: повторення за логічною умовою',
      heading: 'Умова виходу break',
      headingId: 'умова-виходу-break',
      text: 'Оператор break зупиняє нескінченний цикл while достроково.',
    },
    {
      id: 3,
      courseSlug: 'be',
      courseCode: 'BE',
      courseTheme: 'amber',
      moduleSlug: 'loops/for-loops-ps',
      sectionTitle: 'Цикли: while та for',
      moduleTitle: 'Цикл for та числові послідовності',
      heading: '',
      headingId: '',
      text: 'Цикл for перебирає елементи через range().',
    },
    {
      id: 4,
      courseSlug: 'ebd',
      courseCode: 'EBD',
      courseTheme: 'emerald',
      moduleSlug: 'index',
      sectionTitle: 'Огляд',
      moduleTitle: '👋🏻 Hello, World!',
      heading: '',
      headingId: '',
      text: 'Вступ до великих даних та аналізу економіки на Python.',
    },
    {
      id: 5,
      courseSlug: 'be',
      courseCode: 'BE',
      courseTheme: 'amber',
      moduleSlug: 'nonexistent-hidden-module',
      sectionTitle: 'Прихована',
      moduleTitle: 'Секретний модуль while break',
      heading: '',
      headingId: '',
      text: 'Не повинен потрапляти у результати.',
    },
  ];

  const engine = buildMiniSearch(records);

  it('returns empty array when query has only short or punctuation tokens', () => {
    expect(querySearchIndex(engine, '   ', 'all', 'be')).toEqual([]);
    expect(querySearchIndex(engine, 'a ! ?', 'all', 'be')).toEqual([]);
  });

  it('uses AND matching when both terms appear in the same document', () => {
    const groups = querySearchIndex(engine, 'while break', 'all', 'be');
    expect(groups).toHaveLength(1);
    expect(groups[0].key).toBe('be/loops/while-loops-ps');
    expect(groups[0].rootHit).toBeNull();
    expect(groups[0].subHits).toHaveLength(1);
    expect(groups[0].subHits[0].headingId).toBe('умова-виходу-break');
  });

  it('falls back to OR matching when no document contains all query terms', () => {
    const groups = querySearchIndex(engine, 'нескінченний range', 'all', 'be');
    const keys = groups.map((g) => g.key);
    expect(keys).toContain('be/loops/while-loops-ps');
    expect(keys).toContain('be/loops/for-loops-ps');
  });

  it('filters results by courseFilter and excludes modules not in visible manifest', () => {
    const ebdOnly = querySearchIndex(engine, 'великих', 'ebd', '');
    expect(ebdOnly).toHaveLength(1);
    expect(ebdOnly[0].courseSlug).toBe('ebd');

    const filteredOut = querySearchIndex(engine, 'великих', 'be', '');
    expect(filteredOut).toEqual([]);

    const hidden = querySearchIndex(engine, 'секретний', 'all', 'be');
    expect(hidden).toEqual([]);
  });

  it('groups hits by module, caps subHits at 2, and ranks title matches above body-only matches', () => {
    const rankingRecords: SearchRecord[] = [
      {
        id: 10,
        courseSlug: 'be',
        courseCode: 'BE',
        courseTheme: 'amber',
        moduleSlug: 'loops/for-loops-ps',
        sectionTitle: 'Цикли: while та for',
        moduleTitle: 'Цикл for та числові послідовності',
        heading: '',
        headingId: '',
        text: 'Іноді тут згадується алгоритм пошуку.',
      },
      {
        id: 11,
        courseSlug: 'be',
        courseCode: 'BE',
        courseTheme: 'amber',
        moduleSlug: 'loops/for-loops-ps',
        sectionTitle: 'Цикли: while та for',
        moduleTitle: 'Цикл for та числові послідовності',
        heading: 'Підрозділ 1',
        headingId: 'sub-1',
        text: 'алгоритм',
      },
      {
        id: 12,
        courseSlug: 'be',
        courseCode: 'BE',
        courseTheme: 'amber',
        moduleSlug: 'loops/for-loops-ps',
        sectionTitle: 'Цикли: while та for',
        moduleTitle: 'Цикл for та числові послідовності',
        heading: 'Алгоритм у заголовку',
        headingId: 'sub-2',
        text: 'алгоритм у прикладі',
      },
      {
        id: 13,
        courseSlug: 'be',
        courseCode: 'BE',
        courseTheme: 'amber',
        moduleSlug: 'loops/for-loops-ps',
        sectionTitle: 'Цикли: while та for',
        moduleTitle: 'Цикл for та числові послідовності',
        heading: 'Підрозділ 3',
        headingId: 'sub-3',
        text: 'алгоритм',
      },
      {
        id: 14,
        courseSlug: 'be',
        courseCode: 'BE',
        courseTheme: 'amber',
        moduleSlug: 'loops/while-loops-ps',
        sectionTitle: 'Цикли: while та for',
        moduleTitle: 'Алгоритм та цикл while',
        heading: '',
        headingId: '',
        text: 'Покроковий опис виконання.',
      },
    ];

    const rankingEngine = buildMiniSearch(rankingRecords);
    const groups = querySearchIndex(rankingEngine, 'алгоритм', 'all', 'be');

    expect(groups).toHaveLength(2);
    // Title match in while-loops-ps outranks body/subsection matches in for-loops-ps
    expect(groups[0].key).toBe('be/loops/while-loops-ps');
    expect(groups[0].rootHit).not.toBeNull();

    // for-loops-ps groups rootHit + top 2 subHits (heading match first)
    expect(groups[1].key).toBe('be/loops/for-loops-ps');
    expect(groups[1].rootHit).not.toBeNull();
    expect(groups[1].subHits).toHaveLength(2);
    expect(groups[1].subHits[0].headingId).toBe('sub-2');
    expect(groups[1].bestScore).toBeGreaterThanOrEqual(groups[1].subHits[0].score);
  });
});
