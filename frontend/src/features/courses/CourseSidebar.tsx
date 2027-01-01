import * as Collapsible from '@radix-ui/react-collapsible';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  PanelLeftOpen,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  type CourseMeta,
  type CourseSection,
  type CourseTheme,
  coursesManifest,
  getVisibleSections,
} from '@/shared/courses/manifest';
import { cn } from '@/shared/lib/cn';
import { useCourseDrawer } from '@/shared/lib/course-drawer';
import { Button } from '@/shared/ui';

interface CourseSidebarProps {
  course: CourseMeta;
  activeModule: string;
  showHidden?: boolean;
}

const COURSE_DOT_COLOR: Record<CourseTheme, string> = {
  amber: '#eab308',
  emerald: '#10b981',
  indigo: '#6366f1',
  default: 'var(--accent-color)',
};

function sectionContainsModule(section: CourseSection, activeModule: string): boolean {
  if (section.items.some((item) => item.slug === activeModule)) {
    return true;
  }
  if (section.subsections) {
    return section.subsections.some((sub) => sectionContainsModule(sub, activeModule));
  }
  return false;
}

function getNonEmptySections(sections: CourseSection[]): CourseSection[] {
  const result: CourseSection[] = [];
  for (const section of sections) {
    const subsections = section.subsections ? getNonEmptySections(section.subsections) : undefined;
    const hasSubsections = Boolean(subsections && subsections.length > 0);
    if (section.items.length === 0 && !hasSubsections) {
      continue;
    }
    result.push({
      title: section.title,
      items: section.items,
      ...(hasSubsections ? { subsections } : {}),
    });
  }
  return result;
}

function countModules(sections: CourseSection[]): number {
  return sections.reduce((sum, sec) => {
    const nested = sec.subsections ? countModules(sec.subsections) : 0;
    return sum + sec.items.length + nested;
  }, 0);
}

interface CourseSectionNodeProps {
  courseSlug: string;
  section: CourseSection;
  activeModule: string;
  depth?: number;
  onNavigate: () => void;
}

function CourseSectionNode({
  courseSlug,
  section,
  activeModule,
  depth = 0,
  onNavigate,
}: CourseSectionNodeProps) {
  const hasActiveChild = sectionContainsModule(section, activeModule);
  // UX-01: Collapse all sections by default (collapse-level: 1),
  // opening ONLY the section (and parent section for nested subsections) containing activeModule.
  const [open, setOpen] = useState<boolean>(hasActiveChild);

  useEffect(() => {
    setOpen(hasActiveChild);
  }, [hasActiveChild, activeModule]);

  if (!section.title) {
    return (
      <div className="flex flex-col gap-0.5">
        {section.items.map((item) => {
          const isActive = activeModule === item.slug;
          const target =
            item.slug === 'index'
              ? `/courses/${courseSlug}`
              : `/courses/${courseSlug}/${item.slug}`;

          return (
            <Link
              key={item.slug}
              to={target}
              onClick={onNavigate}
              className={cn(
                'flex items-center gap-2 rounded-[6px] px-2.5 py-1.5 font-sans text-[13px] leading-snug no-underline transition-colors duration-150',
                isActive
                  ? 'bg-accent-soft font-medium text-accent'
                  : 'text-text-muted hover:bg-bg-surface-hover hover:text-text-main',
                !item.visible && 'opacity-70',
              )}
            >
              <span
                className={cn(
                  'h-1.5 w-1.5 shrink-0 rounded-full',
                  isActive ? 'bg-accent' : 'bg-border-glass-hover',
                )}
              />
              <span className="min-w-0 flex-1 truncate">{item.title}</span>
              {!item.visible && (
                <span
                  className="inline-flex shrink-0 text-text-dim"
                  role="img"
                  aria-label="Приховано від студентів"
                  title="Приховано від студентів"
                >
                  <EyeOff size={12} strokeWidth={1.75} aria-hidden />
                </span>
              )}
            </Link>
          );
        })}
      </div>
    );
  }

  return (
    <Collapsible.Root open={open} onOpenChange={setOpen} className="flex flex-col">
      <Collapsible.Trigger asChild>
        <button
          type="button"
          className={cn(
            'group flex w-full cursor-pointer items-center gap-1.5 rounded-[6px] px-2 py-1.5 text-left font-mono text-[11px] font-semibold tracking-tight transition-colors duration-150 hover:bg-bg-surface hover:text-text-main',
            hasActiveChild ? 'text-text-main' : 'text-text-muted',
            depth > 0 && 'pl-2.5 font-medium',
          )}
        >
          <ChevronRight
            size={13}
            strokeWidth={2}
            className={cn(
              'shrink-0 text-text-dim transition-transform duration-150',
              open && 'rotate-90 text-accent',
            )}
          />
          <span className="line-clamp-2 leading-snug">{section.title}</span>
        </button>
      </Collapsible.Trigger>

      <Collapsible.Content className="ml-2.5 flex flex-col gap-0.5 border-l border-border-glass pl-2.5 pt-0.5 pb-1.5">
        {section.items.map((item) => {
          const isActive = activeModule === item.slug;
          const target =
            item.slug === 'index'
              ? `/courses/${courseSlug}`
              : `/courses/${courseSlug}/${item.slug}`;

          return (
            <Link
              key={item.slug}
              to={target}
              onClick={onNavigate}
              className={cn(
                'flex items-center justify-between gap-1.5 rounded-[6px] px-2 py-1 font-sans text-[13px] leading-snug no-underline transition-colors duration-150',
                isActive
                  ? 'bg-accent-soft font-medium text-accent'
                  : 'text-text-muted hover:bg-bg-surface-hover hover:text-text-main',
                !item.visible && 'opacity-70',
              )}
            >
              <span className="line-clamp-2 min-w-0 flex-1">{item.title}</span>
              {!item.visible && (
                <span
                  className="inline-flex shrink-0 text-text-dim"
                  role="img"
                  aria-label="Приховано від студентів"
                  title="Приховано від студентів"
                >
                  <EyeOff size={12} strokeWidth={1.75} aria-hidden />
                </span>
              )}
            </Link>
          );
        })}

        {section.subsections?.map((sub, idx) => (
          <CourseSectionNode
            key={`${sub.title}-${idx}`}
            courseSlug={courseSlug}
            section={sub}
            activeModule={activeModule}
            depth={depth + 1}
            onNavigate={onNavigate}
          />
        ))}
      </Collapsible.Content>
    </Collapsible.Root>
  );
}

