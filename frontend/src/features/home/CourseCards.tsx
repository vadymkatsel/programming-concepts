import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import {
  coursesManifest,
  type CourseMeta,
  type CourseSection,
} from '@/shared/courses/manifest';
import { cn } from '@/shared/lib/cn';
import styles from './Home.module.css';

function countModules(sections: CourseSection[]): number {
  return sections.reduce((acc, section) => {
    const nested = section.subsections ? countModules(section.subsections) : 0;
    return acc + section.items.length + nested;
  }, 0);
}

const CARD_THEME_CLASS: Record<CourseMeta['slug'], string> = {
  be: styles.cardBe,
  ebd: styles.cardEbd,
  math: styles.cardMath,
};

function CourseCardItem({ course }: { course: CourseMeta }) {
  const moduleCount = countModules(course.sections);

  return (
    <Link
      to={`/courses/${course.slug}`}
      className="group block h-full text-inherit no-underline focus-visible:outline-none"
    >
      <div
        className={cn(
          styles.courseCard,
          CARD_THEME_CLASS[course.slug],
          'flex h-full min-h-[215px] flex-col justify-between gap-4 p-6 group-focus-visible:ring-2 group-focus-visible:ring-accent',
        )}
      >
        <div className={cn(styles.courseCardInner, 'flex flex-col gap-2')}>
          <span className="font-mono text-xs tracking-tight text-text-dim">
            ~{course.pathLabel}
          </span>

          <h2 className="m-0 font-sans text-[1.35rem] font-bold leading-snug tracking-tight text-text-main">
            {course.title}
          </h2>

          <p className="m-0 font-sans text-[0.95rem] leading-relaxed text-text-muted">
            {course.description}
          </p>
        </div>

        <div
          className={cn(
            styles.courseCardInner,
            'mt-1 flex items-center justify-between gap-3 border-t border-border-glass pt-3',
          )}
        >
          <div className="flex items-center gap-2.5">
            <span
              className={cn(
                styles.statusPill,
                course.status === 'active' ? styles.statusActive : styles.statusDone,
              )}
            >
              {course.statusLabel}
            </span>
            <span className="font-mono text-[11px] tabular-nums text-text-dim">
              {moduleCount} mod
            </span>
          </div>

          <span className={styles.linkArrow} aria-hidden="true">
            <ArrowUpRight size={17} strokeWidth={2.2} />
          </span>
        </div>
      </div>
    </Link>
  );
}

export function CourseCards() {
  return (
    <section
      aria-label="Available courses"
      className="grid shrink-0 grid-cols-1 gap-5 md:grid-cols-3"
    >
      {coursesManifest.map((course) => (
        <CourseCardItem key={course.slug} course={course} />
      ))}
    </section>
  );
}
