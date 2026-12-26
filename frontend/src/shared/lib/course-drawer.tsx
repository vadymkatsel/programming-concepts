import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { coursesManifest } from '@/shared/courses/manifest';

const ACTIVE_COURSE_STORAGE_KEY = 'pc_active_course';
const VALID_SLUGS = new Set<string>(coursesManifest.map((c) => c.slug));

function getDefaultCourseSlug(): string {
  const active = coursesManifest.find((c) => c.status === 'active');
  if (active) return active.slug;
  return coursesManifest[coursesManifest.length - 1]?.slug ?? 'be';
}

function readStoredCourseSlug(): string {
  const fallback = getDefaultCourseSlug();
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(ACTIVE_COURSE_STORAGE_KEY);
    if (raw && VALID_SLUGS.has(raw)) {
      return raw;
    }
  } catch {
    // Ignore storage errors
  }
  return fallback;
}

function hasStoredCourseSlug(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(ACTIVE_COURSE_STORAGE_KEY);
    return Boolean(raw && VALID_SLUGS.has(raw));
  } catch {
    return false;
  }
}

interface CourseDrawerContextValue {
  /** Mobile course syllabus drawer */
  isOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
  toggleDrawer: () => void;

  /** Desktop left Project island */
  projectOpen: boolean;
  setProjectOpen: (open: boolean) => void;
  toggleProjectOpen: () => void;

  /** Desktop right TOC island */
  tocOpen: boolean;
  setTocOpen: (open: boolean) => void;
  toggleTocOpen: () => void;

  /** Last visited / active course slug persisted in localStorage */
  activeCourseSlug: string;
  setActiveCourseSlug: (slug: string) => void;
  /** Sets fallback course from user's assigned group if user hasn't picked one yet */
  setPreferredCourseSlug: (slug: string) => void;
}

const CourseDrawerContext = createContext<CourseDrawerContextValue | null>(null);

export function CourseDrawerProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const [projectOpen, setProjectOpen] = useState(true);
  const [tocOpen, setTocOpen] = useState(true);
  const [activeCourseSlug, setActiveCourseSlugState] = useState<string>(() =>
    readStoredCourseSlug(),
  );

  const openDrawer = useCallback(() => setIsOpen(true), []);
  const closeDrawer = useCallback(() => setIsOpen(false), []);
  const toggleDrawer = useCallback(() => setIsOpen((prev) => !prev), []);

  const toggleProjectOpen = useCallback(() => setProjectOpen((prev) => !prev), []);
  const toggleTocOpen = useCallback(() => setTocOpen((prev) => !prev), []);

  const setActiveCourseSlug = useCallback((slug: string) => {
    if (!VALID_SLUGS.has(slug)) return;
    setActiveCourseSlugState(slug);
    try {
      window.localStorage.setItem(ACTIVE_COURSE_STORAGE_KEY, slug);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const setPreferredCourseSlug = useCallback((slug: string) => {
    if (!VALID_SLUGS.has(slug)) return;
    if (hasStoredCourseSlug()) return;
    setActiveCourseSlugState(slug);
  }, []);

  const value = useMemo(
    () => ({
      isOpen,
      openDrawer,
      closeDrawer,
      toggleDrawer,
      projectOpen,
      setProjectOpen,
      toggleProjectOpen,
      tocOpen,
      setTocOpen,
      toggleTocOpen,
      activeCourseSlug,
      setActiveCourseSlug,
      setPreferredCourseSlug,
    }),
    [
      isOpen,
      openDrawer,
      closeDrawer,
      toggleDrawer,
      projectOpen,
      toggleProjectOpen,
      tocOpen,
      toggleTocOpen,
      activeCourseSlug,
      setActiveCourseSlug,
      setPreferredCourseSlug,
    ],
  );

  return (
    <CourseDrawerContext.Provider value={value}>
      {children}
    </CourseDrawerContext.Provider>
  );
}

export function useCourseDrawer(): CourseDrawerContextValue {
  const ctx = useContext(CourseDrawerContext);
  if (!ctx) {
    throw new Error('useCourseDrawer must be used inside CourseDrawerProvider');
  }
  return ctx;
}
