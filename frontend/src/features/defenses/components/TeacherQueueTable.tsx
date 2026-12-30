import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowRightLeft,
  ArrowUpDown,
  ArrowUpFromLine,
  Check,
  Copy,
  ExternalLink,
  MapPin,
  MessageSquare,
  Pencil,
  RefreshCw,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/shared/lib/cn';
import { MoodleConnectionControl, useMoodleToken } from '@/shared/moodle';
import { Badge, Button, ConfirmModal, Select } from '@/shared/ui';
import { formatDefenseError } from '../api';
import {
  useCancelDefenseBooking,
  useDefenseSessionTable,
  useUpdateDefenseBooking,
  useUpdateDefenseSession,
} from '../hooks';
import type {
  DefenseBookingStatus,
  DefenseSession,
  DefenseSessionStatus,
  TeacherTableRow,
} from '../types';
import {
  BOOKING_STATUS_META,
  formatDateShort,
  formatGrade,
  formatTime,
  formatTimeRange,
  isHttpUrl,
  isSessionExpired,
  SESSION_STATUS_META,
} from '../utils';
import { ManualBookingModal } from './ManualBookingModal';
import { MoodlePullModal, MoodlePushModal } from './MoodleSyncModals';
import { ReorderBookingModal } from './ReorderBookingModal';
import { SubmissionPreviewModal } from './SubmissionPreviewModal';
import { TeacherNoteModal } from './TeacherNoteModal';
import { TransferBookingModal } from './TransferBookingModal';

export interface TeacherQueueTableProps {
  session: DefenseSession;
  allSessions: DefenseSession[];
  onNotify: (type: 'success' | 'error', message: string) => void;
  onEditSession: () => void;
}

const SESSION_STATUS_OPTIONS: { value: DefenseSessionStatus; label: string }[] = [
  { value: 'draft', label: 'Чернетка' },
  { value: 'open', label: 'Відкрита' },
  { value: 'closed', label: 'Закрита' },
];

const BOOKING_STATUS_OPTIONS: { value: DefenseBookingStatus; label: string }[] = [
  { value: 'active', label: BOOKING_STATUS_META.active.label },
  { value: 'completed', label: BOOKING_STATUS_META.completed.label },
  { value: 'failed', label: BOOKING_STATUS_META.failed.label },
  { value: 'cancelled', label: BOOKING_STATUS_META.cancelled.label },
];

