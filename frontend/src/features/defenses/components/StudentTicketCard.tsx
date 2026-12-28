import {
  AlertCircle,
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

  return (
    <article
      className={cn(
        'flex min-w-0 flex-col gap-3.5 rounded-[10px] border bg-bg-panel-solid p-4 transition-colors',
        booking.status === 'active' ? 'border-accent-border/70' : 'border-border-glass',
      )}
    >
      {/* Top row: queue position, estimated start, status */}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <span
            className={cn(
              'inline-flex items-center rounded-[7px] border px-2.5 py-1 font-mono text-sm font-bold leading-none tabular-nums',
              STATUS_TICKET_STUB_CLASS[booking.status],
            )}
          >
            #{booking.queue_position}
          </span>
          <span className="inline-flex items-baseline gap-1.5">
            <span className="inline-flex items-center gap-1 font-mono text-xs font-medium text-text-main tabular-nums">
              <Clock size={12} strokeWidth={1.75} className="shrink-0 self-center text-text-dim" />
              <span>~{formatTime(booking.estimated_start_at)}</span>
            </span>
            <span className="font-sans text-[11px] text-text-dim">орієнтовно</span>
          </span>
        </div>

        <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
      </div>

      {/* Middle: assignment details & session meta */}
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="m-0 font-sans text-sm font-semibold leading-snug text-text-main break-words">
              {booking.assignment.title}
            </h3>
            <div className="mt-0.5 font-mono text-[11px] text-text-dim">
              {booking.assignment.work_type}
            </div>
          </div>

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
              {booking.grade} / {booking.assignment.max_grade}
            </Badge>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-1 pt-1 font-sans text-xs text-text-muted">
          <div className="min-w-0 font-medium text-text-main/90 break-words">{session.title}</div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-text-muted tabular-nums">
            <span>{formatDateShort(session.starts_at)}</span>
            <span>{formatTimeRange(session.starts_at, session.ends_at)}</span>
            <span className="inline-flex items-center gap-1 font-sans text-xs">
              <UserCheck size={12} strokeWidth={1.75} className="shrink-0 text-text-dim" />
              <span className="truncate">{session.teacher.full_name}</span>
            </span>
          </div>

          {location && (
            <div className="flex min-w-0 items-start gap-1.5 pt-0.5">
              <MapPin size={12} strokeWidth={1.75} className="mt-0.5 shrink-0 text-text-dim" />
              {locationIsLink ? (
                <a
                  href={location}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-w-0 max-w-full items-center gap-1 font-mono text-[11px] text-accent no-underline hover:underline break-all"
                >
                  <span className="truncate">{location}</span>
                  <ExternalLink size={11} strokeWidth={1.75} className="shrink-0" />
                </a>
              ) : (
                <span className="min-w-0 font-mono text-[11px] text-text-muted break-words">
                  {location}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {cancelError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[8px] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 font-sans text-xs text-[var(--status-danger-fg)]"
        >
          <AlertCircle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0" />
          <span className="min-w-0 break-words">{cancelError}</span>
        </div>
      )}

      {/* Bottom actions */}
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

        <Button variant="secondary" size="sm" onClick={() => downloadBookingIcs(session, booking)}>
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
    </article>
  );
}
