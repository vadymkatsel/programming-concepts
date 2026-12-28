import {
  AlertCircle,
  Calendar,
  CalendarPlus,
  Clock,
  Download,
  ExternalLink,
  LogOut,
  MapPin,
  UserCheck,
} from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/shared/lib/cn';
import { Badge, Button, ConfirmModal } from '@/shared/ui';
import { formatDefenseError } from '../api';
import { useCancelDefenseBooking } from '../hooks';
import type { DefenseBookingStatus, DefenseSession, StudentBooking } from '../types';
import {
  BOOKING_STATUS_META,
  buildGoogleCalendarUrl,
  downloadBookingIcs,
  formatDateShort,
  formatGrade,
  formatTime,
  formatTimeRange,
  hasSessionStarted,
  isHttpUrl,
} from '../utils';

export interface StudentTicketCardProps {
  session: DefenseSession;
  booking: StudentBooking;
}

const STATUS_TICKET_STUB_CLASS: Record<DefenseBookingStatus, string> = {
  active: 'border-accent-border bg-accent-soft text-accent',
  completed:
    'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-fg)]',
  failed:
    'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]',
  cancelled: 'border-border-glass bg-bg-surface text-text-dim',
};

export function StudentTicketCard({ session, booking }: StudentTicketCardProps) {
  const cancelMutation = useCancelDefenseBooking();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const statusMeta = BOOKING_STATUS_META[booking.status];
  const teacherName = session.teacher.full_name.trim();
  const location = session.location_or_link.trim();
  const locationIsLink = isHttpUrl(location);

  let cancelDisabledReason: string | null = null;
  if (booking.status !== 'active') {
    cancelDisabledReason = 'Неможливо скасувати завершений або оцінений запис';
  } else if (session.status !== 'open') {
    cancelDisabledReason = 'Сесію закрито';
  } else if (hasSessionStarted(session)) {
    cancelDisabledReason = 'Сесія вже почалася — звернись до викладача';
  }

  const canCancel = cancelDisabledReason === null;

  async function handleConfirmCancel() {
    setCancelError(null);
    try {
      await cancelMutation.mutateAsync({
        bookingId: booking.id,
        sessionId: session.id,
      });
      setConfirmOpen(false);
    } catch (err) {
      setConfirmOpen(false);
      setCancelError(formatDefenseError(err));
    }
  }

  const isActive = booking.status === 'active';
  const showSessionTitle = !session.title.trim().startsWith('Захист ·');

  return (
    <article
      className={cn(
        'flex min-w-0 flex-col gap-3 rounded-[10px] border bg-bg-panel-solid p-4 transition-colors',
        isActive ? 'border-accent-border/70' : 'border-border-glass',
      )}
    >
      {/* Row 1: Queue stub + assignment title, right time or grade + status */}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span
            className={cn(
              'inline-flex h-7 shrink-0 items-center justify-center rounded-[6px] border px-2.5 font-mono text-xs font-bold leading-none tabular-nums',
              STATUS_TICKET_STUB_CLASS[booking.status],
            )}
          >
            #{booking.queue_position}
          </span>
          <h3 className="m-0 min-w-0 font-sans text-[14.5px] font-semibold leading-snug text-text-main break-words">
            {booking.assignment.title}
          </h3>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {isActive ? (
            <span
              title="Орієнтовний час захисту"
              className="inline-flex items-center gap-1 font-mono text-xs font-medium tabular-nums text-text-main"
            >
              <Clock size={13} strokeWidth={1.75} className="shrink-0 text-text-dim" />
              <span>~{formatTime(booking.estimated_start_at)}</span>
            </span>
          ) : (
            <>
              {booking.grade !== null && (
                <Badge
                  variant={
                    booking.status === 'completed'
                      ? 'success'
                      : booking.status === 'failed'
                        ? 'danger'
                        : 'default'
                  }
                  className="shrink-0 font-mono tabular-nums"
                >
                  {formatGrade(booking.grade)} / {formatGrade(booking.assignment.max_grade)}
                </Badge>
              )}

              <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
            </>
          )}
        </div>
      </div>

      {/* Row 2: Optional custom session title + uniform baseline metadata strip */}
      <div className="flex min-w-0 flex-col gap-1">
        {showSessionTitle && (
          <div className="min-w-0 font-sans text-xs font-medium text-text-main/85 break-words">
            {session.title}
          </div>
        )}

        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1.5 text-xs leading-5 text-text-muted">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <Calendar size={13} strokeWidth={1.75} className="shrink-0 text-text-dim" />
            <span className="font-mono text-[11px] tabular-nums">
              {formatDateShort(session.starts_at)},{' '}
              {formatTimeRange(session.starts_at, session.ends_at)}
            </span>
          </span>
          {teacherName && (
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <UserCheck size={13} strokeWidth={1.75} className="shrink-0 text-text-dim" />
              <span className="truncate">{teacherName}</span>
            </span>
          )}
          {location && (
            <span className="inline-flex min-w-0 max-w-full items-center gap-1.5">
              <MapPin size={13} strokeWidth={1.75} className="shrink-0 text-text-dim" />
              {locationIsLink ? (
                <a
                  href={location}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-w-0 max-w-full items-center gap-1 font-mono text-[11px] text-accent no-underline hover:underline"
                >
                  <span className="truncate">{location}</span>
                  <ExternalLink size={11} strokeWidth={1.75} className="shrink-0" />
                </a>
              ) : (
                <span className="min-w-0 font-mono text-[11px] text-text-muted break-words">
                  {location}
                </span>
              )}
            </span>
          )}
        </div>
      </div>

      {isActive && cancelError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[8px] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 font-sans text-xs text-[var(--status-danger-fg)]"
        >
          <AlertCircle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0" />
          <span className="min-w-0 break-words">{cancelError}</span>
        </div>
      )}

      {/* Row 3: Action bar (active tickets only) */}
      {isActive && (
        <>
          <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-border-subtle pt-3">
            <a
              href={buildGoogleCalendarUrl(session, booking)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-7 items-center gap-1.5 rounded-[6px] border border-border-glass bg-bg-surface px-2.5 font-mono text-[11px] font-medium whitespace-nowrap text-text-main no-underline transition-colors hover:border-border-glass-hover hover:bg-bg-surface-hover"
            >
              <CalendarPlus size={13} strokeWidth={1.75} className="shrink-0 text-text-muted" />
              <span>Google Calendar</span>
            </a>

            <Button
              variant="secondary"
              size="sm"
              onClick={() => downloadBookingIcs(session, booking)}
            >
              <Download size={13} strokeWidth={1.75} />
              <span>.ics</span>
            </Button>

            <span className="inline-flex sm:ml-auto" title={cancelDisabledReason ?? undefined}>
              <Button
                variant="ghost"
                size="sm"
                disabled={!canCancel || cancelMutation.isPending}
                onClick={() => {
                  setCancelError(null);
                  setConfirmOpen(true);
                }}
                className={cn(
                  canCancel &&
                    'border-[var(--status-danger-border)] text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-fg)]',
                )}
              >
                <LogOut size={13} strokeWidth={1.75} />
                <span>Вийти з черги</span>
              </Button>
            </span>
          </div>

          <ConfirmModal
            open={confirmOpen}
            onOpenChange={setConfirmOpen}
            title="Вийти з черги?"
            description={`Ти звільниш місце #${booking.queue_position} для роботи «${booking.assignment.title}». Інші студенти залишаться на своїх позиціях у черзі — зсуву номерів не буде.`}
            confirmLabel="Вийти з черги"
            cancelLabel="Залишитися"
            variant="danger"
            pending={cancelMutation.isPending}
            onConfirm={handleConfirmCancel}
          />
        </>
      )}
    </article>
  );
}
