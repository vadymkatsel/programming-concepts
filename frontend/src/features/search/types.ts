import type { CourseTheme } from '@/shared/courses/types';

export interface RawSearchRecord {
  id: number;
  courseSlug: string;
  moduleSlug: string;
  heading?: string;
  headingId?: string;
  text: string;
}

export interface SearchRecord {
  id: number;
  courseSlug: string;
  courseCode: string;
  courseTheme: CourseTheme;
  moduleSlug: string;
  sectionTitle: string;
  moduleTitle: string;
  heading: string;
  headingId: string;
  text: string;
}

export interface TextSegment {
  text: string;
  matched: boolean;
}

export interface SearchHit extends SearchRecord {
  score: number;
  excerpt: string;
  terms: string[];
}

export interface SearchModuleGroup {
  key: string;
  courseSlug: string;
  courseCode: string;
  courseTheme: CourseTheme;
  moduleSlug: string;
  sectionTitle: string;
  moduleTitle: string;
  rootHit: SearchHit | null;
  subHits: SearchHit[];
  bestScore: number;
  fallbackExcerpt: string;
}
