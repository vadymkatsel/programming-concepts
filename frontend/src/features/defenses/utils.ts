import type { BadgeProps } from '@/shared/ui';
import type {
  DefenseBookingStatus,
  DefenseSession,
  DefenseSessionStatus,
  DefenseStreamAssignment,
  StudentBooking,
} from './types';

export interface AssignmentMetrics {
  totalCount: number;
  completedCount: number;
  inQueueCount: number;
  gradedCount: number;
  earnedSum: number;
  totalMaxSum: number;
  progressPercent: number;
}

export function computeAssignmentMetrics(
  assignments: readonly DefenseStreamAssignment[],
): AssignmentMetrics {
  const totalCount = assignments.length;
  const completedCount = assignments.filter((a) => a.my_status === 'completed').length;
  const inQueueCount = assignments.filter((a) => a.my_status === 'active').length;
  const gradedItems = assignments.filter((a) => a.my_grade !== null);
  const earnedSum =
    Math.round(gradedItems.reduce((sum, a) => sum + (a.my_grade ?? 0), 0) * 100) / 100;
  const totalMaxSum = Math.round(assignments.reduce((sum, a) => sum + a.max_grade, 0) * 100) / 100;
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
}

type BadgeVariant = NonNullable<BadgeProps['variant']>;

export const SESSION_STATUS_META: Record<
  DefenseSessionStatus,
  { label: string; variant: BadgeVariant }
> = {
  draft: { label: 'Чернетка', variant: 'default' },
  open: { label: 'Відкрита', variant: 'success' },
  closed: { label: 'Закрита', variant: 'warn' },
};

export const BOOKING_STATUS_META: Record<
  DefenseBookingStatus,
  { label: string; variant: BadgeVariant }
> = {
  active: { label: 'Активний', variant: 'accent' },
  completed: { label: 'Захищено', variant: 'success' },
  failed: { label: 'Не здано', variant: 'danger' },
  cancelled: { label: 'Скасовано', variant: 'default' },
};

const DATE_SHORT_FMT = new Intl.DateTimeFormat('uk-UA', {
  day: 'numeric',
  month: 'short',
  weekday: 'short',
});

const TIME_FMT = new Intl.DateTimeFormat('uk-UA', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const DATE_TIME_FMT = new Intl.DateTimeFormat('uk-UA', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const TITLE_DATE_FMT = new Intl.DateTimeFormat('uk-UA', {
  day: 'numeric',
  month: 'short',
});

export const KSE_PAIR_PRESETS = [
  { pair: 1, start: '08:30', end: '09:50' },
  { pair: 2, start: '10:00', end: '11:20' },
  { pair: 3, start: '11:30', end: '12:50' },
  { pair: 4, start: '13:30', end: '14:50' },
  { pair: 5, start: '15:00', end: '16:20' },
  { pair: 6, start: '16:30', end: '17:50' },
  { pair: 7, start: '18:00', end: '19:20' },
  { pair: 8, start: '19:30', end: '20:50' },
] as const;

export function formatGrade(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  const normalized = Object.is(rounded, -0) ? 0 : rounded;
  return normalized
    .toFixed(2)
    .replace(/\.00$/, '')
    .replace(/(\.\d)0$/, '$1');
}

export function formatDateShort(iso: string): string {
  return DATE_SHORT_FMT.format(new Date(iso));
}

export function formatTime(iso: string): string {
  return TIME_FMT.format(new Date(iso));
}

export function formatTimeRange(startsAt: string, endsAt: string): string {
  return `${formatTime(startsAt)}–${formatTime(endsAt)}`;
}

export function formatDateTime(iso: string): string {
  return DATE_TIME_FMT.format(new Date(iso));
}

const pad2 = (n: number) => String(n).padStart(2, '0');

export function toLocalDateInput(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function toLocalTimeInput(iso: string): string {
  const d = new Date(iso);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function combineLocalDateAndTime(dateStr: string, timeStr: string): string {
  return new Date(`${dateStr}T${timeStr}`).toISOString();
}

export function buildDefaultSessionTitle(startsAtIso: string): string {
  return `Захист · ${TITLE_DATE_FMT.format(new Date(startsAtIso))}`;
}

export function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value.trim());
}

export function isSessionExpired(session: { ends_at: string }): boolean {
  return Date.now() >= new Date(session.ends_at).getTime();
}

export function hasSessionStarted(session: { starts_at: string }): boolean {
  return Date.now() >= new Date(session.starts_at).getTime();
}

function toUtcCompactStamp(date: Date): string {
  return date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function getBookingInterval(session: DefenseSession, booking: StudentBooking): [Date, Date] {
  const start = new Date(booking.estimated_start_at);
  const end = new Date(start.getTime() + session.avg_duration_min * 60_000);
  return [start, end];
}

export function buildGoogleCalendarUrl(session: DefenseSession, booking: StudentBooking): string {
  const [start, end] = getBookingInterval(session, booking);
  const title = `Захист #${booking.queue_position}: ${booking.assignment.title}`;
  const detailsLines = [
    `Сесія: ${session.title}`,
    `Позиція в черзі: #${booking.queue_position}`,
    `Робота: ${booking.assignment.work_type} — ${booking.assignment.title}`,
    `Викладач: ${session.teacher.full_name}`,
  ];
  if (session.description.trim()) {
    detailsLines.push('', session.description.trim());
  }

  const sp = new URLSearchParams({
    action: 'TEMPLATE',
    text: title,
    dates: `${toUtcCompactStamp(start)}/${toUtcCompactStamp(end)}`,
    details: detailsLines.join('\n'),
    location: session.location_or_link || '',
  });
  return `https://calendar.google.com/calendar/render?${sp.toString()}`;
}

export function downloadBookingIcs(session: DefenseSession, booking: StudentBooking): void {
  const [start, end] = getBookingInterval(session, booking);
  const summary = `Захист #${booking.queue_position}: ${booking.assignment.title}`;
  const description = [
    `Сесія: ${session.title}`,
    `Позиція в черзі: #${booking.queue_position}`,
    `Робота: ${booking.assignment.work_type} — ${booking.assignment.title}`,
    `Викладач: ${session.teacher.full_name}`,
    session.description.trim(),
  ]
    .filter(Boolean)
    .join('\n');

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Programming Concepts Platform//Defense Queue//UK',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:defense-booking-${booking.id}@programming-concepts`,
    `DTSTAMP:${toUtcCompactStamp(new Date())}`,
    `DTSTART:${toUtcCompactStamp(start)}`,
    `DTEND:${toUtcCompactStamp(end)}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `DESCRIPTION:${escapeIcsText(description)}`,
    session.location_or_link ? `LOCATION:${escapeIcsText(session.location_or_link)}` : '',
    'END:VEVENT',
    'END:VCALENDAR',
  ].filter(Boolean);

  const blob = new Blob([`${lines.join('\r\n')}\r\n`], {
    type: 'text/calendar;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `defense-ticket-${booking.queue_position}.ics`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
