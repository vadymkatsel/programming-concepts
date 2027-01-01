import MiniSearch, { type SearchResult } from 'minisearch';
import {
  type CourseSection,
  type CourseStatus,
  type CourseTheme,
  coursesManifest,
  getVisibleSections,
} from '@/shared/courses/manifest';
import type {
  RawSearchRecord,
  SearchHit,
  SearchModuleGroup,
  SearchRecord,
  TextSegment,
} from './types';

interface ModuleLookupMeta {
  courseCode: string;
  courseTheme: CourseTheme;
  courseStatus: CourseStatus;
  sectionTitle: string;
  moduleTitle: string;
}

const MAX_MODULE_GROUPS = 10;
const MAX_SUB_HITS_PER_MODULE = 2;
const EXCERPT_LENGTH = 155;

let indexPromise: Promise<MiniSearch<SearchRecord>> | null = null;
const rootTextByModuleKey = new Map<string, string>();

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}_]+/u)
    .filter((token) => token.length >= 2);
}

function buildVisibleModuleMetaMap(): Map<string, ModuleLookupMeta> {
  const map = new Map<string, ModuleLookupMeta>();

  const walk = (
    sections: CourseSection[],
    courseSlug: string,
    courseCode: string,
    courseTheme: CourseTheme,
    courseStatus: CourseStatus,
  ) => {
    for (const section of sections) {
      for (const item of section.items) {
        map.set(`${courseSlug}/${item.slug}`, {
          courseCode,
          courseTheme,
          courseStatus,
          sectionTitle: section.title,
          moduleTitle: item.title,
        });
      }
      if (section.subsections) {
        walk(section.subsections, courseSlug, courseCode, courseTheme, courseStatus);
      }
    }
  };

  for (const course of coursesManifest) {
    walk(
      getVisibleSections(course.sections),
      course.slug,
      course.code,
      course.theme,
      course.status,
    );
  }

  return map;
}

const visibleModuleMetaMap = buildVisibleModuleMetaMap();

export function buildMiniSearch(records: SearchRecord[]): MiniSearch<SearchRecord> {
  const engine = new MiniSearch<SearchRecord>({
    idField: 'id',
    fields: ['moduleTitle', 'heading', 'sectionTitle', 'moduleSlugTokens', 'text'],
    storeFields: [
      'courseSlug',
      'courseCode',
      'courseTheme',
      'moduleSlug',
      'heading',
      'headingId',
      'text',
    ],
    // Prevent subsection chunks from inheriting fake title/section/slug boost from their parent module
    // Note: MiniSearch also passes stored fields through extractField, so read moduleTitle/sectionTitle
    // from `visibleModuleMetaMap` when re-ranking and building UI groups, and keep `moduleSlug` intact
    // by indexing slug tokens via the virtual `moduleSlugTokens` field.
    extractField: (doc, fieldName) => {
      if (fieldName === 'moduleTitle' || fieldName === 'sectionTitle') {
        return doc.headingId ? '' : doc[fieldName];
      }
      if (fieldName === 'moduleSlugTokens') {
        return doc.headingId ? '' : doc.moduleSlug;
      }
      return String(doc[fieldName as keyof SearchRecord] ?? '');
    },
    tokenize,
    processTerm: (term) => (term.length >= 2 ? term.toLowerCase() : null),
  });

  engine.addAll(records);
  return engine;
}

/**
 * Lazy-loads `search-index.json` once on first search interaction.
 * Resets cached Promise on error so the user can retry without reloading the page.
 */
