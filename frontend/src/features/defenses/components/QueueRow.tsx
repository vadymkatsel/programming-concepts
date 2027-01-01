import {
  ArrowRightLeft,
  ArrowUpDown,
  Check,
  ExternalLink,
  MessageSquare,
  Trash2,
} from 'lucide-react';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { cn } from '@/shared/lib/cn';
import { Badge, Button, Select } from '@/shared/ui';
import type { DefenseBookingStatus, TeacherTableRow } from '../types';
import { BOOKING_STATUS_META, formatGrade, formatTime } from '../utils';

const BOOKING_STATUS_OPTIONS: { value: DefenseBookingStatus; label: string }[] = [
  { value: 'active', label: BOOKING_STATUS_META.active.label },
  { value: 'completed', label: BOOKING_STATUS_META.completed.label },
  { value: 'failed', label: BOOKING_STATUS_META.failed.label },
  { value: 'cancelled', label: BOOKING_STATUS_META.cancelled.label },
];

export interface QueueRowProps {
  row: TeacherTableRow;
  busy: boolean;
  showMoodle: boolean;
  onStatusChange: (row: TeacherTableRow, status: DefenseBookingStatus) => Promise<void>;
  onGradeCommit: (row: TeacherTableRow, grade: number | null) => Promise<boolean>;
  onValidationError: (message: string) => void;
  onOpenSubmission: (row: TeacherTableRow) => void;
  onOpenNote: (row: TeacherTableRow) => void;
  onTransfer: (row: TeacherTableRow) => void;
  onReorder: (row: TeacherTableRow) => void;
  onRemove: (row: TeacherTableRow) => void;
}

function SyncIndicator({ row }: { row: TeacherTableRow }) {
  const moodle = row.moodle;
  if (!moodle) return null;
  if (moodle.sync_status === 'synced') {
    return (
      <span
        className="inline-flex items-center gap-0.5 font-mono text-[10px] text-[var(--status-success-fg)]"
        title="Оцінка синхронізована з Moodle"
      >
        <Check size={10} strokeWidth={2.5} />
        <span>Moodle</span>
      </span>
    );
  }
  if (moodle.sync_status === 'pending') {
    return (
      <span
        className="font-mono text-[10px] text-accent"
        title="Очікує відправки в Moodle"
      >
        • не в Moodle
      </span>
    );
  }
  if (moodle.sync_status === 'outdated') {
    return (
      <span
        className="font-mono text-[10px] text-[var(--status-warn-fg)]"
        title="Оцінку змінено локально після останнього пушу"
      >
        • оновити
      </span>
    );
  }
  if (moodle.sync_status === 'conflict') {
    return (
      <span
        className="font-mono text-[10px] font-medium text-[var(--status-warn-fg)] tabular-nums"
        title="У Moodle вже стоїть інша оцінка"
      >
        M: {moodle.moodle_grade !== null && moodle.moodle_grade !== undefined ? formatGrade(moodle.moodle_grade) : '—'}
      </span>
    );
  }
  return null;
}

