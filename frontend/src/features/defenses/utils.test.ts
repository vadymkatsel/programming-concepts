import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DefenseSession, DefenseStreamAssignment, StudentBooking } from './types';
import {
  buildGoogleCalendarUrl,
  combineLocalDateAndTime,
  computeAssignmentMetrics,
  downloadBookingIcs,
  formatGrade,
  isHttpUrl,
  toLocalDateInput,
  toLocalTimeInput,
} from './utils';

function makeSession(overrides: Partial<DefenseSession> = {}): DefenseSession {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    stream_id: '00000000-0000-4000-8000-000000000002',
    stream_code: 'BE-26',
    stream_name: 'Бізнес Економіка',
    title: 'Захист Практична 3',
    description: 'Покажіть код, тести;\nвідповідайте на питання.',
    teacher: {
      id: '00000000-0000-4000-8000-000000000003',
      full_name: 'Олексій Коваленко',
    },
    location_or_link: 'https://meet.google.com/abc-defg-hij',
    starts_at: '2026-04-10T09:00:00.000Z',
    ends_at: '2026-04-10T10:20:00.000Z',
    avg_duration_min: 15,
    max_tickets: 10,
    occupied_tickets_count: 3,
    available_tickets_count: 7,
    max_tickets_per_student: 2,
    status: 'open',
    groups: [],
    my_bookings: [],
    ...overrides,
  };
}

