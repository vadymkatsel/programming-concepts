import * as Dialog from '@radix-ui/react-dialog';
import {
  AlertCircle,
  ArrowRight,
  CornerDownLeft,
  Hash,
  Loader2,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type MiniSearch from 'minisearch';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { type CourseTheme, countVisibleModules, coursesManifest } from '@/shared/courses/manifest';
import { cn } from '@/shared/lib/cn';
import { useCourseDrawer } from '@/shared/lib/course-drawer';
import { highlightSegments, loadSearchIndex, querySearchIndex } from './searchIndex';
import type { SearchModuleGroup, SearchRecord } from './types';

export interface SearchModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const COURSE_DOT_CLASS: Record<CourseTheme, string> = {
  amber: 'bg-yellow-500',
  emerald: 'bg-emerald-500',
  indigo: 'bg-indigo-500',
  default: 'bg-accent',
};

function HighlightedText({
  text,
  terms,
  className,
}: {
  text: string;
  terms: string[];
  className?: string;
}) {
  const segments = highlightSegments(text, terms);
  return (
    <span className={className}>
      {segments.map((segment, idx) =>
        segment.matched ? (
          <mark key={idx} className="rounded-[3px] bg-accent-soft px-0.5 text-accent">
            {segment.text}
          </mark>
        ) : (
          <span key={idx}>{segment.text}</span>
        ),
      )}
    </span>
  );
}

function getModulePath(courseSlug: string, moduleSlug: string, headingId?: string): string {
  if (headingId) {
    return `/courses/${courseSlug}/${moduleSlug}#${headingId}`;
  }
  if (moduleSlug === 'index') {
    return `/courses/${courseSlug}`;
  }
  return `/courses/${courseSlug}/${moduleSlug}`;
}

function pluralUk(count: number, one: string, few: string, many: string): string {
  const mod100 = count % 100;
  if (mod100 >= 11 && mod100 <= 14) return many;
  const mod10 = count % 10;
  if (mod10 === 1) return one;
  if (mod10 >= 2 && mod10 <= 4) return few;
  return many;
}

interface NavTarget {
  key: string;
  path: string;
}

export function SearchModal({ open, onOpenChange }: SearchModalProps) {
  const navigate = useNavigate();
  const { activeCourseSlug } = useCourseDrawer();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const [query, setQuery] = useState('');
  const [courseFilter, setCourseFilter] = useState<string>('all');
  const [activeIndex, setActiveIndex] = useState(0);
  const [engine, setEngine] = useState<MiniSearch<SearchRecord> | null>(null);
  const [loadState, setLoadState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [retryToken, setRetryToken] = useState(0);

  // Global Cmd+K / Ctrl+K shortcut (including Ctrl+Л on Ukrainian keyboard layout)
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        (event.key.toLowerCase() === 'k' || event.code === 'KeyK')
      ) {
        event.preventDefault();
        onOpenChange(!open);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onOpenChange]);

  // Lazy-load search index strictly when modal is opened for the first time
  useEffect(() => {
    if (!open || engine) return;

    let cancelled = false;
    setLoadState('loading');

    loadSearchIndex()
      .then((loaded) => {
        if (cancelled) return;
        setEngine(loaded);
        setLoadState('ready');
      })
      .catch(() => {
        if (cancelled) return;
        setLoadState('error');
      });

    return () => {
      cancelled = true;
    };
  }, [open, engine, retryToken]);

  const trimmedQuery = query.trim();

  const groups: SearchModuleGroup[] = useMemo(() => {
    if (!engine || !trimmedQuery) return [];
    return querySearchIndex(engine, trimmedQuery, courseFilter, activeCourseSlug);
  }, [engine, trimmedQuery, courseFilter, activeCourseSlug]);

  // Flatten all selectable rows (module rows + nested subsection rows) for keyboard nav
  const { targets, targetIndexByKey } = useMemo(() => {
    const list: NavTarget[] = [];
    const indexMap = new Map<string, number>();
    for (const group of groups) {
      const moduleKey = `mod:${group.key}`;
      indexMap.set(moduleKey, list.length);
      list.push({
        key: moduleKey,
        path: getModulePath(group.courseSlug, group.moduleSlug),
      });
      for (const sub of group.subHits) {
        const subKey = `sub:${sub.id}`;
        indexMap.set(subKey, list.length);
        list.push({
          key: subKey,
          path: getModulePath(group.courseSlug, group.moduleSlug, sub.headingId),
        });
      }
    }
    return { targets: list, targetIndexByKey: indexMap };
  }, [groups]);

  const hasValidQuery = trimmedQuery.length >= 2;
  const activeCourse = useMemo(
    () => coursesManifest.find((c) => c.slug === courseFilter),
    [courseFilter],
  );

  // Reset active selection when query or filter changes
  useEffect(() => {
    setActiveIndex(0);
  }, [trimmedQuery, courseFilter]);

  // Scroll active result into view during keyboard navigation
  useEffect(() => {
    const el = itemRefs.current[activeIndex];
    if (el) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex]);

  const navigateToPath = (path: string) => {
    navigate(path);
    onOpenChange(false);
  };

  const handleInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (!hasValidQuery || targets.length === 0) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % targets.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + targets.length) % targets.length);
    } else if (event.key === 'Enter') {
      const target = targets[activeIndex];
      if (target) {
        event.preventDefault();
        navigateToPath(target.path);
      }
    }
  };

  const handleRetry = () => {
    setRetryToken((prev) => prev + 1);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="pc-modal-overlay fixed inset-0 z-50 bg-black/55 backdrop-blur-[4px]" />
        <Dialog.Content
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            inputRef.current?.focus();
          }}
          className="pc-modal-content fixed top-[10vh] left-1/2 z-50 flex w-[calc(100vw-1.5rem)] max-w-[660px] -translate-x-1/2 flex-col overflow-hidden rounded-[14px] border border-border-glass bg-bg-panel-solid shadow-[0_24px_64px_rgba(0,0,0,0.45)] outline-none sm:top-[12vh] sm:w-[calc(100vw-2rem)]"
        >
          <Dialog.Title className="sr-only">Пошук по курсах</Dialog.Title>

          {/* Search input header */}
          <div className="flex h-12 shrink-0 items-center gap-2.5 border-b border-border-subtle px-3.5 sm:px-4">
            <Search
              size={16}
              strokeWidth={1.85}
              className="shrink-0 text-text-dim"
              aria-hidden="true"
            />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={handleInputKeyDown}
              placeholder="Пошук тем, функцій Python, прикладів..."
              autoComplete="off"
              spellCheck={false}
              className="min-w-0 flex-1 border-none bg-transparent font-sans text-[14.5px] text-text-main placeholder:text-text-dim focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  inputRef.current?.focus();
                }}
                aria-label="Очистити запит"
                className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border border-transparent bg-transparent text-text-dim transition-colors hover:border-border-glass hover:bg-bg-surface-hover hover:text-text-main"
              >
                <X size={14} strokeWidth={1.85} />
              </button>
            )}
          </div>

          {/* Dynamic course filter strip */}
          <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border-subtle px-3 py-2 sm:px-4">
            <span className="inline-flex shrink-0 items-center gap-1 pr-0.5 font-mono text-[11px] text-text-dim">
              <SlidersHorizontal size={12} strokeWidth={1.75} aria-hidden="true" />
              <span>Курс:</span>
            </span>
            <button
              type="button"
              onClick={() => setCourseFilter('all')}
              className={cn(
                'inline-flex h-6.5 cursor-pointer items-center rounded-[6px] border px-2 font-mono text-[11px] font-medium transition-colors',
                courseFilter === 'all'
                  ? 'border-accent-border bg-accent-soft text-accent'
                  : 'border-border-glass bg-transparent text-text-muted hover:bg-bg-surface-hover hover:text-text-main',
              )}
            >
              Усі
            </button>
            {coursesManifest.map((course) => {
              const active = courseFilter === course.slug;
              return (
                <button
                  key={course.slug}
                  type="button"
                  onClick={() => setCourseFilter(course.slug)}
                  className={cn(
                    'inline-flex h-6.5 cursor-pointer items-center gap-1.5 rounded-[6px] border px-2 font-mono text-[11px] font-medium transition-colors',
                    active
                      ? 'border-accent-border bg-accent-soft text-accent'
                      : 'border-border-glass bg-transparent text-text-muted hover:bg-bg-surface-hover hover:text-text-main',
                  )}
                >
                  <span
                    className={cn(
                      'h-1.5 w-1.5 shrink-0 rounded-full',
                      COURSE_DOT_CLASS[course.theme],
                    )}
                    aria-hidden="true"
                  />
                  <span>{course.code}</span>
                </button>
              );
            })}
          </div>

          {/* Results / states body */}
          <div className="max-h-[min(60vh,440px)] overflow-y-auto overscroll-contain p-2">
            {loadState === 'loading' && (
              <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
                <Loader2
                  size={18}
                  strokeWidth={1.85}
                  className="animate-spin text-accent"
                  aria-hidden="true"
                />
                <p className="m-0 font-mono text-[12px] text-text-muted">
                  Завантаження індексу пошуку...
                </p>
              </div>
            )}

            {loadState === 'error' && (
              <div className="flex flex-col items-center justify-center gap-3 px-4 py-10 text-center">
                <AlertCircle
                  size={20}
                  strokeWidth={1.75}
                  className="text-text-dim"
                  aria-hidden="true"
                />
                <div className="space-y-1">
                  <p className="m-0 font-sans text-[13.5px] font-medium text-text-main">
                    Не вдалося завантажити індекс пошуку
                  </p>
                  <p className="m-0 font-sans text-[12.5px] text-text-muted">
                    Перевірте з&apos;єднання та спробуйте ще раз.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleRetry}
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[6px] border border-border-glass bg-bg-surface px-3 font-mono text-[11.5px] font-medium text-text-main transition-colors hover:border-border-glass-hover hover:bg-bg-surface-hover"
                >
                  <RotateCcw size={13} strokeWidth={1.85} />
                  Повторити
                </button>
              </div>
            )}

            {loadState === 'ready' && !hasValidQuery && (
              <div className="space-y-1 p-1">
                <p className="m-0 px-2 pb-1.5 font-mono text-[10.5px] tracking-wider text-text-dim uppercase">
                  Швидкий перехід до курсів
                </p>
                {coursesManifest.map((course) => {
                  const modulesCount = countVisibleModules(course);
                  return (
                    <button
                      key={course.slug}
                      type="button"
                      onClick={() => navigateToPath(`/courses/${course.slug}`)}
                      className="group flex w-full cursor-pointer items-center gap-3 rounded-[8px] border border-transparent bg-transparent px-2.5 py-2 text-left transition-colors hover:border-border-subtle hover:bg-bg-surface-hover"
                    >
                      <span
                        className={cn(
                          'h-2 w-2 shrink-0 rounded-full',
                          COURSE_DOT_CLASS[course.theme],
                        )}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="font-mono text-[11px] font-semibold text-text-muted">
                            {course.code}
                          </span>
                          <span className="truncate font-sans text-[13.5px] font-medium text-text-main">
                            {course.title}
                          </span>
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-[10.5px] text-text-dim tabular-nums">
                        {modulesCount} {pluralUk(modulesCount, 'тема', 'теми', 'тем')}
                      </span>
                      <ArrowRight
                        size={14}
                        strokeWidth={1.75}
                        className="shrink-0 text-text-dim transition-transform group-hover:translate-x-0.5 group-hover:text-accent"
                        aria-hidden="true"
                      />
                    </button>
                  );
                })}
              </div>
            )}

            {loadState === 'ready' && hasValidQuery && groups.length === 0 && (
              <div className="flex flex-col items-center justify-center gap-3 px-4 py-10 text-center">
                <div className="space-y-1">
                  <p className="m-0 font-sans text-[13.5px] font-medium text-text-main">
                    За запитом «{trimmedQuery}» нічого не знайдено
                    {activeCourse ? ` у курсі ${activeCourse.code}` : ''}
                  </p>
                  <p className="m-0 font-sans text-[12.5px] text-text-muted">
                    Спробуйте коротший термін або іншу назву функції.
                  </p>
                </div>
                {courseFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setCourseFilter('all')}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[6px] border border-accent-border bg-accent-soft px-3 font-mono text-[11.5px] font-medium text-accent transition-colors hover:opacity-90"
                  >
                    Шукати в усіх курсах
                  </button>
                )}
              </div>
            )}

            {loadState === 'ready' && hasValidQuery && groups.length > 0 && (
              <div role="listbox" aria-label="Результати пошуку" className="space-y-2">
                {groups.map((group) => {
                  const modKey = `mod:${group.key}`;
                  const modIdx = targetIndexByKey.get(modKey) ?? -1;
                  const isModActive = modIdx === activeIndex;
                  const titleTerms = group.rootHit?.terms ?? group.subHits[0]?.terms ?? [];
                  const moduleExcerpt = group.rootHit?.excerpt || group.fallbackExcerpt;

                  return (
                    <div key={group.key} className="space-y-0.5">
                      {/* Primary module row */}
                      <button
                        ref={(el) => {
                          if (modIdx >= 0) itemRefs.current[modIdx] = el;
                        }}
                        type="button"
                        role="option"
                        aria-selected={isModActive}
                        onMouseEnter={() => {
                          if (modIdx >= 0) setActiveIndex(modIdx);
                        }}
                        onClick={() =>
                          navigateToPath(getModulePath(group.courseSlug, group.moduleSlug))
                        }
                        className={cn(
                          'flex w-full min-w-0 cursor-pointer flex-col gap-1 rounded-[8px] border px-3 py-2 text-left transition-colors',
                          isModActive
                            ? 'border-accent-border bg-accent-soft/60'
                            : 'border-transparent bg-transparent hover:bg-bg-surface',
                        )}
                      >
                        <div className="flex min-w-0 items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-[5px] border border-border-glass bg-bg-surface px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none text-text-muted">
                              <span
                                className={cn(
                                  'h-1.5 w-1.5 rounded-full',
                                  COURSE_DOT_CLASS[group.courseTheme],
                                )}
                                aria-hidden="true"
                              />
                              {group.courseCode}
                            </span>
                            {group.sectionTitle && (
                              <span className="truncate font-mono text-[10.5px] text-text-dim">
                                {group.sectionTitle}
                              </span>
                            )}
                          </div>
                          {isModActive && (
                            <CornerDownLeft
                              size={12}
                              strokeWidth={1.85}
                              className="hidden shrink-0 text-accent sm:inline"
                              aria-hidden="true"
                            />
                          )}
                        </div>

                        <div className="min-w-0 break-words text-[13.5px] font-semibold leading-snug text-text-main">
                          <HighlightedText text={group.moduleTitle} terms={titleTerms} />
                        </div>

                        {moduleExcerpt && (
                          <p
                            className={cn(
                              'm-0 min-w-0 break-words font-sans text-[12px] leading-relaxed',
                              group.rootHit
                                ? 'line-clamp-2 text-text-muted'
                                : 'line-clamp-1 text-text-dim',
                            )}
                          >
                            {group.rootHit ? (
                              <HighlightedText text={moduleExcerpt} terms={group.rootHit.terms} />
                            ) : (
                              moduleExcerpt
                            )}
                          </p>
                        )}
                      </button>

                      {/* Nested subsection rows (max 2) */}
                      {group.subHits.length > 0 && (
                        <div className="ml-3 space-y-0.5 border-l border-border-subtle pl-3">
                          {group.subHits.map((sub) => {
                            const subKey = `sub:${sub.id}`;
                            const subIdx = targetIndexByKey.get(subKey) ?? -1;
                            const isSubActive = subIdx === activeIndex;

                            return (
                              <button
                                key={sub.id}
                                ref={(el) => {
                                  if (subIdx >= 0) itemRefs.current[subIdx] = el;
                                }}
                                type="button"
                                role="option"
                                aria-selected={isSubActive}
                                onMouseEnter={() => {
                                  if (subIdx >= 0) setActiveIndex(subIdx);
                                }}
                                onClick={() =>
                                  navigateToPath(
                                    getModulePath(
                                      group.courseSlug,
                                      group.moduleSlug,
                                      sub.headingId,
                                    ),
                                  )
                                }
                                className={cn(
                                  'flex w-full min-w-0 cursor-pointer flex-col gap-0.5 rounded-[7px] border px-2.5 py-1.5 text-left transition-colors',
                                  isSubActive
                                    ? 'border-accent-border bg-accent-soft/60'
                                    : 'border-transparent bg-transparent hover:bg-bg-surface',
                                )}
                              >
                                <div className="flex min-w-0 items-center justify-between gap-2">
                                  <div className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-medium leading-snug text-text-main">
                                    <Hash
                                      size={11}
                                      strokeWidth={2}
                                      className="shrink-0 text-text-dim"
                                      aria-hidden="true"
                                    />
                                    <HighlightedText
                                      text={sub.heading}
                                      terms={sub.terms}
                                      className="min-w-0 break-words"
                                    />
                                  </div>
                                  {isSubActive && (
                                    <CornerDownLeft
                                      size={11}
                                      strokeWidth={1.85}
                                      className="hidden shrink-0 text-accent sm:inline"
                                      aria-hidden="true"
                                    />
                                  )}
                                </div>
                                {sub.excerpt && (
                                  <p className="m-0 line-clamp-2 min-w-0 break-words font-sans text-[11.5px] leading-relaxed text-text-muted">
                                    <HighlightedText text={sub.excerpt} terms={sub.terms} />
                                  </p>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Slim keyboard hints footer (hidden on small mobile) */}
          <div className="hidden h-8 shrink-0 items-center justify-between border-t border-border-subtle bg-bg-surface px-4 font-mono text-[10.5px] text-text-dim sm:flex">
            <span className="inline-flex items-center gap-1.5">
              <kbd className="rounded-[4px] border border-border-glass bg-bg-panel-solid px-1 py-0.5 text-[9.5px] leading-none">
                ↑↓
              </kbd>
              <span aria-hidden="true">·</span>
              <kbd className="rounded-[4px] border border-border-glass bg-bg-panel-solid px-1 py-0.5 text-[9.5px] leading-none">
                Enter
              </kbd>
            </span>
            {hasValidQuery && loadState === 'ready' && (
              <span className="tabular-nums">
                Знайдено: {groups.length} {pluralUk(groups.length, 'модуль', 'модулі', 'модулів')}
              </span>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