function SubmissionCell({
  row,
  onOpenSubmission,
}: {
  row: TeacherTableRow;
  onOpenSubmission: (row: TeacherTableRow) => void;
}) {
  const moodle = row.moodle;
  if (!moodle?.mapped) {
    return (
      <span
        className="font-mono text-[10px] text-text-dim"
        title={
          row.assignment.moodle_assignment_id
            ? 'Студента не знайдено в курсі Moodle'
            : 'Роботу не привʼязано до Moodle'
        }
      >
        —
      </span>
    );
  }
  if (moodle.submission_status === 'new') {
    return (
      <Badge variant="default" className="text-[10px]">
        Не здано
      </Badge>
    );
  }
  if (moodle.submission_status === 'draft') {
    return (
      <button
        type="button"
        onClick={() => onOpenSubmission(row)}
        className="cursor-pointer border-0 bg-transparent p-0"
      >
        <Badge variant="warn" className="text-[10px]">
          Чернетка
        </Badge>
      </button>
    );
  }

  const links = moodle.links ?? [];
  const files = moodle.files ?? [];
  const firstLink = links.find((l) => /^https?:\/\//i.test(l.url));
  const fileCount = files.length;
  const extraCount = Math.max(0, links.length - (firstLink ? 1 : 0)) + fileCount;

  return (
    <div className="flex items-center gap-1">
      {firstLink ? (
        <a
          href={firstLink.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-6 max-w-[116px] items-center gap-1 rounded-[5px] border border-border-glass bg-bg-panel-solid px-1.5 font-mono text-[10px] font-medium text-text-main no-underline transition-colors hover:border-accent-border hover:text-accent"
          title={firstLink.url}
        >
          <span className="truncate">{firstLink.label}</span>
          <ExternalLink size={9} strokeWidth={2} className="shrink-0 opacity-70" />
        </a>
      ) : fileCount > 0 ? (
        <button
          type="button"
          onClick={() => onOpenSubmission(row)}
          className="inline-flex h-6 max-w-[120px] cursor-pointer items-center gap-1 rounded-[5px] border border-border-glass bg-bg-panel-solid px-1.5 font-mono text-[10px] text-text-main transition-colors hover:border-accent-border hover:text-accent"
        >
          <span className="truncate">
            {fileCount === 1 ? files[0].filename : `${fileCount} файли`}
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => onOpenSubmission(row)}
          className="cursor-pointer border-0 bg-transparent p-0"
        >
          <Badge variant="success" className="text-[10px]">
            Здано
          </Badge>
        </button>
      )}
      <button
        type="button"
        onClick={() => onOpenSubmission(row)}
        title="Переглянути деталі сабміту"
        aria-label={`Переглянути сабміт ${row.student_name}`}
        className="inline-flex h-6 cursor-pointer items-center justify-center rounded-[5px] border border-transparent bg-transparent px-1 font-mono text-[10px] text-text-dim transition-colors hover:border-border-glass hover:bg-bg-surface-hover hover:text-text-main"
      >
        {extraCount > 0 && firstLink ? `+${extraCount}` : '···'}
      </button>
    </div>
  );
}

export function QueueRow({
  row,
  busy,
  showMoodle,
  onStatusChange,
  onGradeCommit,
  onValidationError,
  onOpenSubmission,
  onOpenNote,
  onTransfer,
  onReorder,
  onRemove,
}: QueueRowProps) {
  const serverGrade = row.grade === null || row.grade === undefined ? '' : String(row.grade);
  const [gradeDraft, setGradeDraft] = useState(serverGrade);
  const gradeInFlightRef = useRef<string | null>(null);
  const skipNextBlurRef = useRef(false);

  useEffect(() => {
    setGradeDraft(serverGrade);
    gradeInFlightRef.current = null;
  }, [serverGrade]);

  const commitGrade = async () => {
    if (skipNextBlurRef.current) {
      skipNextBlurRef.current = false;
      return;
    }
    const trimmed = gradeDraft.trim();
    if (trimmed === serverGrade || gradeInFlightRef.current === trimmed) return;

    if (trimmed === '') {
      gradeInFlightRef.current = '';
      try {
        const ok = await onGradeCommit(row, null);
        if (!ok) setGradeDraft(serverGrade);
      } finally {
        gradeInFlightRef.current = null;
      }
      return;
    }

    const parsed = Number(trimmed.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > row.assignment.max_grade) {
      onValidationError(
        `Оцінка має бути в межах від 0 до ${row.assignment.max_grade} (для ${row.student_name}).`,
      );
      setGradeDraft(serverGrade);
      return;
    }

    gradeInFlightRef.current = trimmed;
    try {
      const ok = await onGradeCommit(row, parsed);
      if (!ok) setGradeDraft(serverGrade);
    } finally {
      gradeInFlightRef.current = null;
    }
  };

  const handleGradeKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      skipNextBlurRef.current = true;
      setGradeDraft(serverGrade);
      e.currentTarget.blur();
    }
  };

  const isActive = row.status === 'active';
  const isCancelled = row.status === 'cancelled';
  const hasNote = Boolean(row.teacher_note?.trim());

  return (
    <tr
      className={cn(
        'border-b border-border-subtle text-xs transition-colors last:border-b-0 hover:bg-bg-surface-hover',
        isCancelled && 'opacity-55',
      )}
    >
      <td className="w-10 py-2 pr-1.5 pl-3 font-mono text-xs font-semibold text-text-main tabular-nums">
        #{String(row.queue_position).padStart(2, '0')}
      </td>
      <td className="w-14 px-2 py-2 font-mono text-[11px] text-text-muted tabular-nums whitespace-nowrap">
        ~{formatTime(row.estimated_start_at)}
      </td>
      <td className="max-w-[175px] px-2 py-2">
        <div className="flex min-w-0 flex-col">
          <span className="truncate font-sans font-medium text-text-main" title={row.student_name}>
            {row.student_name}
          </span>
          <span className="truncate font-mono text-[10px] text-text-dim" title={row.student_email}>
            {row.student_email}
          </span>
        </div>
      </td>
      <td className="px-2 py-2 font-mono text-[11px] text-text-muted whitespace-nowrap">
        {row.group_name ?? '—'}
      </td>
      <td className="max-w-[180px] px-2 py-2">
        <div className="flex min-w-0 flex-col">
          <span className="truncate font-sans text-text-main" title={row.assignment.title}>
            {row.assignment.title}
          </span>
          <span className="truncate font-mono text-[10px] text-text-dim tabular-nums">
            {row.assignment.work_type} · макс. {row.assignment.max_grade}
          </span>
        </div>
      </td>
      <td className="w-[116px] px-2 py-2">
        <Select
          size="sm"
          value={row.status}
          disabled={busy}
          options={BOOKING_STATUS_OPTIONS}
          ariaLabel={`Статус для ${row.student_name}`}
          onValueChange={(next) => {
            if (next !== row.status) {
              void onStatusChange(row, next as DefenseBookingStatus);
            }
          }}
        />
      </td>
      {showMoodle && (
        <td className="px-2 py-2 whitespace-nowrap">
          <SubmissionCell row={row} onOpenSubmission={onOpenSubmission} />
        </td>
      )}
      <td className="w-[92px] px-2 py-2">
        <div className="flex flex-col gap-0.5">
          <div
            className="flex items-center gap-1"
            title="При виставленні оцінки активний запис автоматично отримує статус «Захищено»"
          >
            <input
              type="text"
              inputMode="decimal"
              value={gradeDraft}
              disabled={busy || isCancelled}
              placeholder="—"
              aria-label={`Оцінка для ${row.student_name}`}
              onChange={(e) => setGradeDraft(e.target.value)}
              onBlur={() => void commitGrade()}
              onKeyDown={handleGradeKeyDown}
              className="h-7 w-[50px] min-w-0 rounded-[6px] border border-border-glass bg-bg-panel-solid px-1.5 text-right font-mono text-[11px] text-text-main tabular-nums placeholder:text-text-dim transition-colors hover:border-border-glass-hover focus:border-accent-border focus:outline-none disabled:cursor-not-allowed disabled:opacity-45"
            />
            <span className="font-mono text-[10px] text-text-dim tabular-nums">
              /{row.assignment.max_grade}
            </span>
          </div>
          {showMoodle && <SyncIndicator row={row} />}
        </div>
      </td>
      <td className="py-2 pr-3 pl-1.5 text-right whitespace-nowrap">
        <div className="inline-flex items-center gap-0.5">
          <span
            className="inline-flex"
            title={hasNote ? `Нотатка: ${row.teacher_note}` : 'Додати внутрішню нотатку'}
          >
            <Button
              variant="ghost"
              size="icon"
              className={cn('h-6 w-6', hasNote && 'text-accent')}
              disabled={busy}
              aria-label={`Нотатка для ${row.student_name}`}
              onClick={() => onOpenNote(row)}
            >
              <MessageSquare size={12.5} strokeWidth={1.75} />
            </Button>
          </span>
          <span
            className="inline-flex"
            title={isActive ? 'Перенести в іншу сесію' : 'Переносити можна лише активні записи'}
          >
            <Button
              variant="ghost"
              size="icon"
              className="h-6 w-6"
              disabled={busy || !isActive}
              aria-label="Перенести в іншу сесію"
              onClick={() => onTransfer(row)}
            >
              <ArrowRightLeft size={12.5} strokeWidth={1.75} />
            </Button>
          </span>
          <span
            className="inline-flex"
            title={
              isActive
                ? 'Змінити позицію в черзі'
                : 'Змінювати позицію можна лише для активних записів'
            }
          >
            <Button
              variant="ghost"
              size="icon"
              className="h-6 w-6"
              disabled={busy || !isActive}
              aria-label="Змінити позицію в черзі"
              onClick={() => onReorder(row)}
            >
              <ArrowUpDown size={12.5} strokeWidth={1.75} />
            </Button>
          </span>
          <span
            className="inline-flex"
            title={isCancelled ? 'Запис уже скасовано' : 'Прибрати з черги'}
          >
            <Button
              variant="ghost"
              size="icon"
              className="h-6 w-6 hover:text-[var(--status-danger-fg)]"
              disabled={busy || isCancelled}
              aria-label="Прибрати з черги"
              onClick={() => onRemove(row)}
            >
              <Trash2 size={12.5} strokeWidth={1.75} />
            </Button>
          </span>
        </div>
      </td>
    </tr>
  );
}