export function CourseSidebar({ course, activeModule, showHidden = false }: CourseSidebarProps) {
  const navigate = useNavigate();
  const { isOpen, closeDrawer, projectOpen, setProjectOpen } = useCourseDrawer();
  const visibleSections = showHidden
    ? getNonEmptySections(course.sections)
    : getVisibleSections(course.sections);
  const showDraftsSection = showHidden && course.drafts.length > 0;
  const totalModules =
    countModules(visibleSections) + (showDraftsSection ? course.drafts.length : 0);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const switcherRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!switcherOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
        setSwitcherOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSwitcherOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [switcherOpen]);

  const renderPanelContent = (isMobileDrawer: boolean) => (
    <div className="flex h-full min-h-0 flex-col">
      {/* PyCharm Project Island Header with custom rounded Course Switcher & single collapse btn */}
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border-glass px-3">
        <div ref={switcherRef} className="relative min-w-0 flex-1">
          <button
            type="button"
            aria-label="Перемкнути курс"
            aria-haspopup="listbox"
            aria-expanded={switcherOpen}
            title={`${course.code} — ${course.title}`}
            onClick={() => setSwitcherOpen((prev) => !prev)}
            className="flex h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-[8px] border border-border-glass bg-bg-surface px-2.5 text-text-main outline-none transition-colors duration-150 hover:border-border-glass-hover hover:bg-bg-surface-hover focus-visible:border-accent"
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: COURSE_DOT_COLOR[course.theme] }}
              />
              <span className="truncate font-sans text-[12.5px] font-semibold text-text-main">
                {course.title}
              </span>
            </span>
            <ChevronDown
              size={13}
              strokeWidth={2}
              className={cn(
                'shrink-0 text-text-muted transition-transform duration-150',
                switcherOpen && 'rotate-180',
              )}
            />
          </button>

          {switcherOpen && (
            <div
              role="listbox"
              aria-label="Доступні курси"
              className="absolute top-[calc(100%+6px)] left-0 z-50 w-max min-w-full max-w-[min(320px,calc(85vw-24px))] overflow-hidden rounded-[10px] border border-border-glass-hover bg-bg-panel-solid p-1 shadow-[0_12px_32px_rgba(0,0,0,0.45)] max-[860px]:max-w-[calc(min(285px,85vw)-24px)]"
            >
              {coursesManifest.map((item) => {
                const isSelected = item.slug === course.slug;
                return (
                  <button
                    key={item.slug}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      setSwitcherOpen(false);
                      navigate(`/courses/${item.slug}`);
                      if (isMobileDrawer) closeDrawer();
                    }}
                    className={cn(
                      'flex w-full cursor-pointer items-center justify-between gap-3 rounded-[7px] px-2.5 py-2 text-left transition-colors duration-150',
                      isSelected
                        ? 'bg-accent-soft font-semibold text-accent'
                        : 'text-text-main hover:bg-bg-surface-hover',
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: COURSE_DOT_COLOR[item.theme] }}
                      />
                      <span
                        className={cn(
                          'shrink-0 font-mono text-[10.5px] font-bold',
                          isSelected ? 'text-accent' : 'text-text-dim',
                        )}
                      >
                        {item.code}
                      </span>
                      <span className="min-w-0 truncate font-sans text-[12.5px] font-semibold">
                        {item.title}
                      </span>
                    </span>
                    {isSelected && <Check size={13} strokeWidth={2.2} className="shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {isMobileDrawer ? (
          <Button
            variant="ghost"
            size="icon"
            onClick={closeDrawer}
            aria-label="Закрити модулі курсу"
            className="h-7 w-7 shrink-0"
          >
            <X size={15} strokeWidth={1.75} />
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setProjectOpen(false)}
            aria-label="Згорнути панель модулів"
            title="Згорнути модулі"
            className="h-7 w-7 shrink-0"
          >
            <ChevronLeft size={15} strokeWidth={2} />
          </Button>
        )}
      </div>

      {/* Sub-meta strip */}
      <div className="flex items-center justify-between gap-2 px-3.5 pt-2.5 pb-1 font-mono text-[10px] uppercase tracking-wider text-text-dim tabular-nums">
        <span>Зміст курсу</span>
        <span>{totalModules} мод.</span>
      </div>

      {/* Course Sections Tree */}
      <nav
        aria-label="Програма курсу"
        className="flex flex-1 flex-col gap-1 overflow-y-auto rounded-b-[12px] px-2.5 py-2 pb-5"
      >
        {visibleSections.map((section, idx) => (
          <CourseSectionNode
            key={`${course.slug}-${section.title || 'root'}-${idx}`}
            courseSlug={course.slug}
            section={section}
            activeModule={activeModule}
            onNavigate={closeDrawer}
          />
        ))}
        {showDraftsSection && (
          <div className="mt-1 border-t border-border-subtle pt-1.5">
            <CourseSectionNode
              courseSlug={course.slug}
              section={{ title: 'Чернетки з Git', items: course.drafts }}
              activeModule={activeModule}
              onNavigate={closeDrawer}
            />
          </div>
        )}
      </nav>
    </div>
  );

  return (
    <>
      {/* Desktop Sticky Project Island (w-[255px]) or collapsed sticky reopen tab */}
      {projectOpen ? (
        <aside
          data-print-hide="true"
          className="sticky top-[96px] z-20 hidden h-[calc(100vh-116px)] w-[255px] shrink-0 rounded-[12px] border border-border-glass bg-bg-panel backdrop-blur-[14px] min-[861px]:flex min-[861px]:flex-col"
        >
          {renderPanelContent(false)}
        </aside>
      ) : (
        <button
          type="button"
          data-print-hide="true"
          onClick={() => setProjectOpen(true)}
          aria-label="Показати модулі курсу"
          title="Показати модулі"
          className="sticky top-[96px] hidden h-12 w-9 shrink-0 cursor-pointer items-center justify-center rounded-[12px] border border-border-glass bg-bg-panel text-text-muted backdrop-blur-[14px] transition-colors hover:border-accent-border hover:bg-accent-soft hover:text-accent min-[861px]:flex"
        >
          <PanelLeftOpen size={16} strokeWidth={1.85} />
        </button>
      )}

      {/* Mobile Slide-Over Drawer (<= 860px) */}
      {isOpen && (
        <div data-print-hide="true" className="fixed inset-0 z-50 hidden max-[860px]:flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-[2px]"
            onClick={closeDrawer}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex h-full w-[285px] max-w-[85vw] flex-col border-r border-border-glass bg-bg-panel-solid">
            {renderPanelContent(true)}
          </aside>
        </div>
      )}
    </>
  );
}
