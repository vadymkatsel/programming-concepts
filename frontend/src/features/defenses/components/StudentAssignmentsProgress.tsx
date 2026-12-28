import { AlertCircle, ClipboardList, Loader2 } from 'lucide-react';
import { useMemo } from 'react';
import { cn } from '@/shared/lib/cn';
import { Badge, type BadgeProps, Button } from '@/shared/ui';
import { formatDefenseError } from '../api';
import { useDefenseStreamAssignments } from '../hooks';
import type { DefenseStreamAssignment } from '../types';
import { formatGrade } from '../utils';

export interface StudentAssignmentsProgressProps {
  streamId: string | null;
}

type AssignmentStatus = NonNullable<DefenseStreamAssignment['my_status']> | 'none';

const STATUS_META: Record<
  AssignmentStatus,
  { variant: NonNullable<BadgeProps['variant']>; label: string }
> = {
  completed: { variant: 'success', label: 'Захищено' },
  active: { variant: 'accent', label: 'У черзі' },
  failed: { variant: 'danger', label: 'Не зараховано' },
  none: { variant: 'default', label: 'Не здано' },
};

export function StudentAssignmentsProgress({ streamId }: StudentAssignmentsProgressProps) {
  const assignmentsQuery = useDefenseStreamAssignments(streamId);

  const sortedAssignments = useMemo(() => {
    const items = assignmentsQuery.data ?? [];
    return [...items].sort(
      (a, b) => a.sort_order - b.sort_order || a.title.localeCompare(b.title, 'uk'),
    );
  }, [assignmentsQuery.data]);

  const metrics = useMemo(() => {
    const totalCount = sortedAssignments.length;
    const completedCount = sortedAssignments.filter((a) => a.my_status === 'completed').length;
    const inQueueCount = sortedAssignments.filter((a) => a.my_status === 'active').length;
    const gradedItems = sortedAssignments.filter((a) => a.my_grade !== null);
    const earnedSum =
      Math.round(gradedItems.reduce((sum, a) => sum + (a.my_grade ?? 0), 0) * 100) / 100;
    const totalMaxSum =
      Math.round(sortedAssignments.reduce((sum, a) => sum + a.max_grade, 0) * 100) / 100;
    const progressPercent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

    return {
      totalCount,
      completedCount,
      inQueueCount,
      gradedCount: gradedItems.length,
      earnedSum,
      totalMaxSum,
      progressPercent,
    };
  }, [sortedAssignments]);

  if (!streamId) {
    return null;
  }

  const showData = !assignmentsQuery.isLoading && !assignmentsQuery.isError;

  return (
    <section className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="m-0 font-sans text-sm font-semibold tracking-[-0.01em] text-text-main sm:text-[15px]">
          Прогрес робіт
        </h2>

        {showData && metrics.totalCount > 0 && (
          <span className="font-mono text-xs tabular-nums text-text-dim">
            {metrics.completedCount} / {metrics.totalCount}
          </span>
        )}
      </div>

      {showData && metrics.totalCount > 0 && (
        <div
          role="progressbar"
          aria-valuenow={metrics.completedCount}
          aria-valuemin={0}
          aria-valuemax={metrics.totalCount}
          aria-label="Прогрес захищених робіт"
          className="h-1.5 w-full overflow-hidden rounded-full bg-bg-surface"
        >
          <div
            className="h-full rounded-full bg-accent transition-[width] duration-300"
            style={{ width: `${metrics.progressPercent}%` }}
          />
        </div>
      )}

      {assignmentsQuery.isLoading && (
        <div className="flex items-center justify-center rounded-[10px] border border-border-subtle bg-bg-surface px-4 py-8">
          <div className="flex items-center gap-2.5 font-sans text-xs text-text-muted">
            <Loader2 size={15} strokeWidth={1.75} className="animate-spin text-accent" />
            <span>Завантаження прогресу робіт...</span>
          </div>
        </div>
      )}

      {assignmentsQuery.isError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3.5"
        >
          <div className="flex min-w-0 items-start gap-2.5 font-sans text-sm text-[var(--status-danger-fg)]">
            <AlertCircle size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" />
            <span className="min-w-0 break-words">
              {formatDefenseError(assignmentsQuery.error)}
            </span>
          </div>
          <Button variant="secondary" size="sm" onClick={() => void assignmentsQuery.refetch()}>
            Спробувати ще раз
          </Button>
        </div>
      )}

      {showData && sortedAssignments.length === 0 && (
        <div className="flex flex-col items-center justify-center gap-2 rounded-[10px] border border-border-subtle bg-bg-surface px-4 py-8 text-center">
          <ClipboardList size={18} strokeWidth={1.75} className="text-text-dim" />
          <p className="m-0 max-w-[46ch] font-sans text-xs text-text-muted sm:text-sm">
            Для цього курсу ще не додано робіт для захисту.
          </p>
        </div>
      )}

      {showData && sortedAssignments.length > 0 && (
        <div className="overflow-hidden rounded-[10px] border border-border-glass bg-bg-panel-solid">
          {/* 3-column summary strip */}
          <div className="grid grid-cols-3 divide-x divide-border-subtle border-b border-border-subtle bg-bg-surface/60">
            <div className="flex min-w-0 flex-col gap-0.5 px-3.5 py-2.5">
              <span className="font-sans text-[11px] text-text-dim">Захищено</span>
              <span className="font-mono text-sm font-semibold tabular-nums text-text-main">
                {metrics.completedCount} / {metrics.totalCount}
              </span>
            </div>
            <div className="flex min-w-0 flex-col gap-0.5 px-3.5 py-2.5">
              <span className="font-sans text-[11px] text-text-dim">У черзі</span>
              <span
                className={cn(
                  'font-mono text-sm font-semibold tabular-nums',
                  metrics.inQueueCount > 0 ? 'text-accent' : 'text-text-main',
                )}
              >
                {metrics.inQueueCount}
              </span>
            </div>
            <div className="flex min-w-0 flex-col gap-0.5 px-3.5 py-2.5">
              <span className="font-sans text-[11px] text-text-dim">Бали</span>
              <span className="font-mono text-sm font-semibold tabular-nums text-text-main">
                {metrics.gradedCount > 0
                  ? `${formatGrade(metrics.earnedSum)} / ${formatGrade(metrics.totalMaxSum)}`
                  : '—'}
              </span>
            </div>
          </div>

          {/* Desktop compact table */}
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-border-subtle bg-bg-surface">
                  <th
                    scope="col"
                    className="px-4 py-2 font-mono text-[11px] font-medium uppercase tracking-[0.04em] text-text-dim"
                  >
                    Робота
                  </th>
                  <th
                    scope="col"
                    className="px-4 py-2 font-mono text-[11px] font-medium uppercase tracking-[0.04em] text-text-dim"
                  >
                    Статус
                  </th>
                  <th
                    scope="col"
                    className="px-4 py-2 text-right font-mono text-[11px] font-medium uppercase tracking-[0.04em] text-text-dim"
                  >
                    Оцінка
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {sortedAssignments.map((assignment) => {
                  const status: AssignmentStatus = assignment.my_status ?? 'none';
                  const statusMeta = STATUS_META[status];
                  const isGraded = assignment.my_grade !== null;

                  return (
                    <tr key={assignment.id} className="transition-colors hover:bg-bg-surface-hover">
                      <td className="px-4 py-3">
                        <span className="font-sans text-sm font-medium leading-snug text-text-main break-words">
                          {assignment.title}
                        </span>
                      </td>
                      <td className="px-4 py-3 align-middle">
                        <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
                      </td>
                      <td className="px-4 py-3 text-right align-middle font-mono text-xs tabular-nums whitespace-nowrap">
                        {isGraded ? (
                          <>
                            <span className="font-semibold text-text-main">
                              {formatGrade(assignment.my_grade as number)}
                            </span>
                            <span className="text-text-dim">
                              {' '}
                              / {formatGrade(assignment.max_grade)}
                            </span>
                          </>
                        ) : (
                          <span className="text-text-dim">
                            — / {formatGrade(assignment.max_grade)}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile stacked list */}
          <div className="divide-y divide-border-subtle sm:hidden">
            {sortedAssignments.map((assignment) => {
              const status: AssignmentStatus = assignment.my_status ?? 'none';
              const statusMeta = STATUS_META[status];
              const isGraded = assignment.my_grade !== null;

              return (
                <div key={assignment.id} className="flex min-w-0 flex-col gap-2 px-3.5 py-3">
                  <span className="min-w-0 font-sans text-sm font-medium leading-snug text-text-main break-words">
                    {assignment.title}
                  </span>

                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                    <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
                    <span className="font-mono text-xs tabular-nums whitespace-nowrap">
                      {isGraded ? (
                        <>
                          <span className="font-semibold text-text-main">
                            {formatGrade(assignment.my_grade as number)}
                          </span>
                          <span className="text-text-dim">
                            {' '}
                            / {formatGrade(assignment.max_grade)}
                          </span>
                        </>
                      ) : (
                        <span className="text-text-dim">
                          — / {formatGrade(assignment.max_grade)}
                        </span>
                      )}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