export function loadSearchIndex(): Promise<MiniSearch<SearchRecord>> {
  if (!indexPromise) {
    const baseUrl = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');
    indexPromise = fetch(`${baseUrl}search-index.json`)
      .then((res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return res.json() as Promise<RawSearchRecord[]>;
      })
      .then((rawRecords) => {
        rootTextByModuleKey.clear();
        const hydratedRecords: SearchRecord[] = [];
        for (const rec of rawRecords) {
          const moduleKey = `${rec.courseSlug}/${rec.moduleSlug}`;
          const meta = visibleModuleMetaMap.get(moduleKey);
          if (!meta) continue;

          const heading = rec.heading ?? '';
          const headingId = rec.headingId ?? '';
          if (!headingId && rec.text) {
            rootTextByModuleKey.set(moduleKey, rec.text);
          }

          hydratedRecords.push({
            id: rec.id,
            courseSlug: rec.courseSlug,
            courseCode: meta.courseCode,
            courseTheme: meta.courseTheme,
            moduleSlug: rec.moduleSlug,
            sectionTitle: meta.sectionTitle,
            moduleTitle: meta.moduleTitle,
            heading,
            headingId,
            text: rec.text,
          });
        }
        return buildMiniSearch(hydratedRecords);
      })
      .catch((err) => {
        indexPromise = null;
        throw err;
      });
  }
  return indexPromise;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildExcerpt(text: string, terms: string[]): string {
  const cleaned = text.trim();
  if (!cleaned) return '';
  if (cleaned.length <= EXCERPT_LENGTH) return cleaned;

  const lower = cleaned.toLowerCase();
  let matchIndex = -1;

  for (const term of terms) {
    const idx = lower.indexOf(term.toLowerCase());
    if (idx !== -1 && (matchIndex === -1 || idx < matchIndex)) {
      matchIndex = idx;
    }
  }

  if (matchIndex === -1) {
    const slice = cleaned.slice(0, EXCERPT_LENGTH);
    const lastSpace = slice.lastIndexOf(' ');
    const cut = lastSpace >= EXCERPT_LENGTH * 0.7 ? slice.slice(0, lastSpace) : slice;
    return `${cut.trim()}…`;
  }

  const startRaw = Math.max(0, matchIndex - 42);
  let start = startRaw;
  if (startRaw > 0) {
    const nextSpace = cleaned.indexOf(' ', startRaw);
    if (nextSpace !== -1 && nextSpace < matchIndex) {
      start = nextSpace + 1;
    }
  }

  const endRaw = Math.min(cleaned.length, start + EXCERPT_LENGTH);
  let end = endRaw;
  if (endRaw < cleaned.length) {
    const prevSpace = cleaned.lastIndexOf(' ', endRaw);
    if (prevSpace > matchIndex + 10) {
      end = prevSpace;
    }
  }

  const prefix = start > 0 ? '…' : '';
  const suffix = end < cleaned.length ? '…' : '';
  return `${prefix}${cleaned.slice(start, end).trim()}${suffix}`;
}

export function highlightSegments(text: string, rawTerms: string[]): TextSegment[] {
  if (!text) return [];
  const uniqueTerms = Array.from(
    new Set(rawTerms.map((term) => term.trim().toLowerCase()).filter((term) => term.length >= 2)),
  ).sort((a, b) => b.length - a.length);

  if (uniqueTerms.length === 0) {
    return [{ text, matched: false }];
  }

  const pattern = uniqueTerms.map(escapeRegExp).join('|');
  const regex = new RegExp(`(${pattern})`, 'giu');
  const parts = text.split(regex);
  const segments: TextSegment[] = [];

  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (!part) continue;
    segments.push({
      text: part,
      matched: i % 2 === 1,
    });
  }

  return segments;
}

function rerankScore(
  baseScore: number,
  rec: SearchRecord,
  meta: ModuleLookupMeta,
  normalizedPhrase: string,
  hasMultiTokenPhrase: boolean,
  courseFilter: string,
  activeCourseSlug: string,
): number {
  let score = baseScore;

  // 1. Exact phrase boost (use authoritative metadata from `meta`, since `extractField` blanks subsection titles)
  if (hasMultiTokenPhrase && normalizedPhrase) {
    const inTitleOrHeading =
      meta.moduleTitle.toLowerCase().includes(normalizedPhrase) ||
      rec.heading.toLowerCase().includes(normalizedPhrase);
    if (inTitleOrHeading) {
      score *= 2.0;
    } else if (
      meta.sectionTitle.toLowerCase().includes(normalizedPhrase) ||
      rec.text.toLowerCase().includes(normalizedPhrase)
    ) {
      score *= 1.6;
    }
  }

  // 2. Active course context boost
  if (courseFilter === 'all' && activeCourseSlug && rec.courseSlug === activeCourseSlug) {
    score *= 1.35;
  }

  // 3. Active vs legacy / completed course weighting
  if (rec.moduleSlug.startsWith('legacy/')) {
    score *= 0.65;
  }
  if (
    courseFilter === 'all' &&
    meta.courseStatus === 'done' &&
    rec.courseSlug !== activeCourseSlug
  ) {
    score *= 0.85;
  }

  return score;
}

function toSearchHit(
  result: SearchResult,
  meta: ModuleLookupMeta,
  queryTokens: string[],
  adjustedScore: number,
): SearchHit {
  const rec = result as unknown as SearchRecord;
  const combinedTerms = Array.from(new Set([...queryTokens, ...(result.terms ?? [])]));
  return {
    id: rec.id,
    courseSlug: rec.courseSlug,
    courseCode: meta.courseCode,
    courseTheme: meta.courseTheme,
    moduleSlug: rec.moduleSlug,
    sectionTitle: meta.sectionTitle,
    moduleTitle: meta.moduleTitle,
    heading: rec.heading,
    headingId: rec.headingId,
    text: rec.text,
    score: adjustedScore,
    terms: combinedTerms,
    excerpt: buildExcerpt(rec.text, combinedTerms),
  };
}

