import { AlertCircle, ArrowDownToLine, ArrowUpFromLine, Loader2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/shared/lib/cn';
import { Badge, Button, Modal } from '@/shared/ui';
import { formatDefenseError } from '../api';
import { usePullSessionGradesFromMoodle, usePushSessionGradesToMoodle } from '../hooks';
import type { TeacherTableRow } from '../types';
import { formatGrade } from '../utils';

export interface MoodlePushModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sessionId: string;
  rows: TeacherTableRow[];
  moodleToken?: string | null;
  onSuccess: (message: string) => void;
}

export function MoodlePushModal({
  open,
  onOpenChange,
  sessionId,
  rows,
  moodleToken,
  onSuccess,
}: MoodlePushModalProps) {
  const pushMut = usePushSessionGradesToMoodle();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [includeComments, setIncludeComments] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);

  const categorized = useMemo(() => {
    const ready: TeacherTableRow[] = [];
    const conflicts: TeacherTableRow[] = [];
    const skipped: { row: TeacherTableRow; reason: string }[] = [];

    for (const row of rows) {
      const m = row.moodle;
      if (row.status === 'failed') {
        skipped.push({ row, reason: 'Не здано (нулі не пушимо)' });
        continue;
      }
      if (row.status !== 'completed' || row.grade === null) {
        skipped.push({ row, reason: 'Немає виставленої оцінки' });
        continue;
      }
      if (!m?.mapped) {
        skipped.push({
          row,
          reason: row.assignment.moodle_assignment_id
            ? 'Студента не знайдено в курсі Moodle'
            : 'Роботу не привʼязано до Moodle',
        });
        continue;
      }
      if (m.sync_status === 'synced') {
        continue;
      }
      if (m.sync_status === 'conflict') {
        conflicts.push(row);
      } else {
        ready.push(row);
      }
    }

    return { ready, conflicts, skipped };
  }, [rows]);

  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setSelectedIds(new Set(categorized.ready.map((r) => r.id)));
      setIncludeComments(false);
      setInlineError(null);
    }
    wasOpenRef.current = open;
  }, [open, categorized.ready]);

  const conflictIds = useMemo(
    () => new Set(categorized.conflicts.map((r) => r.id)),
    [categorized.conflicts],
  );
  const hasSelectedConflict = Array.from(selectedIds).some((id) => conflictIds.has(id));

  const toggle = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSubmit = async () => {
    if (selectedIds.size === 0) return;
    setInlineError(null);
    try {
      const res = await pushMut.mutateAsync({
        sessionId,
        moodleToken,
        body: {
          booking_ids: Array.from(selectedIds),
          include_comments: includeComments,
          overwrite_conflicts: hasSelectedConflict,
        },
      });
      onSuccess(
        `У Moodle передано оцінок: ${res.pushed_count}` +
          (res.skipped.length > 0 ? ` (пропущено: ${res.skipped.length}).` : '.'),
      );
      onOpenChange(false);
    } catch (err) {
      setInlineError(formatDefenseError(err));
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Запушити оцінки в Moodle"
      description="Батч-відправка одним запитом на кожне завдання. Роботи зі статусом «Не здано» не передаються."
      className="max-w-[600px]"
    >
      <div className="flex flex-col gap-3.5">
        {categorized.ready.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="font-mono text-[10.5px] font-semibold tracking-wider text-text-dim uppercase">
              Готові до відправки ({categorized.ready.length})
            </span>
            <div className="max-h-44 overflow-y-auto rounded-[8px] border border-border-glass bg-bg-surface">
              {categorized.ready.map((row) => (
                <label
                  key={row.id}
                  className="flex cursor-pointer items-center justify-between gap-2 border-b border-border-subtle px-3 py-2 text-xs last:border-b-0 hover:bg-bg-surface-hover"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(row.id)}
                      onChange={() => toggle(row.id)}
                      className="h-3.5 w-3.5 shrink-0 accent-[var(--accent-color)]"
                    />
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate font-sans font-medium text-text-main">
                        {row.student_name}
                      </span>
                      <span className="truncate font-mono text-[10px] text-text-dim">
                        {row.assignment.title}
                      </span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {row.moodle?.sync_status === 'outdated' && (
                      <Badge variant="warn" className="text-[10px]">
                        Оновити
                      </Badge>
                    )}
                    <span className="font-mono text-xs font-semibold text-text-main tabular-nums">
                      {row.grade !== null ? formatGrade(row.grade) : '—'}
                    </span>
                  </div>
                </label>
              ))}
            </div>
          </div>
        )}

        {categorized.conflicts.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="font-mono text-[10.5px] font-semibold tracking-wider text-[var(--status-warn-fg)] uppercase">
              Конфлікти — у Moodle вже є інша оцінка ({categorized.conflicts.length})
            </span>
            <div className="max-h-40 overflow-y-auto rounded-[8px] border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)]">
              {categorized.conflicts.map((row) => (
                <label
                  key={row.id}
                  className="flex cursor-pointer items-center justify-between gap-2 border-b border-[var(--status-warn-border)]/40 px-3 py-2 text-xs last:border-b-0"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(row.id)}
                      onChange={() => toggle(row.id)}
                      className="h-3.5 w-3.5 shrink-0 accent-[var(--accent-color)]"
                    />
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate font-sans font-medium text-text-main">
                        {row.student_name}
                      </span>
                      <span className="truncate font-mono text-[10px] text-text-muted">
                        {row.assignment.title}
                      </span>
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-[var(--status-warn-fg)] tabular-nums">
                    Moodle: {row.moodle?.moodle_grade !== null && row.moodle?.moodle_grade !== undefined ? formatGrade(row.moodle.moodle_grade) : '—'} →{' '}
                    {row.grade !== null ? formatGrade(row.grade) : '—'}
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}

        {categorized.ready.length === 0 && categorized.conflicts.length === 0 && (
          <div className="rounded-[8px] border border-border-glass bg-bg-surface px-4 py-6 text-center font-sans text-xs text-text-muted">
            Усі захищені та привʼязані до Moodle оцінки вже синхронізовані.
          </div>
        )}

        {categorized.skipped.length > 0 && (
          <details className="rounded-[8px] border border-border-glass bg-bg-surface px-3 py-2 text-xs">
            <summary className="cursor-pointer select-none font-mono text-[11px] text-text-muted hover:text-text-main">
              Пропущено ({categorized.skipped.length})
            </summary>
            <ul className="m-0 mt-2 flex max-h-32 list-none flex-col gap-1 overflow-y-auto p-0">
              {categorized.skipped.map(({ row, reason }) => (
                <li
                  key={row.id}
                  className="flex min-w-0 flex-wrap items-baseline justify-between gap-2 text-[11px]"
                >
                  <span className="truncate font-sans text-text-main">{row.student_name}</span>
                  <span className="font-sans text-text-dim">{reason}</span>
                </li>
              ))}
            </ul>
          </details>
        )}

        {(categorized.ready.length > 0 || categorized.conflicts.length > 0) && (
          <label className="flex cursor-pointer items-center gap-2 font-sans text-xs text-text-muted">
            <input
              type="checkbox"
              checked={includeComments}
              onChange={(e) => setIncludeComments(e.target.checked)}
              className="h-3.5 w-3.5 shrink-0 accent-[var(--accent-color)]"
            />
            <span>Також передати внутрішні нотатки викладача як коментар у Moodle</span>
          </label>
        )}

        {inlineError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[8px] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 font-sans text-xs text-[var(--status-danger-fg)]"
          >
            <AlertCircle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0" />
            <span>{inlineError}</span>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-border-subtle pt-3">
          <Button
            variant="secondary"
            size="sm"
            disabled={pushMut.isPending}
            onClick={() => onOpenChange(false)}
          >
            Скасувати
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={pushMut.isPending || selectedIds.size === 0}
            onClick={() => void handleSubmit()}
          >
            {pushMut.isPending ? (
              <Loader2 size={12} strokeWidth={2} className="animate-spin" />
            ) : (
              <ArrowUpFromLine size={12} strokeWidth={1.85} />
            )}
            <span>Запушити ({selectedIds.size})</span>
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export interface MoodlePullModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sessionId: string;
  rows: TeacherTableRow[];
  moodleToken?: string | null;
  onSuccess: (message: string) => void;
}

export function MoodlePullModal({
  open,
  onOpenChange,
  sessionId,
  rows,
  moodleToken,
  onSuccess,
}: MoodlePullModalProps) {
  const pullMut = usePullSessionGradesFromMoodle();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [inlineError, setInlineError] = useState<string | null>(null);

  const candidates = useMemo(() => {
    const emptyLocal: TeacherTableRow[] = [];
    const differentLocal: TeacherTableRow[] = [];
    for (const row of rows) {
      const m = row.moodle;
      if (!m?.mapped || m.moodle_grade === null || m.moodle_grade === undefined) continue;
      if (row.grade === null) {
        emptyLocal.push(row);
      } else if (Math.abs(row.grade - m.moodle_grade) >= 1e-4) {
        differentLocal.push(row);
      }
    }
    return { emptyLocal, differentLocal };
  }, [rows]);

  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setSelectedIds(new Set(candidates.emptyLocal.map((r) => r.id)));
      setInlineError(null);
    }
    wasOpenRef.current = open;
  }, [open, candidates.emptyLocal]);

  const toggle = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSubmit = async () => {
    if (selectedIds.size === 0) return;
    setInlineError(null);
    try {
      const res = await pullMut.mutateAsync({
        sessionId,
        moodleToken,
        body: { booking_ids: Array.from(selectedIds) },
      });
      onSuccess(`Підтягнуто оцінок із Moodle: ${res.pulled_count}.`);
      onOpenChange(false);
    } catch (err) {
      setInlineError(formatDefenseError(err));
    }
  };

  const renderGroup = (title: string, items: TeacherTableRow[], tone: 'neutral' | 'warn') => (
    <div className="flex flex-col gap-1.5">
      <span
        className={cn(
          'font-mono text-[10.5px] font-semibold tracking-wider uppercase',
          tone === 'warn' ? 'text-[var(--status-warn-fg)]' : 'text-text-dim',
        )}
      >
        {title} ({items.length})
      </span>
      <div
        className={cn(
          'max-h-44 overflow-y-auto rounded-[8px] border',
          tone === 'warn'
            ? 'border-[var(--status-warn-border)] bg-[var(--status-warn-bg)]'
            : 'border-border-glass bg-bg-surface',
        )}
      >
        {items.map((row) => (
          <label
            key={row.id}
            className="flex cursor-pointer items-center justify-between gap-2 border-b border-border-subtle px-3 py-2 text-xs last:border-b-0 hover:bg-bg-surface-hover"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <input
                type="checkbox"
                checked={selectedIds.has(row.id)}
                onChange={() => toggle(row.id)}
                className="h-3.5 w-3.5 shrink-0 accent-[var(--accent-color)]"
              />
              <div className="flex min-w-0 flex-col">
                <span className="truncate font-sans font-medium text-text-main">
                  {row.student_name}
                </span>
                <span className="truncate font-mono text-[10px] text-text-dim">
                  {row.assignment.title}
                </span>
              </div>
            </div>
            <span className="shrink-0 font-mono text-[11px] tabular-nums">
              <span className="text-text-dim">
                {row.grade !== null ? formatGrade(row.grade) : '—'}
              </span>
              <span className="mx-1 text-text-dim">→</span>
              <span className="font-semibold text-text-main">
                {row.moodle?.moodle_grade !== null && row.moodle?.moodle_grade !== undefined
                  ? formatGrade(row.moodle.moodle_grade)
                  : '—'}
              </span>
            </span>
          </label>
        ))}
      </div>
    </div>
  );

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Підтягнути оцінки з Moodle"
      description="Запише обрані оцінки з Moodle у таблицю черги й синхронізує статус."
      className="max-w-[560px]"
    >
      <div className="flex flex-col gap-3.5">
        {candidates.emptyLocal.length > 0 &&
          renderGroup('Нові оцінки з Moodle', candidates.emptyLocal, 'neutral')}
        {candidates.differentLocal.length > 0 &&
          renderGroup('Відрізняються від локальних', candidates.differentLocal, 'warn')}
        {candidates.emptyLocal.length === 0 && candidates.differentLocal.length === 0 && (
          <div className="rounded-[8px] border border-border-glass bg-bg-surface px-4 py-6 text-center font-sans text-xs text-text-muted">
            Нових або відмінних оцінок у Moodle не знайдено.
          </div>
        )}

        {inlineError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[8px] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 font-sans text-xs text-[var(--status-danger-fg)]"
          >
            <AlertCircle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0" />
            <span>{inlineError}</span>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-border-subtle pt-3">
          <Button
            variant="secondary"
            size="sm"
            disabled={pullMut.isPending}
            onClick={() => onOpenChange(false)}
          >
            Скасувати
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={pullMut.isPending || selectedIds.size === 0}
            onClick={() => void handleSubmit()}
          >
            {pullMut.isPending ? (
              <Loader2 size={12} strokeWidth={2} className="animate-spin" />
            ) : (
              <ArrowDownToLine size={12} strokeWidth={1.85} />
            )}
            <span>Підтягнути ({selectedIds.size})</span>
          </Button>
        </div>
      </div>
    </Modal>
  );
}
