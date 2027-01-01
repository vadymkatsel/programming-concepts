import { useMemo } from 'react';
import { useDefenseStreamAssignments } from '../hooks';
import { computeAssignmentMetrics, formatGrade } from '../utils';

export interface StudentDefenseSummaryProps {
  streamId: string | null;
}

export function StudentDefenseSummary({ streamId }: StudentDefenseSummaryProps) {
  const assignmentsQuery = useDefenseStreamAssignments(streamId);

  const metrics = useMemo(
    () => computeAssignmentMetrics(assignmentsQuery.data ?? []),
    [assignmentsQuery.data],
  );

  if (
    !streamId ||
    assignmentsQuery.isLoading ||
    assignmentsQuery.isError ||
    metrics.totalCount === 0
  ) {
    return null;
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-border-subtle bg-bg-surface px-3 py-2">
      <div className="flex min-w-0 flex-wrap items-center gap-3 font-mono text-xs tabular-nums">
        <span className="text-text-main">
          Захищено: {metrics.completedCount} / {metrics.totalCount}
        </span>
        {metrics.inQueueCount > 0 && (
          <span className="text-text-muted">У черзі: {metrics.inQueueCount}</span>
        )}
        <div
          role="progressbar"
          aria-valuenow={metrics.completedCount}
          aria-valuemin={0}
          aria-valuemax={metrics.totalCount}
          aria-label="Прогрес захищених робіт"
          className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-bg-panel-solid"
        >
          <div
            className="h-full rounded-full bg-accent transition-[width] duration-300"
            style={{ width: `${metrics.progressPercent}%` }}
          />
        </div>
      </div>

      <span className="font-mono text-xs tabular-nums text-text-muted">
        {metrics.gradedCount > 0
          ? `Бали: ${formatGrade(metrics.earnedSum)} / ${formatGrade(metrics.totalMaxSum)}`
          : 'Поки без оцінок'}
      </span>
    </div>
  );
}
