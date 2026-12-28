import {
  AlertCircle,
  CalendarClock,
  Clock,
  Compass,
  ExternalLink,
  Loader2,
  MapPin,
  Ticket,
  UserCheck,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useAuth, useOnboarding } from '@/features/auth';
import { Badge, Button, GlassPanel } from '@/shared/ui';
import { formatDefenseError } from '../api';
import { useDefenseSessions } from '../hooks';
import type { DefenseSession, StudentBooking } from '../types';
import { formatDateShort, formatTimeRange, isHttpUrl, isSessionExpired } from '../utils';
import { BookTicketsModal } from './BookTicketsModal';
import { StudentTicketCard } from './StudentTicketCard';

interface FlattenedBooking {
  session: DefenseSession;
  booking: StudentBooking;
}

function pluralizeWorks(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return 'робота';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return 'роботи';
  return 'робіт';
}

export function StudentDefensesWorkspace() {
  const { user } = useAuth();
  const { openOnboarding } = useOnboarding();
  const sessionsQuery = useDefenseSessions();
  const [bookingSessionId, setBookingSessionId] = useState<string | null>(null);

  const isArchived = Boolean(user?.group?.is_archived);
  const groupName = user?.group?.name ?? null;
  const teacherNames = user?.group?.teachers.map((t) => t.full_name).join(', ') ?? '';

  const sessions = sessionsQuery.data ?? [];

  const myBookings = useMemo<FlattenedBooking[]>(() => {
    const items: FlattenedBooking[] = [];
    for (const session of sessions) {
      for (const booking of session.my_bookings) {
        items.push({ session, booking });
      }
    }

    return items.sort((a, b) => {
      const aActive = a.booking.status === 'active';
      const bActive = b.booking.status === 'active';
      if (aActive !== bActive) return aActive ? -1 : 1;

      if (aActive) {
        const startDiff =
          new Date(a.booking.estimated_start_at).getTime() -
          new Date(b.booking.estimated_start_at).getTime();
        if (startDiff !== 0) return startDiff;
        return a.booking.queue_position - b.booking.queue_position;
      }

      const sessionDiff =
        new Date(b.session.starts_at).getTime() - new Date(a.session.starts_at).getTime();
      if (sessionDiff !== 0) return sessionDiff;
      return a.booking.queue_position - b.booking.queue_position;
    });
  }, [sessions]);

  const openSessions = useMemo<DefenseSession[]>(() => {
    return sessions
      .filter((s) => s.status === 'open')
      .sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime());
  }, [sessions]);

  const activeBookingSession = useMemo(() => {
    if (!bookingSessionId) return null;
    return sessions.find((s) => s.id === bookingSessionId) ?? null;
  }, [bookingSessionId, sessions]);

  return (
    <GlassPanel
      padding="none"
      radius="lg"
      className="flex min-h-[calc(100vh-116px)] w-full flex-col gap-6 rounded-[12px] p-4 sm:p-5 md:p-6"
    >
      {/* Header */}
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border-glass pb-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            {groupName && (
              <Badge
                variant={isArchived ? 'default' : 'success'}
                className="max-w-full whitespace-normal"
              >
                ГРУПА: {groupName}
              </Badge>
            )}
            {isArchived && <Badge variant="warn">КУРС ЗАВЕРШЕНО</Badge>}
          </div>

          <h1 className="m-0 font-sans text-lg font-semibold tracking-[-0.015em] text-text-main sm:text-xl">
            Запис на захисти
          </h1>

          {teacherNames && (
            <p className="m-0 font-sans text-xs text-text-muted sm:text-sm">
              {user?.group?.teachers.length === 1 ? 'Викладач' : 'Викладачі'}:{' '}
              <span className="text-text-main">{teacherNames}</span>
            </p>
          )}
        </div>

        <Button variant="ghost" size="sm" onClick={openOnboarding} className="shrink-0">
          <Compass size={14} strokeWidth={1.75} />
          <span>Гайд по захистах</span>
        </Button>
      </header>

      {/* Archived stream notice */}
      {isArchived && (
        <div className="rounded-[10px] border border-border-glass border-l-[3px] border-l-[var(--status-warn-fg)] bg-bg-panel-solid px-4 py-3.5">
          <div className="font-sans text-xs font-semibold text-text-main">
            Потік групи {groupName} архівовано
          </div>
          <p className="m-0 mt-1 max-w-[74ch] font-sans text-xs leading-relaxed text-text-muted sm:text-sm">
            Запис на нові захисти закрито, проте нижче збережена твоя історія записів і результатів.
            Якщо ти повторно проходиш курс у новому семестрі — звернись до викладача для переведення
            в активну групу.
          </p>
        </div>
      )}

      {/* Loading state */}
      {sessionsQuery.isLoading && (
        <div className="flex flex-1 items-center justify-center py-12">
          <div className="flex items-center gap-2.5 font-sans text-xs text-text-muted">
            <Loader2 size={15} strokeWidth={1.75} className="animate-spin text-accent" />
            <span>Завантаження сесій та записів...</span>
          </div>
        </div>
      )}

      {/* Error state */}
      {sessionsQuery.isError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3.5"
        >
          <div className="flex min-w-0 items-start gap-2.5 font-sans text-sm text-[var(--status-danger-fg)]">
            <AlertCircle size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" />
            <span className="min-w-0 break-words">{formatDefenseError(sessionsQuery.error)}</span>
          </div>
          <Button variant="secondary" size="sm" onClick={() => void sessionsQuery.refetch()}>
            Спробувати ще раз
          </Button>
        </div>
      )}

      {/* Main workspace content */}
      {!sessionsQuery.isLoading && !sessionsQuery.isError && (
        <div className="flex flex-col gap-7">
          {/* Section 1: My bookings */}
          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="m-0 font-sans text-sm font-semibold tracking-[-0.01em] text-text-main sm:text-[15px]">
                Мої записи
              </h2>
              <span className="font-mono text-xs text-text-dim tabular-nums">
                {myBookings.length}
              </span>
            </div>

            {myBookings.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 rounded-[10px] border border-border-subtle bg-bg-surface px-4 py-8 text-center">
                <Ticket size={18} strokeWidth={1.75} className="text-text-dim" />
                <p className="m-0 max-w-[46ch] font-sans text-xs text-text-muted sm:text-sm">
                  {isArchived
                    ? 'В історії цього потоку немає записів на захисти.'
                    : 'Поки немає активних записів — обери відкриту сесію нижче.'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
                {myBookings.map(({ session, booking }) => (
                  <StudentTicketCard key={booking.id} session={session} booking={booking} />
                ))}
              </div>
            )}
          </section>

          {/* Section 2: Open sessions (active non-archived students only) */}
          {!isArchived && (
            <section className="flex flex-col gap-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="m-0 font-sans text-sm font-semibold tracking-[-0.01em] text-text-main sm:text-[15px]">
                  Доступні сесії захисту
                </h2>
                <span className="font-mono text-xs text-text-dim tabular-nums">
                  {openSessions.length}
                </span>
              </div>

              <p className="m-0 font-sans text-xs text-text-dim">
                Позиції в черзі призначаються автоматично — 1 робота = 1 квиток.
              </p>

              {openSessions.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 rounded-[10px] border border-border-subtle bg-bg-surface px-4 py-8 text-center">
                  <CalendarClock size={18} strokeWidth={1.75} className="text-text-dim" />
                  <p className="m-0 max-w-[46ch] font-sans text-xs text-text-muted sm:text-sm">
                    Зараз немає відкритих сесій захисту для твоєї групи. Зазирни пізніше або уточни
                    розклад у викладача.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
                  {openSessions.map((session) => {
                    const ownNonCancelledCount = session.my_bookings.filter(
                      (b) => b.status !== 'cancelled',
                    ).length;
                    const expired = isSessionExpired(session);
                    const noSeats = session.available_tickets_count <= 0;
                    const limitUsed = ownNonCancelledCount >= session.max_tickets_per_student;

                    let disabledReason: string | null = null;
                    if (expired) {
                      disabledReason = 'Час запису на цю сесію вже минув';
                    } else if (noSeats) {
                      disabledReason = 'У сесії не залишилося вільних місць';
                    } else if (limitUsed) {
                      disabledReason = 'Використано ліміт робіт на цю сесію';
                    }

                    const location = session.location_or_link.trim();
                    const locationIsLink = isHttpUrl(location);

                    return (
                      <article
                        key={session.id}
                        className="flex min-w-0 flex-col gap-3 rounded-[10px] border border-border-glass bg-bg-panel-solid p-4"
                      >
                        {/* Title + status chips (strictly aggregate lottery metrics) */}
                        <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                          <div className="min-w-[160px] flex-1">
                            <h3 className="m-0 font-sans text-sm font-semibold leading-snug text-text-main break-words">
                              {session.title}
                            </h3>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[11px] text-text-muted tabular-nums">
                              <span>{formatDateShort(session.starts_at)}</span>
                              <span>{formatTimeRange(session.starts_at, session.ends_at)}</span>
                              <span className="inline-flex items-center gap-1 text-text-dim">
                                <Clock size={11} strokeWidth={1.75} className="shrink-0" />
                                <span>~{session.avg_duration_min} хв / робота</span>
                              </span>
                            </div>
                          </div>

                          <Badge variant={noSeats ? 'danger' : expired ? 'default' : 'success'}>
                            Вільних місць: {session.available_tickets_count} з {session.max_tickets}
                          </Badge>
                        </div>

                        {session.description.trim() && (
                          <p className="m-0 font-sans text-xs leading-relaxed text-text-muted break-words">
                            {session.description.trim()}
                          </p>
                        )}

                        <div className="flex min-w-0 flex-col gap-1 font-sans text-xs text-text-muted">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            <span className="inline-flex min-w-0 items-center gap-1.5">
                              <UserCheck
                                size={12}
                                strokeWidth={1.75}
                                className="shrink-0 text-text-dim"
                              />
                              <span className="truncate">{session.teacher.full_name}</span>
                            </span>
                            <span className="font-mono text-[11px] text-text-dim tabular-nums">
                              Ліміт: до {session.max_tickets_per_student}{' '}
                              {pluralizeWorks(session.max_tickets_per_student)}
                            </span>
                          </div>

                          {location && (
                            <div className="flex min-w-0 items-start gap-1.5 pt-0.5">
                              <MapPin
                                size={12}
                                strokeWidth={1.75}
                                className="mt-0.5 shrink-0 text-text-dim"
                              />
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

                        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-3">
                          <span className="font-mono text-[11px] text-text-dim tabular-nums">
                            {ownNonCancelledCount > 0
                              ? `Твоїх записів: ${ownNonCancelledCount} / ${session.max_tickets_per_student}`
                              : `Можна обрати до ${session.max_tickets_per_student}`}
                          </span>

                          <span className="inline-flex" title={disabledReason ?? undefined}>
                            <Button
                              variant="primary"
                              size="sm"
                              disabled={disabledReason !== null}
                              onClick={() => setBookingSessionId(session.id)}
                            >
                              <Ticket size={13} strokeWidth={1.75} />
                              <span>Записатися</span>
                            </Button>
                          </span>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      <BookTicketsModal
        session={activeBookingSession}
        open={Boolean(activeBookingSession)}
        onOpenChange={(next) => {
          if (!next) {
            setBookingSessionId(null);
          }
        }}
      />
    </GlassPanel>
  );
}