function makeBooking(overrides: Partial<StudentBooking> = {}): StudentBooking {
  return {
    id: '00000000-0000-4000-8000-000000000010',
    session_id: '00000000-0000-4000-8000-000000000001',
    queue_position: 4,
    estimated_start_at: '2026-04-10T09:45:00.000Z',
    status: 'active',
    grade: null,
    assignment: {
      id: '00000000-0000-4000-8000-000000000020',
      work_type: 'PS',
      title: 'Цикли while, for; діапазони\\range',
      max_grade: 100,
    },
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('formatGrade', () => {
  it('normalizes -0 and near-zero negative values to "0"', () => {
    expect(formatGrade(-0)).toBe('0');
    expect(formatGrade(-0.004)).toBe('0');
    expect(formatGrade(0)).toBe('0');
  });

  it('strips trailing decimal zeros', () => {
    expect(formatGrade(95.0)).toBe('95');
    expect(formatGrade(100.0)).toBe('100');
    expect(formatGrade(87.5)).toBe('87.5');
    expect(formatGrade(-5.2)).toBe('-5.2');
  });

  it('rounds to at most two decimal places', () => {
    expect(formatGrade(87.555)).toBe('87.56');
    expect(formatGrade(12.344)).toBe('12.34');
    expect(formatGrade(99.999)).toBe('100');
  });
});

describe('isHttpUrl', () => {
  it('accepts http and https URLs regardless of case or surrounding spaces', () => {
    expect(isHttpUrl('https://meet.google.com/abc')).toBe(true);
    expect(isHttpUrl('http://localhost:8000/test')).toBe(true);
    expect(isHttpUrl('  HTTPS://EXAMPLE.COM  ')).toBe(true);
  });

  it('rejects non-HTTP schemes, plain locations, and empty strings', () => {
    expect(isHttpUrl('ftp://files.example.com')).toBe(false);
    expect(isHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isHttpUrl('ауд. 305')).toBe(false);
    expect(isHttpUrl('//example.com')).toBe(false);
    expect(isHttpUrl('')).toBe(false);
  });
});

describe('combineLocalDateAndTime', () => {
  it('returns an ISO-8601 UTC timestamp that round-trips local date and time', () => {
    const iso = combineLocalDateAndTime('2026-05-14', '13:30');
    expect(iso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(toLocalDateInput(iso)).toBe('2026-05-14');
    expect(toLocalTimeInput(iso)).toBe('13:30');
  });
});

describe('buildGoogleCalendarUrl', () => {
  it('builds a Google Calendar TEMPLATE URL with UTC dates and details', () => {
    const session = makeSession();
    const booking = makeBooking();
    const parsed = new URL(buildGoogleCalendarUrl(session, booking));

    expect(parsed.origin + parsed.pathname).toBe('https://calendar.google.com/calendar/render');
    expect(parsed.searchParams.get('action')).toBe('TEMPLATE');
    expect(parsed.searchParams.get('text')).toBe(
      `Захист #${booking.queue_position}: ${booking.assignment.title}`,
    );
    expect(parsed.searchParams.get('dates')).toBe('20260410T094500Z/20260410T100000Z');
    expect(parsed.searchParams.get('location')).toBe(session.location_or_link);

    const details = parsed.searchParams.get('details') ?? '';
    expect(details).toContain('Сесія: Захист Практична 3');
    expect(details).toContain('Позиція в черзі: #4');
    expect(details).toContain('Робота: PS — Цикли while, for; діапазони\\range');
    expect(details).toContain('Викладач: Олексій Коваленко');
    expect(details).toContain('\n\nПокажіть код, тести;\nвідповідайте на питання.');
  });

  it('omits extra blank description section when session description is whitespace', () => {
    const session = makeSession({ description: '   ', location_or_link: '' });
    const booking = makeBooking();
    const parsed = new URL(buildGoogleCalendarUrl(session, booking));

    expect(parsed.searchParams.get('location')).toBe('');
    expect(parsed.searchParams.get('details')).not.toContain('\n\n');
  });
});

describe('downloadBookingIcs', () => {
  it('generates RFC 5545 escaped ICS content and revokes the object URL', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-04-09T12:00:00.000Z'));

    let capturedBlob: Blob | null = null;
    const revokeObjectURL = vi.fn();
    const createObjectURL = vi.fn((blob: Blob) => {
      capturedBlob = blob;
      return 'blob:mock-ics-url';
    });

    const click = vi.fn();
    const mockLink = { href: '', download: '', click };
    const appendChild = vi.fn();
    const removeChild = vi.fn();

    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    vi.stubGlobal('document', {
      createElement: vi.fn(() => mockLink),
      body: { appendChild, removeChild },
    });
    vi.stubGlobal('window', {
      setTimeout: (cb: () => void, ms: number) => globalThis.setTimeout(cb, ms),
    });

    const session = makeSession({
      title: 'Група A; потік B, C\\D',
      location_or_link: 'Корпус 1, ауд. 305; поверх 3',
      description: 'Рядок 1\r\nРядок 2, з комою; та \\ слешем',
    });
    const booking = makeBooking();

    downloadBookingIcs(session, booking);

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(mockLink.download).toBe('defense-ticket-4.ics');
    expect(mockLink.href).toBe('blob:mock-ics-url');
    expect(appendChild).toHaveBeenCalledWith(mockLink);
    expect(click).toHaveBeenCalledTimes(1);
    expect(removeChild).toHaveBeenCalledWith(mockLink);
    expect(capturedBlob).not.toBeNull();

    const ics = await (capturedBlob as unknown as Blob).text();
    expect(ics.endsWith('\r\n')).toBe(true);
    expect(ics).toContain('BEGIN:VCALENDAR\r\n');
    expect(ics).toContain('BEGIN:VEVENT\r\n');
    expect(ics).toContain(`UID:defense-booking-${booking.id}@programming-concepts\r\n`);
    expect(ics).toContain('DTSTAMP:20260409T120000Z\r\n');
    expect(ics).toContain('DTSTART:20260410T094500Z\r\n');
    expect(ics).toContain('DTEND:20260410T100000Z\r\n');
    expect(ics).toContain('SUMMARY:Захист #4: Цикли while\\, for\\; діапазони\\\\range\r\n');
    expect(ics).toContain(
      'DESCRIPTION:Сесія: Група A\\; потік B\\, C\\\\D\\n' +
        'Позиція в черзі: #4\\n' +
        'Робота: PS — Цикли while\\, for\\; діапазони\\\\range\\n' +
        'Викладач: Олексій Коваленко\\n' +
        'Рядок 1\\nРядок 2\\, з комою\\; та \\\\ слешем\r\n',
    );
    expect(ics).toContain('LOCATION:Корпус 1\\, ауд. 305\\; поверх 3\r\n');
    expect(ics).toContain('END:VEVENT\r\nEND:VCALENDAR\r\n');

    vi.advanceTimersByTime(1000);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-ics-url');
  });

  it('omits LOCATION line when location_or_link is empty', async () => {
    let capturedBlob: Blob | null = null;
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn((blob: Blob) => {
        capturedBlob = blob;
        return 'blob:mock-url';
      }),
      revokeObjectURL: vi.fn(),
    });
    vi.stubGlobal('document', {
      createElement: vi.fn(() => ({ href: '', download: '', click: vi.fn() })),
      body: { appendChild: vi.fn(), removeChild: vi.fn() },
    });
    vi.stubGlobal('window', {
      setTimeout: (cb: () => void, ms: number) => globalThis.setTimeout(cb, ms),
    });

    downloadBookingIcs(makeSession({ location_or_link: '' }), makeBooking());
    const ics = await (capturedBlob as unknown as Blob).text();
    expect(ics).not.toContain('LOCATION:');
  });
});

