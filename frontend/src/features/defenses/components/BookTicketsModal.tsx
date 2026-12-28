import { AlertCircle, Check, Clock, Loader2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { cn } from '@/shared/lib/cn';
import { Badge, Button, Modal } from '@/shared/ui';
import { formatDefenseError } from '../api';
import { useBookDefenseTickets, useDefenseStreamAssignments } from '../hooks';
import type { DefenseSession, DefenseStreamAssignment } from '../types';
import { formatDateShort, formatTimeRange } from '../utils';

export interface BookTicketsModalProps {
  session: DefenseSession | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function pluralizeBookings(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return 'запис';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return 'записи';
  return 'записів';
}

function pluralizeWorksGenitive(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return 'роботи';
  return 'робіт';
}

function isAssignmentBlocked(assignment: DefenseStreamAssignment): boolean {
  return assignment.my_status === 'completed' || assignment.my_status === 'active';
}

export function BookTicketsModal({ session, open, onOpenChange }: BookTicketsModalProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const assignmentsQuery = useDefenseStreamAssignments(
    session?.stream_id ?? null,
    open && Boolean(session),
  );
  const bookMutation = useBookDefenseTickets();

  useEffect(() => {
    if (open) {
      setSelectedIds([]);
      setSubmitError(null);
    }
  }, [open, session?.id]);

  const sortedAssignments = useMemo(() => {
    const items = assignmentsQuery.data ?? [];
    return [...items].sort((a, b) => a.sort_order - b.sort_order || a.title.localeCompare(b.title));
  }, [assignmentsQuery.data]);

  if (!session) return null;

  const ownNonCancelledCount = session.my_bookings.filter((b) => b.status !== 'cancelled').length;
  const remainingByStudent = Math.max(0, session.max_tickets_per_student - ownNonCancelledCount);
  const remaining = Math.max(0, Math.min(session.available_tickets_count, remainingByStudent));

  function toggleAssignment(id: string) {
    setSubmitError(null);
    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        return prev.filter((item) => item !== id);
      }
      if (prev.length >= remaining) {
        return prev;
      }
      return [...prev, id];
    });
  }

  async function handleSubmit() {
    if (!session || selectedIds.length === 0 || bookMutation.isPending) return;
    setSubmitError(null);
    try {
      await bookMutation.mutateAsync({
        sessionId: session.id,
        body: { assignment_ids: selectedIds },
      });
      onOpenChange(false);
    } catch (err) {
      setSubmitError(formatDefenseError(err));
    }
  }

  const limitReached = selectedIds.length >= remaining;

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!bookMutation.isPending) {
          onOpenChange(next);
        }
      }}
      title={session.title}
      description="Обери роботи для запису — кожна отримає окрему позицію у черзі."
      className="max-w-[540px]"
      footer={
        <>
          {selectedIds.length > 0 && (
            <span className="mr-auto font-sans text-xs text-text-muted">
              Буде створено{' '}
              <span className="font-mono font-semibold text-text-main tabular-nums">
                {selectedIds.length}
              </span>{' '}
              {pluralizeBookings(selectedIds.length)} у черзі
            </span>
          )}
          <Button
            variant="secondary"
            disabled={bookMutation.isPending}
            onClick={() => onOpenChange(false)}
          >
            Скасувати
          </Button>
          <Button
            variant="primary"
            disabled={selectedIds.length === 0 || remaining === 0 || bookMutation.isPending}
            onClick={() => void handleSubmit()}
          >
            {bookMutation.isPending && (
              <Loader2 size={13} strokeWidth={1.75} className="animate-spin" />
            )}
            <span>Записатися{selectedIds.length > 0 ? ` (${selectedIds.length})` : ''}</span>
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {/* Session metadata summary */}
        <div className="flex flex-col gap-2 rounded-[8px] border border-border-subtle bg-bg-surface px-3.5 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[11px] text-text-muted tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <Clock size={12} strokeWidth={1.75} className="shrink-0 text-text-dim" />
                <span>{formatDateShort(session.starts_at)}</span>
                <span>{formatTimeRange(session.starts_at, session.ends_at)}</span>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
              <span className="text-text-muted">
                Вільно{' '}
                <strong className="font-semibold text-text-main">
                  {session.available_tickets_count} / {session.max_tickets}
                </strong>
              </span>
              <Badge variant={remaining > 0 ? 'accent' : 'warn'}>
                {remaining > 0
                  ? `До ${remaining} ${pluralizeWorksGenitive(remaining)}`
                  : 'Ліміт вичерпано'}
              </Badge>
            </div>
          </div>

          <p className="m-0 font-sans text-xs leading-relaxed text-text-dim">
            Орієнтовний час захисту розрахується автоматично після запису (~
            <span className="font-mono tabular-nums">{session.avg_duration_min}</span> хв на
            роботу).
          </p>
        </div>

        {/* Assignment list */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-sans text-[11px] font-semibold uppercase tracking-[0.04em] text-text-dim">
              Роботи курсу
            </span>
            {remaining > 0 && limitReached && (
              <span className="font-sans text-[11px] text-[var(--status-warn-fg)]">
                Досягнуто ліміт вибору ({remaining})
              </span>
            )}
          </div>

          {assignmentsQuery.isLoading && (
            <div className="flex items-center justify-center gap-2 rounded-[8px] border border-border-glass bg-bg-surface py-8 font-sans text-xs text-text-muted">
              <Loader2 size={14} strokeWidth={1.75} className="animate-spin text-accent" />
              <span>Завантаження списку робіт...</span>
            </div>
          )}

          {assignmentsQuery.isError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3.5 py-3 font-sans text-xs text-[var(--status-danger-fg)]"
            >
              <div className="flex min-w-0 items-start gap-2">
                <AlertCircle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0" />
                <span className="min-w-0 break-words">
                  {formatDefenseError(assignmentsQuery.error)}
                </span>
              </div>
              <Button variant="secondary" size="sm" onClick={() => void assignmentsQuery.refetch()}>
                Спробувати ще
              </Button>
            </div>
          )}

          {!assignmentsQuery.isLoading &&
            !assignmentsQuery.isError &&
            sortedAssignments.length === 0 && (
              <div className="rounded-[8px] border border-border-glass bg-bg-surface px-4 py-6 text-center font-sans text-xs text-text-muted">
                Для цього курсу ще немає активних робіт для запису.
              </div>
            )}

          {!assignmentsQuery.isLoading &&
            !assignmentsQuery.isError &&
            sortedAssignments.length > 0 && (
              <div className="divide-y divide-border-subtle overflow-hidden rounded-[8px] border border-border-glass bg-bg-panel-solid">
                {sortedAssignments.map((assignment) => {
                  const status = assignment.my_status ?? 'none';
                  const isBlocked = isAssignmentBlocked(assignment);
                  const isChecked = selectedIds.includes(assignment.id);
                  const isQuotaDisabled = !isBlocked && !isChecked && limitReached;
                  const isDisabled = isBlocked || isQuotaDisabled || bookMutation.isPending;

                  let disabledTitle: string | undefined;
                  if (status === 'completed') {
                    disabledTitle = 'Цю роботу вже захищено';
                  } else if (status === 'active') {
                    disabledTitle = 'Ця робота вже є у твоїй черзі';
                  } else if (isQuotaDisabled) {
                    disabledTitle =
                      remaining === 0
                        ? 'Немає доступних слотів або використано ліміт робіт'
                        : `Можна обрати не більше ${remaining} ${pluralizeWorksGenitive(remaining)}`;
                  }

                  return (
                    <label
                      key={assignment.id}
                      title={disabledTitle}
                      className={cn(
                        'flex min-w-0 items-start gap-3 px-3.5 py-3 transition-colors focus-within:ring-1 focus-within:ring-accent-border focus-within:ring-inset',
                        isDisabled
                          ? 'cursor-not-allowed opacity-60'
                          : 'cursor-pointer hover:bg-bg-surface-hover',
                        isChecked && 'bg-accent-soft',
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        disabled={isDisabled}
                        onChange={() => toggleAssignment(assignment.id)}
                        className="sr-only"
                      />
                      <span
                        aria-hidden="true"
                        className={cn(
                          'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors',
                          isChecked
                            ? 'border-accent bg-accent text-accent-fg'
                            : 'border-border-glass-hover bg-bg-surface',
                        )}
                      >
                        {isChecked && <Check size={11} strokeWidth={2.5} />}
                      </span>

                      <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="font-sans text-sm font-medium leading-snug text-text-main break-words">
                            {assignment.title}
                          </div>
                          <div className="mt-1 font-mono text-[11px] text-text-dim tabular-nums">
                            {assignment.work_type} · до {assignment.max_grade} б.
                          </div>
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          {status === 'completed' && (
                            <Badge variant="success">
                              Захищено
                              {assignment.my_grade !== null ? ` · ${assignment.my_grade}` : ''}
                            </Badge>
                          )}
                          {status === 'active' && <Badge variant="accent">Вже в черзі</Badge>}
                          {status === 'failed' && <Badge variant="warn">Повторний захист</Badge>}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
        </div>

        {submitError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[8px] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3.5 py-2.5 font-sans text-xs text-[var(--status-danger-fg)]"
          >
            <AlertCircle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0" />
            <span className="min-w-0 break-words">{submitError}</span>
          </div>
        )}
      </div>
    </Modal>
  );
}
