import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  Copy,
  ExternalLink,
  MapPin,
  Pencil,
  RefreshCw,
  UserPlus,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { cn } from '@/shared/lib/cn';
import { MoodleConnectionControl, useMoodleToken } from '@/shared/moodle';
import { AlertBanner, Badge, Button, ConfirmModal, Select } from '@/shared/ui';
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
  formatDateShort,
  formatTimeRange,
  isHttpUrl,
  isSessionExpired,
  SESSION_STATUS_META,
} from '../utils';
import { ManualBookingModal } from './ManualBookingModal';
import { MoodlePullModal, MoodlePushModal } from './MoodleSyncModals';
import { QueueRow } from './QueueRow';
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
        <AlertBanner
          variant="danger"
          icon={false}
          action={
            <button
              type="button"
              onClick={() => setInlineError(null)}
              className="cursor-pointer border-0 bg-transparent p-0 font-mono text-[11px] text-[var(--status-danger-fg)] opacity-80 hover:opacity-100"
            >
              Сховати
            </button>
          }
        >
          {inlineError}
        </AlertBanner>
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