function makeAssignment(
  overrides: Partial<DefenseStreamAssignment> = {},
): DefenseStreamAssignment {
  return {
    id: '00000000-0000-4000-8000-000000000100',
    stream_id: '00000000-0000-4000-8000-000000000002',
    work_type: 'PS',
    title: 'Практична робота',
    moodle_assignment_id: null,
    max_grade: 10,
    sort_order: 0,
    is_active: true,
    created_at: '2026-04-01T00:00:00.000Z',
    my_status: null,
    my_grade: null,
    ...overrides,
  };
}

describe('computeAssignmentMetrics', () => {
  it('returns zeroes for an empty list', () => {
    expect(computeAssignmentMetrics([])).toEqual({
      totalCount: 0,
      completedCount: 0,
      inQueueCount: 0,
      gradedCount: 0,
      earnedSum: 0,
      totalMaxSum: 0,
      progressPercent: 0,
    });
  });

  it('counts mixed statuses and distinguishes graded vs ungraded items', () => {
    const items: DefenseStreamAssignment[] = [
      makeAssignment({ id: '1', my_status: 'completed', my_grade: 8, max_grade: 10 }),
      makeAssignment({ id: '2', my_status: 'completed', my_grade: null, max_grade: 10 }),
      makeAssignment({ id: '3', my_status: 'active', my_grade: null, max_grade: 15 }),
      makeAssignment({ id: '4', my_status: 'failed', my_grade: 0, max_grade: 5 }),
      makeAssignment({ id: '5', my_status: 'none', my_grade: null, max_grade: 10 }),
      makeAssignment({ id: '6', my_status: null, my_grade: null, max_grade: 10 }),
    ];

    expect(computeAssignmentMetrics(items)).toEqual({
      totalCount: 6,
      completedCount: 2,
      inQueueCount: 1,
      gradedCount: 2,
      earnedSum: 8,
      totalMaxSum: 60,
      progressPercent: 33,
    });
  });

  it('rounds floating-point sums to two decimal places', () => {
    const items: DefenseStreamAssignment[] = [
      makeAssignment({ id: '1', my_status: 'completed', my_grade: 0.1, max_grade: 0.1 }),
      makeAssignment({ id: '2', my_status: 'completed', my_grade: 0.2, max_grade: 0.2 }),
    ];

    expect(computeAssignmentMetrics(items)).toEqual({
      totalCount: 2,
      completedCount: 2,
      inQueueCount: 0,
      gradedCount: 2,
      earnedSum: 0.3,
      totalMaxSum: 0.3,
      progressPercent: 100,
    });
  });
});
