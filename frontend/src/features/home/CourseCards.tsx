import { ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  type CourseMeta,
  type CourseStatus,
  type CourseTheme,
  countVisibleModules,
  coursesManifest,
} from '@/shared/courses/manifest';
import { cn } from '@/shared/lib/cn';
import styles from './Home.module.css';

const CARD_THEME_CLASS: Record<CourseTheme, string> = {
  amber: styles.cardBe,
  emerald: styles.cardEbd,
  indigo: styles.cardMath,
  default: styles.cardDefault,
};

const STATUS_CLASS: Record<CourseStatus, string> = {
  active: styles.statusActive,
  wip: styles.statusWip,
  done: styles.statusDone,
};

function CourseCardItem({ course }: { course: CourseMeta }) {
  const moduleCount = countVisibleModules(course);

  return (
    <Link
      to={`/courses/${course.slug}`}
      className="group block h-full text-inherit no-underline focus-visible:outline-none"
    >
      <div
        className={cn(
          styles.courseCard,
          CARD_THEME_CLASS[course.theme],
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
            <span className={cn(styles.statusPill, STATUS_CLASS[course.status])}>
              {course.statusLabel}
            </span>
            <span className="font-mono text-[11px] tabular-nums text-text-dim">
              {moduleCount} мод.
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
    <section aria-label="Доступні курси" className="grid shrink-0 grid-cols-1 gap-5 md:grid-cols-3">
      {coursesManifest.map((course) => (
        <CourseCardItem key={course.slug} course={course} />
      ))}
    </section>
  );
}
