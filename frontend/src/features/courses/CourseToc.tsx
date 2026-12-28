import { ChevronDown, ChevronRight, FileDown, PanelRightOpen } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useCourseDrawer } from '@/shared/lib/course-drawer';
import type { TocHeading } from '@/shared/markdown';
import styles from './CourseToc.module.css';

export interface CourseTocProps {
  headings: TocHeading[];
}

interface TocGroup {
  parent: TocHeading;
  children: TocHeading[];
}

const SCROLL_OFFSET_PX = 104;

function groupHeadings(headings: TocHeading[]): TocGroup[] {
  const groups: TocGroup[] = [];
  for (const h of headings) {
    if (h.level === 2 || groups.length === 0) {
      groups.push({ parent: h, children: [] });
    } else {
      groups[groups.length - 1].children.push(h);
    }
  }
  return groups;
}

export function CourseToc({ headings }: CourseTocProps) {
  const { tocOpen, setTocOpen } = useCourseDrawer();
  const [activeId, setActiveId] = useState<string>(headings[0]?.id ?? '');
  const [manualOpen, setManualOpen] = useState<Record<string, boolean>>({});
  const clickLockUntilRef = useRef<number>(0);
  const scrollAreaRef = useRef<HTMLDivElement | null>(null);
  const activeLinkRef = useRef<HTMLAnchorElement | null>(null);

  const groups = useMemo(() => groupHeadings(headings), [headings]);

  useEffect(() => {
    setManualOpen({});
  }, [headings]);

  useEffect(() => {
    if (headings.length === 0) {
      setActiveId('');
      return;
    }

    setActiveId(headings[0].id);

    let rafId: number | null = null;

    const computeActiveHeading = () => {
      if (Date.now() < clickLockUntilRef.current) {
        return;
      }

      const elements = headings
        .map((h) => document.getElementById(h.id))
        .filter((el): el is HTMLElement => el !== null);

      if (elements.length === 0) return;

      const nearBottom =
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 24;
      if (nearBottom) {
        setActiveId(elements[elements.length - 1].id);
        return;
      }

      let currentId = elements[0].id;
      for (const el of elements) {
        const top = el.getBoundingClientRect().top;
        if (top <= SCROLL_OFFSET_PX + 12) {
          currentId = el.id;
        } else {
          break;
        }
      }

      setActiveId(currentId);
    };

    const scheduleUpdate = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        computeActiveHeading();
      });
    };

    const initialTimer = window.setTimeout(computeActiveHeading, 80);

    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', scheduleUpdate, { passive: true });

    return () => {
      window.clearTimeout(initialTimer);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
    };
  }, [headings]);

  // Keep active TOC item visible inside ONLY the TOC container (never scroll the main window!)
  useEffect(() => {
    const container = scrollAreaRef.current;
    const item = activeLinkRef.current;
    if (!container || !item) return;

    const itemTop = item.offsetTop;
    const itemBottom = itemTop + item.offsetHeight;
    const viewTop = container.scrollTop;
    const viewBottom = viewTop + container.clientHeight;

    if (itemTop < viewTop + 12) {
      container.scrollTop = Math.max(0, itemTop - 12);
    } else if (itemBottom > viewBottom - 12) {
      container.scrollTop = itemBottom - container.clientHeight + 12;
    }
  }, [activeId]);

  if (headings.length === 0) {
    return null;
  }

  if (!tocOpen) {
    return (
      <button
        type="button"
        onClick={() => setTocOpen(true)}
        aria-label="Показати зміст сторінки"
        title="Показати зміст"
        className="sticky top-[96px] hidden h-12 w-9 shrink-0 cursor-pointer items-center justify-center rounded-[12px] border border-border-glass bg-bg-panel text-text-muted backdrop-blur-[14px] transition-colors hover:border-accent-border hover:bg-accent-soft hover:text-accent min-[1101px]:flex"
      >
        <PanelRightOpen size={16} strokeWidth={1.85} />
      </button>
    );
  }

  const handleHeadingClick = (id: string) => {
    const target = document.getElementById(id);
    if (!target) return;

    clickLockUntilRef.current = Date.now() + 650;
    setActiveId(id);

    const targetY = target.getBoundingClientRect().top + window.scrollY - SCROLL_OFFSET_PX;
    window.scrollTo({
      top: Math.max(0, targetY),
      behavior: 'smooth',
    });
    window.history.replaceState(null, '', `#${id}`);
  };

  return (
    <aside className={styles.toc} aria-label="На цій сторінці">
      <div className={styles.header}>
        <p className={styles.heading}>На цій сторінці</p>
        <button
          type="button"
          className={styles.collapseBtn}
          onClick={() => setTocOpen(false)}
          aria-label="Згорнути зміст сторінки"
          title="Згорнути зміст"
        >
          <ChevronRight size={14} strokeWidth={2} />
        </button>
      </div>

      <div ref={scrollAreaRef} className={styles.scrollArea}>
        <ul className={styles.list}>
          {groups.map(({ parent, children }) => {
            const hasChildren = children.length > 0;
            const isParentActive = activeId === parent.id;
            const hasActiveChild = children.some((c) => c.id === activeId);
            const isExpanded =
              hasChildren &&
              (manualOpen[parent.id] !== undefined
                ? manualOpen[parent.id]
                : isParentActive || hasActiveChild);

            return (
              <li key={parent.id} className={styles.item}>
                <div className={styles.row}>
                  <a
                    ref={isParentActive ? activeLinkRef : null}
                    href={`#${parent.id}`}
                    className={`${styles.link} ${isParentActive ? styles.linkActive : ''}`}
                    aria-current={isParentActive ? 'location' : undefined}
                    onClick={(e) => {
                      e.preventDefault();
                      handleHeadingClick(parent.id);
                    }}
                  >
                    {parent.text}
                  </a>
                  {hasChildren && (
                    <button
                      type="button"
                      className={styles.groupToggle}
                      aria-expanded={isExpanded}
                      aria-label={isExpanded ? 'Згорнути підрозділи' : 'Розгорнути підрозділи'}
                      onClick={() =>
                        setManualOpen((prev) => ({
                          ...prev,
                          [parent.id]: !isExpanded,
                        }))
                      }
                    >
                      {isExpanded ? (
                        <ChevronDown size={12} strokeWidth={2} />
                      ) : (
                        <ChevronRight size={12} strokeWidth={2} />
                      )}
                    </button>
                  )}
                </div>

                {isExpanded && (
                  <ul className={styles.subList}>
                    {children.map((child) => {
                      const isChildActive = activeId === child.id;
                      return (
                        <li key={child.id} className={styles.itemNested}>
                          <a
                            ref={isChildActive ? activeLinkRef : null}
                            href={`#${child.id}`}
                            className={`${styles.link} ${isChildActive ? styles.linkActive : ''}`}
                            aria-current={isChildActive ? 'location' : undefined}
                            onClick={(e) => {
                              e.preventDefault();
                              handleHeadingClick(child.id);
                            }}
                          >
                            {child.text}
                          </a>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      <div className={styles.footer}>
        <button
          type="button"
          className={styles.pdfBtn}
          onClick={() => window.print()}
          title="Зберегти модуль як PDF (друк браузера)"
        >
          <FileDown size={14} strokeWidth={1.75} aria-hidden />
          <span>Завантажити PDF</span>
        </button>
      </div>
    </aside>
  );
}