interface QueueRowProps {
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

function QueueRow({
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

  useEffect(() => {
    setGradeDraft(serverGrade);
    gradeInFlightRef.current = null;
  }, [serverGrade]);

  const commitGrade = async () => {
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

export function TeacherQueueTable({
  session,
  allSessions,
  onNotify,
  onEditSession,
}: TeacherQueueTableProps) {
  const { sessionToken, mode: moodleMode, tokenVersion } = useMoodleToken();
  const [manualOpen, setManualOpen] = useState(false);
  const [transferTarget, setTransferTarget] = useState<TeacherTableRow | null>(null);
  const [reorderTarget, setReorderTarget] = useState<TeacherTableRow | null>(null);
  const [removeTarget, setRemoveTarget] = useState<TeacherTableRow | null>(null);
  const [submissionTarget, setSubmissionTarget] = useState<TeacherTableRow | null>(null);
  const [noteTarget, setNoteTarget] = useState<TeacherTableRow | null>(null);
  const [pushModalOpen, setPushModalOpen] = useState(false);
  const [pullModalOpen, setPullModalOpen] = useState(false);
  const [copiedLocation, setCopiedLocation] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);

  const tableQuery = useDefenseSessionTable(session.id, {
    moodleToken: sessionToken,
    moodleKey: `${moodleMode}:${tokenVersion}`,
  });
  const liveSession = tableQuery.data?.session ?? session;
  const rows = tableQuery.data?.rows ?? [];
  const moodleEnriched = Boolean(tableQuery.data?.moodle_enriched);
  const moodleError = tableQuery.data?.moodle_error ?? null;
  const moodleLinked = Boolean(liveSession.moodle_course_id);

  const moodleStats = useMemo(() => {
    let pushReady = 0;
    let conflicts = 0;
    let pullable = 0;
    for (const r of rows) {
      const m = r.moodle;
      if (!m?.mapped) continue;
      if (m.sync_status === 'pending' || m.sync_status === 'outdated') pushReady += 1;
      if (m.sync_status === 'conflict') conflicts += 1;
      if (
        m.moodle_grade !== null &&
        m.moodle_grade !== undefined &&
        (r.grade === null || Math.abs(r.grade - m.moodle_grade) >= 1e-4)
      ) {
        pullable += 1;
      }
    }
    return { pushReady, conflicts, pullable };
  }, [rows]);

  const updateSessionMut = useUpdateDefenseSession();
  const updateBookingMut = useUpdateDefenseBooking();
  const cancelBookingMut = useCancelDefenseBooking();

  useEffect(() => {
    setInlineError(null);
    setCopiedLocation(false);
  }, [session.id]);

  const statusMeta = SESSION_STATUS_META[liveSession.status];
  const sessionPast = isSessionExpired(liveSession);
  const expired = liveSession.status === 'open' && sessionPast;
  const sessionStatusOptions = useMemo(
    () =>
      SESSION_STATUS_OPTIONS.map((opt) => ({
        ...opt,
        disabled: sessionPast && opt.value !== 'closed' && opt.value !== liveSession.status,
      })),
    [sessionPast, liveSession.status],
  );
  const location = liveSession.location_or_link.trim();
  const locationIsUrl = isHttpUrl(location);

  const counts = useMemo(() => {
    let active = 0;
    let completed = 0;
    let failed = 0;
    for (const r of rows) {
      if (r.status === 'active') active += 1;
      else if (r.status === 'completed') completed += 1;
      else if (r.status === 'failed') failed += 1;
    }
    return { active, completed, failed };
  }, [rows]);

  const handleSessionStatusChange = async (nextStatus: DefenseSessionStatus) => {
    if (nextStatus === liveSession.status) return;
    setInlineError(null);
    try {
      await updateSessionMut.mutateAsync({
        sessionId: liveSession.id,
        body: { status: nextStatus },
      });
      onNotify('success', `Статус сесії змінено на «${SESSION_STATUS_META[nextStatus].label}».`);
    } catch (err) {
      const msg = formatDefenseError(err);
      setInlineError(msg);
      onNotify('error', msg);
    }
  };

  const handleCopyLocation = async () => {
    if (!location) return;
    try {
      await navigator.clipboard.writeText(location);
      setCopiedLocation(true);
      window.setTimeout(() => setCopiedLocation(false), 1800);
    } catch {
      onNotify('error', 'Не вдалося скопіювати локацію.');
    }
  };

  const handleRowStatusChange = async (row: TeacherTableRow, nextStatus: DefenseBookingStatus) => {
    setInlineError(null);
    try {
      await updateBookingMut.mutateAsync({
        bookingId: row.id,
        sessionId: liveSession.id,
        body: { status: nextStatus },
      });
    } catch (err) {
      const msg = formatDefenseError(err);
      setInlineError(msg);
      onNotify('error', msg);
    }
  };

  const handleRowGradeCommit = async (
    row: TeacherTableRow,
    grade: number | null,
  ): Promise<boolean> => {
    setInlineError(null);
    try {
      const updated = await updateBookingMut.mutateAsync({
        bookingId: row.id,
        sessionId: liveSession.id,
        body: { grade },
      });
      if (grade !== null && row.status === 'active' && updated.status === 'completed') {
        onNotify('success', `${row.student_name}: оцінка ${grade}, статус оновлено на «Захищено».`);
      }
      return true;
    } catch (err) {
      const msg = formatDefenseError(err);
      setInlineError(msg);
      onNotify('error', msg);
      return false;
    }
  };

  const handleRowNoteCommit = async (row: TeacherTableRow, note: string): Promise<boolean> => {
    setInlineError(null);
    try {
      await updateBookingMut.mutateAsync({
        bookingId: row.id,
        sessionId: liveSession.id,
        body: { teacher_note: note },
      });
      return true;
    } catch (err) {
      const msg = formatDefenseError(err);
      setInlineError(msg);
      onNotify('error', msg);
      return false;
    }
  };

  const handleConfirmRemove = async () => {
    if (!removeTarget) return;
    setInlineError(null);
    try {
      await cancelBookingMut.mutateAsync({
        bookingId: removeTarget.id,
        sessionId: liveSession.id,
      });
      onNotify(
        'success',
        `Запис ${removeTarget.student_name} (#${String(removeTarget.queue_position).padStart(2, '0')}) прибрано з черги.`,
      );
      setRemoveTarget(null);
    } catch (err) {
      const msg = formatDefenseError(err);
      setInlineError(msg);
      onNotify('error', msg);
    }
  };

  const rowBusy = updateBookingMut.isPending || cancelBookingMut.isPending;

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-4">
      {/* Compact Session Toolbar */}
      <div className="flex flex-col gap-3 rounded-[10px] border border-border-glass bg-bg-panel-solid p-3.5 sm:p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="m-0 min-w-0 font-sans text-[15px] font-semibold tracking-[-0.01em] text-text-main">
                {liveSession.title}
              </h2>
              <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-text-muted tabular-nums">
              <span>{liveSession.stream_code}</span>
              <span>·</span>
              <span>
                {formatDateShort(liveSession.starts_at)},{' '}
                {formatTimeRange(liveSession.starts_at, liveSession.ends_at)}
              </span>
              <span>·</span>
              <span>{liveSession.avg_duration_min} хв/слот</span>
              {liveSession.groups.length > 0 && (
                <>
                  <span>·</span>
                  <span className="text-text-dim">
                    {liveSession.groups.map((g) => g.name).join(', ')}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-[6px] border border-border-glass bg-bg-surface px-2.5 py-1 font-mono text-[11px] font-semibold text-text-main tabular-nums">
              {liveSession.occupied_tickets_count} / {liveSession.max_tickets}
            </span>

            <div className="w-[122px]">
              <Select
                size="sm"
                value={liveSession.status}
                disabled={updateSessionMut.isPending}
                options={sessionStatusOptions}
                ariaLabel="Швидка зміна статусу сесії"
                onValueChange={(next) =>
                  void handleSessionStatusChange(next as DefenseSessionStatus)
                }
              />
            </div>

            <Button
              variant="secondary"
              size="icon"
              className="h-7 w-7"
              title="Редагувати сесію"
              aria-label="Редагувати сесію"
              onClick={onEditSession}
            >
              <Pencil size={13} strokeWidth={1.75} />
            </Button>

            <Button variant="primary" size="sm" onClick={() => setManualOpen(true)}>
              <UserPlus size={13} strokeWidth={1.75} />
              <span>Додати студента</span>
            </Button>
          </div>
        </div>

        {(location || liveSession.description.trim()) && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-border-subtle pt-2.5 text-xs">
            {location && (
              <div className="flex min-w-0 items-center gap-1.5 text-text-muted">
                <MapPin size={12} strokeWidth={1.75} className="shrink-0 text-text-dim" />
                <span className="max-w-[260px] truncate font-mono text-[11px]" title={location}>
                  {location}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyLocation()}
                  title="Скопіювати локацію"
                  aria-label="Скопіювати локацію"
                  className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded border border-transparent bg-transparent text-text-dim transition-colors hover:bg-bg-surface-hover hover:text-text-main"
                >
                  {copiedLocation ? (
                    <Check
                      size={11}
                      strokeWidth={2.25}
                      className="text-[var(--status-success-fg)]"
                    />
                  ) : (
                    <Copy size={11} strokeWidth={1.75} />
                  )}
                </button>
                {locationIsUrl && (
                  <a
                    href={location}
                    target="_blank"
                    rel="noreferrer"
                    title="Відкрити посилання"
                    aria-label="Відкрити посилання"
                    className="inline-flex h-5 w-5 items-center justify-center rounded text-text-dim transition-colors hover:bg-bg-surface-hover hover:text-accent"
                  >
                    <ExternalLink size={11} strokeWidth={1.75} />
                  </a>
                )}
              </div>
            )}
            {liveSession.description.trim() && (
              <span className="min-w-0 font-sans text-[11px] text-text-dim">
                {liveSession.description.trim()}
              </span>
            )}
          </div>
        )}
        {/* Compact Moodle Sync Toolbar */}
        {moodleLinked && (
          <div
            data-tour="defenses.teacher.moodle"
            className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-2.5"
          >
            <div className="flex flex-wrap items-center gap-2">
              <MoodleConnectionControl size="sm" />
              {moodleEnriched && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-[11px]"
                  disabled={tableQuery.isFetching}
                  onClick={() => void tableQuery.refetch()}
                >
                  <RefreshCw
                    size={12}
                    strokeWidth={1.75}
                    className={cn(tableQuery.isFetching && 'animate-spin')}
                  />
                  <span>Оновити</span>
                </Button>
              )}
            </div>

            {moodleEnriched && (
              <div className="flex flex-wrap items-center gap-2">
                {moodleStats.pullable > 0 && (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="h-7 px-2.5 font-mono text-[11px]"
                    onClick={() => setPullModalOpen(true)}
                  >
                    <ArrowDownToLine size={12} strokeWidth={1.75} />
                    <span>Підтягнути ({moodleStats.pullable})</span>
                  </Button>
                )}
                <Button
                  variant={moodleStats.pushReady > 0 ? 'primary' : 'secondary'}
                  size="sm"
                  className="h-7 px-2.5 font-mono text-[11px]"
                  onClick={() => setPushModalOpen(true)}
                >
                  <ArrowUpFromLine size={12} strokeWidth={1.75} />
                  <span>
                    Запушити в Moodle
                    {moodleStats.pushReady + moodleStats.conflicts > 0
                      ? ` (${moodleStats.pushReady}${moodleStats.conflicts > 0 ? `+${moodleStats.conflicts}!` : ''})`
                      : ''}
                  </span>
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Moodle Upstream Warning (local queue remains fully usable) */}
      {moodleError && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--status-warn-border)] border-l-[3px] border-l-[var(--status-warn-fg)] bg-[var(--status-warn-bg)] px-3 py-2 font-sans text-xs text-[var(--status-warn-fg)]">
          <div className="flex min-w-0 items-center gap-2">
            <AlertTriangle size={13} strokeWidth={1.75} className="shrink-0" />
            <span>Moodle зараз недоступний: {moodleError}. Локальна черга працює.</span>
          </div>
          <MoodleConnectionControl size="sm" />
        </div>
      )}

      {/* Expired Open Session Notice */}
      {expired && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-[10px] border border-[var(--status-warn-border)] border-l-[3px] border-l-[var(--status-warn-fg)] bg-[var(--status-warn-bg)] px-3.5 py-2.5">
          <div className="flex min-w-0 items-center gap-2 font-sans text-xs text-[var(--status-warn-fg)]">
            <AlertTriangle size={14} strokeWidth={1.75} className="shrink-0" />
            <span>Час цієї сесії вже минув — якщо захист завершено, варто закрити запис.</span>
          </div>
          <Button
            variant="secondary"
            size="sm"
            disabled={updateSessionMut.isPending}
            onClick={() => void handleSessionStatusChange('closed')}
          >
            Закрити сесію
          </Button>
        </div>
      )}

      {/* Inline Error Banner */}
      {inlineError && (
        <div className="flex items-center justify-between gap-2 rounded-[8px] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 font-sans text-xs text-[var(--status-danger-fg)]">
          <span>{inlineError}</span>
          <button
            type="button"
            onClick={() => setInlineError(null)}
            className="cursor-pointer border-0 bg-transparent p-0 font-mono text-[11px] text-[var(--status-danger-fg)] opacity-80 hover:opacity-100"
          >
            Сховати
          </button>
        </div>
      )}

      {/* High-Density Queue Data Table */}
      <div className="flex min-w-0 flex-col overflow-hidden rounded-[10px] border border-border-glass bg-bg-surface">
        <div className="max-h-[calc(100vh-340px)] min-h-[240px] overflow-auto">
          <table
            className={cn(
              'w-full border-collapse text-left',
              moodleEnriched ? 'min-w-[780px]' : 'min-w-[700px]',
            )}
          >
            <thead className="sticky top-0 z-10 bg-bg-panel-solid">
              <tr className="h-8 border-b border-border-glass bg-bg-panel-solid font-sans text-[11px] font-medium tracking-[0.02em] text-text-dim uppercase">
                <th className="w-10 pr-1.5 pl-3">#</th>
                <th className="w-14 px-2">~Час</th>
                <th className="px-2">Студент</th>
                <th className="px-2">Група</th>
                <th className="px-2">Робота</th>
                <th className="w-[116px] px-2">Статус</th>
                {moodleEnriched && <th className="px-2">Сабміт</th>}
                <th className="w-[92px] px-2">Оцінка</th>
                <th className="pr-3 pl-1.5 text-right">Дії</th>
              </tr>
            </thead>
            <tbody>
              {tableQuery.isLoading ? (
                <tr>
                  <td
                    colSpan={moodleEnriched ? 9 : 8}
                    className="px-4 py-10 text-center font-sans text-xs text-text-dim"
                  >
                    Завантаження черги сесії...
                  </td>
                </tr>
              ) : tableQuery.isError ? (
                <tr>
                  <td
                    colSpan={moodleEnriched ? 9 : 8}
                    className="px-4 py-10 text-center font-sans text-xs text-[var(--status-danger-fg)]"
                  >
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <span>{formatDefenseError(tableQuery.error)}</span>
                      <Button variant="outline" size="sm" onClick={() => void tableQuery.refetch()}>
                        Спробувати ще раз
                      </Button>
                    </div>
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={moodleEnriched ? 9 : 8}
                    className="px-4 py-12 text-center font-sans text-xs text-text-muted"
                  >
                    <div className="flex flex-col items-center gap-2.5">
                      <span>У цій черзі поки немає жодного запису.</span>
                      <Button variant="secondary" size="sm" onClick={() => setManualOpen(true)}>
                        <UserPlus size={13} strokeWidth={1.75} />
                        <span>Додати студента вручну</span>
                      </Button>
                    </div>
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <QueueRow
                    key={row.id}
                    row={row}
                    busy={rowBusy}
                    showMoodle={moodleEnriched}
                    onStatusChange={handleRowStatusChange}
                    onGradeCommit={handleRowGradeCommit}
                    onValidationError={(msg) => onNotify('error', msg)}
                    onOpenSubmission={(r) => setSubmissionTarget(r)}
                    onOpenNote={(r) => setNoteTarget(r)}
                    onTransfer={(r) => setTransferTarget(r)}
                    onReorder={(r) => setReorderTarget(r)}
                    onRemove={(r) => setRemoveTarget(r)}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>

        {rows.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle bg-bg-panel-solid px-3.5 py-2 font-mono text-[11px] text-text-dim tabular-nums">
            <span>Усього записів: {rows.length}</span>
            <div className="flex flex-wrap items-center gap-3">
              <span>Активних: {counts.active}</span>
              <span className="text-[var(--status-success-fg)]">Захищено: {counts.completed}</span>
              {counts.failed > 0 && (
                <span className="text-[var(--status-danger-fg)]">Не здано: {counts.failed}</span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Modals */}
      <ManualBookingModal
        open={manualOpen}
        onOpenChange={setManualOpen}
        session={liveSession}
        onSuccess={(msg) => onNotify('success', msg)}
      />

      <TransferBookingModal
        open={transferTarget !== null}
        onOpenChange={(open) => {
          if (!open) setTransferTarget(null);
        }}
        session={liveSession}
        booking={transferTarget}
        allSessions={allSessions}
        onSuccess={(msg) => onNotify('success', msg)}
      />

      <ReorderBookingModal
        open={reorderTarget !== null}
        onOpenChange={(open) => {
          if (!open) setReorderTarget(null);
        }}
        session={liveSession}
        booking={reorderTarget}
        rows={rows}
        onSuccess={(msg) => onNotify('success', msg)}
      />

      <SubmissionPreviewModal
        open={submissionTarget !== null}
        onOpenChange={(open) => {
          if (!open) setSubmissionTarget(null);
        }}
        row={submissionTarget}
        moodleToken={sessionToken}
      />

      <TeacherNoteModal
        open={noteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setNoteTarget(null);
        }}
        row={noteTarget}
        pending={updateBookingMut.isPending}
        onSave={handleRowNoteCommit}
      />

      <MoodlePushModal
        open={pushModalOpen}
        onOpenChange={setPushModalOpen}
        sessionId={liveSession.id}
        rows={rows}
        moodleToken={sessionToken}
        onSuccess={(msg) => onNotify('success', msg)}
      />

      <MoodlePullModal
        open={pullModalOpen}
        onOpenChange={setPullModalOpen}
        sessionId={liveSession.id}
        rows={rows}
        moodleToken={sessionToken}
        onSuccess={(msg) => onNotify('success', msg)}
      />

      <ConfirmModal
        open={removeTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRemoveTarget(null);
        }}
        title="Прибрати запис із черги?"
        description={
          removeTarget
            ? `Запис ${removeTarget.student_name} (#${String(removeTarget.queue_position).padStart(2, '0')} · ${removeTarget.assignment.title}) буде скасовано, а слот звільниться.`
            : ''
        }
        confirmLabel="Прибрати"
        pending={cancelBookingMut.isPending}
        onConfirm={handleConfirmRemove}
      />
    </div>
  );
}