export function querySearchIndex(
  engine: MiniSearch<SearchRecord>,
  rawQuery: string,
  courseFilter: string,
  activeCourseSlug: string,
): SearchModuleGroup[] {
  const trimmed = rawQuery.trim();
  const queryTokens = tokenize(trimmed);
  if (queryTokens.length === 0) return [];

  const filterFn = (result: SearchResult) => {
    const slug = String(result.courseSlug ?? '');
    const moduleSlug = String(result.moduleSlug ?? '');
    if (!visibleModuleMetaMap.has(`${slug}/${moduleSlug}`)) return false;
    if (courseFilter !== 'all' && slug !== courseFilter) return false;
    return true;
  };

  const baseOptions = {
    boost: { moduleTitle: 4, heading: 3, sectionTitle: 2, moduleSlugTokens: 2.5, text: 1 },
    prefix: true,
    fuzzy: 0.2,
    filter: filterFn,
  };

  let results = engine.search(trimmed, { ...baseOptions, combineWith: 'AND' });

  if (results.length === 0 && queryTokens.length > 1) {
    results = engine.search(trimmed, { ...baseOptions, combineWith: 'OR' });
  }

  const normalizedPhrase = trimmed.replace(/\s+/g, ' ').toLowerCase();
  const hasMultiTokenPhrase = queryTokens.length >= 2;

  const grouped = new Map<
    string,
    {
      courseSlug: string;
      courseCode: string;
      courseTheme: CourseTheme;
      moduleSlug: string;
      sectionTitle: string;
      moduleTitle: string;
      rootHit: SearchHit | null;
      subHits: SearchHit[];
    }
  >();

  for (const res of results) {
    const rec = res as unknown as SearchRecord;
    const key = `${rec.courseSlug}/${rec.moduleSlug}`;
    const meta = visibleModuleMetaMap.get(key);
    if (!meta) continue;

    const adjustedScore = rerankScore(
      res.score,
      rec,
      meta,
      normalizedPhrase,
      hasMultiTokenPhrase,
      courseFilter,
      activeCourseSlug,
    );
    const hit = toSearchHit(res, meta, queryTokens, adjustedScore);

    let bucket = grouped.get(key);
    if (!bucket) {
      bucket = {
        courseSlug: hit.courseSlug,
        courseCode: meta.courseCode,
        courseTheme: meta.courseTheme,
        moduleSlug: hit.moduleSlug,
        sectionTitle: meta.sectionTitle,
        moduleTitle: meta.moduleTitle,
        rootHit: null,
        subHits: [],
      };
      grouped.set(key, bucket);
    }

    if (!hit.headingId) {
      if (!bucket.rootHit || hit.score > bucket.rootHit.score) {
        bucket.rootHit = hit;
      }
    } else {
      bucket.subHits.push(hit);
    }
  }

  const groups: SearchModuleGroup[] = [];
  for (const [key, bucket] of grouped) {
    bucket.subHits.sort((a, b) => b.score - a.score);
    const topSubHits = bucket.subHits.slice(0, MAX_SUB_HITS_PER_MODULE);
    const bestScore = Math.max(bucket.rootHit?.score ?? 0, topSubHits[0]?.score ?? 0);

    const rawRootText = rootTextByModuleKey.get(key) ?? '';
    const firstSubText = topSubHits[0]?.text ?? '';
    const duplicatesFirstSub =
      Boolean(rawRootText) &&
      Boolean(firstSubText) &&
      firstSubText.startsWith(rawRootText.slice(0, 80));

    const fallbackExcerpt =
      !bucket.rootHit && rawRootText && !duplicatesFirstSub ? buildExcerpt(rawRootText, []) : '';

    groups.push({
      key,
      courseSlug: bucket.courseSlug,
      courseCode: bucket.courseCode,
      courseTheme: bucket.courseTheme,
      moduleSlug: bucket.moduleSlug,
      sectionTitle: bucket.sectionTitle,
      moduleTitle: bucket.moduleTitle,
      rootHit: bucket.rootHit,
      subHits: topSubHits,
      bestScore,
      fallbackExcerpt,
    });
  }

  groups.sort((a, b) => b.bestScore - a.bestScore);
  return groups.slice(0, MAX_MODULE_GROUPS);
}
