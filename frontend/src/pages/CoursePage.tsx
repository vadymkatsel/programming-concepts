import { ArrowLeft, ArrowRight, EyeOff, FileDown } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';

import { useAuth } from '@/features/auth';
import styles from '@/features/courses/CourseReader.module.css';
import { CourseSidebar } from '@/features/courses/CourseSidebar';
import { CourseToc } from '@/features/courses/CourseToc';
import {
  findCourseModule,
  flattenCourseModules,
  getCourseBySlug,
  getModuleLoader,
} from '@/shared/courses/manifest';
import { applyCourseOverrides, useCourseModuleOverrides } from '@/shared/courses/overrides';
import { useCourseDrawer } from '@/shared/lib/course-drawer';
import {
  MarkdownRenderer,
  type ParsedQuartoDocument,
  preprocessQuarto,
  type TocHeading,
  triggerModulePrint,
} from '@/shared/markdown';

export function CoursePage() {
  const { slug = '', '*': wildcardSlug = '' } = useParams();
  const location = useLocation();
  const { user, loading: authLoading } = useAuth();
  const { projectOpen, tocOpen } = useCourseDrawer();

  const normalizedModuleSlug =
    wildcardSlug.replace(/^\/+|\/+$/g, '').replace(/\.(md|qmd)$/i, '') || 'index';

  const baseCourse = getCourseBySlug(slug);
  const { data: overrides, isLoading: overridesLoading } = useCourseModuleOverrides(
    baseCourse?.slug,
  );
  const isWaitingForOverrides = Boolean(baseCourse && overridesLoading);
  const course = useMemo(
    () => (baseCourse ? applyCourseOverrides(baseCourse, overrides) : undefined),
    [baseCourse, overrides],
  );
  const moduleMeta = useMemo(
    () => (course ? findCourseModule(course, normalizedModuleSlug) : undefined),
    [course, normalizedModuleSlug],
  );
  const canPreviewHidden = user?.role === 'teacher' || user?.role === 'superadmin';
  const isHiddenModule = Boolean(moduleMeta && !moduleMeta.visible);
  const isWaitingForAuth = isHiddenModule && authLoading;
  const isBlockedHidden = isHiddenModule && !authLoading && !canPreviewHidden;

  const flatModules = useMemo(() => (course ? flattenCourseModules(course) : []), [course]);

  const currentIndex = flatModules.findIndex((m) => m.slug === normalizedModuleSlug);
  const currentModule = currentIndex >= 0 ? flatModules[currentIndex] : moduleMeta;
  const prevModule = currentIndex > 0 ? flatModules[currentIndex - 1] : undefined;
  const nextModule =
    currentIndex >= 0 && currentIndex < flatModules.length - 1
      ? flatModules[currentIndex + 1]
      : undefined;

  const [doc, setDoc] = useState<ParsedQuartoDocument | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'not-found' | 'hidden' | 'error'>(
    'loading',
  );
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    if (!course || !moduleMeta) {
      setDoc(null);
      setStatus('not-found');
      return;
    }

    if (isWaitingForOverrides || isWaitingForAuth) {
      setDoc(null);
      setStatus('loading');
      return;
    }

    if (isBlockedHidden) {
      setDoc(null);
      setStatus('hidden');
      return;
    }

    const loader = getModuleLoader(course.slug, normalizedModuleSlug);
    if (!loader) {
      setDoc(null);
      setStatus('not-found');
      return;
    }

    let cancelled = false;
    setStatus('loading');

    loader()
      .then((raw) => {
        if (cancelled) return;
        const parsed = preprocessQuarto(raw, course.slug);
        setDoc(parsed);
        setStatus('ready');
      })
      .catch(() => {
        if (cancelled) return;
        setDoc(null);
        setStatus('error');
      });

    return () => {
      cancelled = true;
    };
  }, [
    course,
    moduleMeta,
    isWaitingForOverrides,
    isWaitingForAuth,
    isBlockedHidden,
    normalizedModuleSlug,
  ]);

  useEffect(() => {
    if (status !== 'ready' || !course || isHiddenModule || isWaitingForOverrides) return;
    try {
      const title = doc?.title ?? currentModule?.title ?? course.title;
      localStorage.setItem(
        'pc_last_module',
        JSON.stringify({
          courseSlug: course.slug,
          courseCode: course.code,
          moduleSlug: normalizedModuleSlug,
          title,
        }),
      );
    } catch {
      // Ignore storage errors
    }
  }, [
    status,
    course,
    isHiddenModule,
    isWaitingForOverrides,
    doc?.title,
    currentModule?.title,
    normalizedModuleSlug,
  ]);

  useEffect(() => {
    if (status !== 'ready') return;
    if (location.hash) {
      const targetId = decodeURIComponent(location.hash.slice(1));
      const el = document.getElementById(targetId);
      if (el) {
        el.scrollIntoView({ block: 'start' });
        return;
      }
    }
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [status, slug, normalizedModuleSlug, location.hash]);

  const printTocGroups = useMemo(() => {
    const groups: Array<{ parent: TocHeading; children: TocHeading[] }> = [];
    for (const h of doc?.headings ?? []) {
      if (h.level === 2 || groups.length === 0) {
        groups.push({ parent: h, children: [] });
      } else {
        groups[groups.length - 1].children.push(h);
      }
    }
    return groups;
  }, [doc?.headings]);

  const activeSectionTitle = useMemo(() => {
    if (!course) return undefined;
    const findSection = (sections: typeof course.sections): string | undefined => {
      for (const sec of sections) {
        if (sec.items.some((i) => i.slug === normalizedModuleSlug)) {
          return sec.title || undefined;
        }
        if (sec.subsections) {
          const nested = findSection(sec.subsections);
          if (nested) return nested;
        }
      }
      return undefined;
    };
    return findSection(course.sections);
  }, [course, normalizedModuleSlug]);

  if (!course) {
    return (
      <div className={styles.shell}>
        <div className={styles.readerIsland}>
          <div className={styles.article}>
            <div className={styles.stateBox}>
              <p className={styles.stateCode}>[404 // COURSE NOT FOUND]</p>
              <p className={styles.stateText}>
                Курс &ldquo;{slug}&rdquo; не знайдено у каталозі платформи.
              </p>
              <Link to="/" className={styles.stateLink}>
                <ArrowLeft size={14} strokeWidth={1.75} aria-hidden />
                <span>На головну</span>
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const breadcrumbSegments = normalizedModuleSlug.split('/');
  const hasHeadings = status === 'ready' && Boolean(doc && doc.headings.length > 0);
  const displayTitle = doc?.title ?? currentModule?.title ?? course.title;
  const visiblePanels = (projectOpen ? 1 : 0) + (tocOpen && hasHeadings ? 1 : 0);
  const panelsState = visiblePanels === 2 ? 'both' : visiblePanels === 1 ? 'one' : 'none';

  const handleExportPdf = async () => {
    if (printing) return;
    setPrinting(true);
    try {
      await triggerModulePrint(`${course.code} — ${displayTitle}`);
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div className={styles.shell}>
      {/* Island 1: Left Project Syllabus */}
      <CourseSidebar
        course={course}
        activeModule={normalizedModuleSlug}
        showHidden={canPreviewHidden}
      />

      {/* Island 2: Center Reader */}
      <div
        className={styles.readerIsland}
        data-panels={panelsState}
        data-course-theme={course.theme}
      >
        {/* Editor Breadcrumb Bar */}
        <div className={styles.editorBar} data-print-hide="true">
          <div className={styles.editorBarLeft}>
            <nav aria-label="Назва файлу модуля" className={styles.breadcrumb}>
              <span className={styles.breadcrumbCurrent}>
                {breadcrumbSegments[breadcrumbSegments.length - 1]}.md
              </span>
            </nav>
          </div>
          {status === 'ready' &&
            !isBlockedHidden &&
            !isWaitingForAuth &&
            !isWaitingForOverrides && (
              <button
                type="button"
                onClick={handleExportPdf}
                disabled={printing}
                className={styles.editorPdfBtn}
                aria-label="Зберегти модуль як PDF"
                title="Зберегти модуль як PDF (A4)"
              >
                <FileDown size={13} strokeWidth={1.75} aria-hidden />
                <span>{printing ? 'PDF...' : 'PDF'}</span>
              </button>
            )}
        </div>

        <article
          key={`${course.slug}/${normalizedModuleSlug}`}
          className={`${styles.article} pc-page-enter`}
        >
          {isWaitingForOverrides || isWaitingForAuth ? (
            <div role="status" aria-busy="true" aria-label="Завантаження модуля">
              <div className={styles.skeletonBar} style={{ width: '42%' }} />
              <div className={styles.skeletonBar} style={{ width: '96%' }} />
              <div className={styles.skeletonBar} style={{ width: '88%' }} />
              <div className={styles.skeletonBar} style={{ width: '74%' }} />
            </div>
          ) : status === 'hidden' || isBlockedHidden ? (
            <div className={styles.stateBox}>
              <p className={styles.stateCode}>[ПРИХОВАНО]</p>
              <p className={styles.stateText}>Модуль тимчасово приховано викладачем.</p>
              <Link to={`/courses/${course.slug}`} className={styles.stateLink}>
                <ArrowLeft size={14} strokeWidth={1.75} aria-hidden />
                <span>До огляду курсу</span>
              </Link>
            </div>
          ) : status === 'not-found' ? (
            <div className={styles.stateBox}>
              <p className={styles.stateCode}>[404 // MODULE NOT FOUND]</p>
              <p className={styles.stateText}>
                Модуль &ldquo;{normalizedModuleSlug}&rdquo; відсутній у курсі {course.title}.
              </p>
              <Link to={`/courses/${course.slug}/index`} className={styles.stateLink}>
                <ArrowLeft size={14} strokeWidth={1.75} aria-hidden />
                <span>До огляду курсу</span>
              </Link>
            </div>
          ) : status === 'error' ? (
            <div className={styles.stateBox}>
              <p className={styles.stateCode}>[ERR // CONTENT LOAD FAILED]</p>
              <p className={styles.stateText}>
                Не вдалося завантажити вміст модуля. Спробуйте оновити сторінку.
              </p>
              <Link to={`/courses/${course.slug}/index`} className={styles.stateLink}>
                <ArrowLeft size={14} strokeWidth={1.75} aria-hidden />
                <span>До огляду курсу</span>
              </Link>
            </div>
          ) : (
            <>
              {isHiddenModule && canPreviewHidden && (
                <div
                  role="status"
                  data-print-hide="true"
                  className="mb-4 flex items-center gap-2 rounded-[8px] border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3 py-1.5 font-mono text-[11.5px] text-[var(--status-warn-fg)]"
                >
                  <EyeOff size={13} strokeWidth={1.75} className="shrink-0" aria-hidden />
                  <span>Чернетка — цей модуль зараз приховано від студентів</span>
                </div>
              )}

              <header className={styles.header}>
                <div className={styles.metaRow}>
                  <span className={styles.courseBadge}>{course.code}</span>
                  {activeSectionTitle && (
                    <>
                      <span className={styles.separator} aria-hidden="true">
                        /
                      </span>
                      <span className={styles.sectionLabel}>{activeSectionTitle}</span>
                    </>
                  )}
                </div>
                <h1 className={styles.title}>{displayTitle}</h1>
                {doc?.subtitle && <p className={styles.subtitle}>{doc.subtitle}</p>}
              </header>

              {status === 'ready' && doc && doc.headings.length >= 2 && (
                <nav className={styles.printToc} aria-label="Зміст документа">
                  <p className={styles.printTocTitle}>Зміст</p>
                  <ul className={styles.printTocList}>
                    {printTocGroups.map(({ parent, children }) => (
                      <li key={parent.id} className={styles.printTocGroup}>
                        <a href={`#${parent.id}`} className={styles.printTocH2}>
                          {parent.text}
                        </a>
                        {children.length > 0 && (
                          <ul className={styles.printTocSubList}>
                            {children.map((child) => (
                              <li key={child.id}>
                                <a href={`#${child.id}`} className={styles.printTocH3}>
                                  {child.text}
                                </a>
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    ))}
                  </ul>
                </nav>
              )}

              {status === 'loading' || !doc ? (
                <div role="status" aria-busy="true" aria-label="Завантаження модуля">
                  <div className={styles.skeletonBar} style={{ width: '42%' }} />
                  <div className={styles.skeletonBar} style={{ width: '96%' }} />
                  <div className={styles.skeletonBar} style={{ width: '88%' }} />
                  <div className={styles.skeletonBar} style={{ width: '74%' }} />
                </div>
              ) : (
                <MarkdownRenderer markdown={doc.body} />
              )}

              {(prevModule || nextModule) && (
                <nav
                  className={styles.footerNav}
                  data-print-hide="true"
                  aria-label="Навігація між модулями"
                >
                  {prevModule ? (
                    <Link
                      to={`/courses/${course.slug}/${prevModule.slug}`}
                      className={styles.navCard}
                    >
                      <span className={styles.navLabel}>
                        <ArrowLeft size={13} strokeWidth={1.75} aria-hidden />
                        <span>Попередній</span>
                      </span>
                      <span className={styles.navTitle}>{prevModule.title}</span>
                    </Link>
                  ) : (
                    <div />
                  )}

                  {nextModule && (
                    <Link
                      to={`/courses/${course.slug}/${nextModule.slug}`}
                      className={`${styles.navCard} ${styles.navCardNext}`}
                    >
                      <span className={styles.navLabel}>
                        <span>Наступний</span>
                        <ArrowRight size={13} strokeWidth={1.75} aria-hidden />
                      </span>
                      <span className={styles.navTitle}>{nextModule.title}</span>
                    </Link>
                  )}
                </nav>
              )}
            </>
          )}
        </article>
      </div>

      {/* Island 3: Right TOC */}
      {hasHeadings && doc && <CourseToc headings={doc.headings} />}
    </div>
  );
}

export default CoursePage;
