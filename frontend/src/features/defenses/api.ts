import { API_BASE_URL, ApiError, apiFetch } from '@/shared/lib/api';
import { supabase } from '@/shared/lib/supabase';
import type {
  BookingReorderInput,
  BookingTransferInput,
  BookingUpdateInput,
  DefenseGroupListResponse,
  DefenseGroupOption,
  DefenseSession,
  DefenseSessionCreateInput,
  DefenseSessionListResponse,
  DefenseSessionStatus,
  DefenseSessionUpdateInput,
  DefenseStream,
  DefenseStreamAssignment,
  DefenseStreamAssignmentListResponse,
  DefenseStreamListResponse,
  DefenseStudentListResponse,
  DefenseStudentOption,
  ManualBookingCreateInput,
  MoodlePullRequest,
  MoodlePullResponse,
  MoodlePushRequest,
  MoodlePushResponse,
  StudentBooking,
  StudentBookingCreateInput,
  StudentBookingCreateResponse,
  TeacherSessionTable,
  TeacherTableRow,
} from './types';

function buildQuery(params: Record<string, string | boolean | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    sp.set(key, String(value));
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

const BACKEND_MESSAGE_UK: Record<string, string> = {
  'Cannot create an open or draft defense session in the past.':
    'Не можна створити відкриту або чернеткову сесію в минулому. Для минулої дати обери статус «Закрита».',
  'Cannot open a defense session that has already ended.':
    'Не можна відкрити сесію, час якої вже минув — перенеси дату в майбутнє або закрий сесію.',
  'Cannot schedule a draft defense session in the past.':
    'Не можна перенести чернетку в минуле — обери майбутню дату або закрий сесію.',
};

export function formatDefenseError(err: unknown): string {
  if (err instanceof ApiError) {
    const mappedMessage = err.message ? BACKEND_MESSAGE_UK[err.message] : undefined;
    if (mappedMessage) {
      return mappedMessage;
    }

    switch (err.code) {
      case 'SESSION_NOT_OPEN':
        return 'Сесія зараз недоступна для цієї дії (закрита, чернетка або час вікна минув).';
      case 'NOT_ENOUGH_TICKETS':
        return 'У сесії недостатньо вільних місць. Обери менше робіт або збільш місткість сесії.';
      case 'STUDENT_SESSION_LIMIT_EXCEEDED':
        return 'Перевищено ліміт робіт на одну сесію для студента.';
      case 'ASSIGNMENT_ALREADY_BOOKED':
        return 'Для цієї роботи вже є активний запис у черзі.';
      case 'ASSIGNMENT_ALREADY_COMPLETED':
        return 'Цю роботу вже успішно захищено раніше.';
      case 'GROUP_NOT_ALLOWED':
        return 'Твоя група не має доступу до цієї сесії захисту.';
      case 'FORBIDDEN_ROLE':
        return 'Недостатньо прав для цієї дії.';
      case 'MOODLE_TOKEN_REQUIRED':
        return 'Потрібен токен Moodle. Підключи його на сесію або збережи у профілі.';
      case 'MOODLE_UPSTREAM_ERROR':
        return err.message || 'Не вдалося звʼязатися з Moodle API.';
      case 'NOT_FOUND':
        return 'Сесію або запис не знайдено — можливо, їх уже видалили або перенесли.';
      case 'CONFLICT':
        return err.message || 'Дія конфліктує з поточним станом черги.';
      case 'VALIDATION_ERROR':
        return err.message || 'Перевір коректність заповнених полів.';
      default:
        break;
    }

    if (err.status === 403) {
      return 'Недостатньо прав для цієї дії.';
    }
    if (err.status === 404) {
      return 'Сесію або запис не знайдено.';
    }
    if (err.status === 409) {
      return err.message || 'Дія конфліктує з поточним станом черги.';
    }
    if (err.status === 422 || err.status === 400) {
      return err.message || 'Перевір коректність введених даних.';
    }
    return err.message || `Помилка запиту (${err.status}).`;
  }
  return 'Не вдалося виконати запит. Спробуй ще раз.';
}

export interface FetchDefenseSessionsParams {
  mine?: boolean;
  teacherId?: string;
  streamId?: string;
  status?: DefenseSessionStatus;
}

export async function fetchDefenseSessions(
  params: FetchDefenseSessionsParams = {},
): Promise<DefenseSession[]> {
  const qs = buildQuery({
    mine: params.mine,
    teacher_id: params.teacherId,
    stream_id: params.streamId,
    status: params.status,
  });
  const data = await apiFetch<DefenseSessionListResponse>(`/api/v1/defenses/sessions${qs}`);
  return data.sessions;
}

export function createDefenseSession(body: DefenseSessionCreateInput): Promise<DefenseSession> {
  return apiFetch<DefenseSession>('/api/v1/defenses/sessions', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateDefenseSession(
  sessionId: string,
  body: DefenseSessionUpdateInput,
): Promise<DefenseSession> {
  return apiFetch<DefenseSession>(`/api/v1/defenses/sessions/${sessionId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function deleteDefenseSession(sessionId: string): Promise<void> {
  return apiFetch<void>(`/api/v1/defenses/sessions/${sessionId}`, {
    method: 'DELETE',
  });
}

export function fetchDefenseSessionTable(
  sessionId: string,
  moodleToken?: string | null,
): Promise<TeacherSessionTable> {
  return apiFetch<TeacherSessionTable>(`/api/v1/defenses/sessions/${sessionId}/table`, {
    moodleToken,
  });
}

export function pushSessionGradesToMoodle(
  sessionId: string,
  body: MoodlePushRequest,
  moodleToken?: string | null,
): Promise<MoodlePushResponse> {
  return apiFetch<MoodlePushResponse>(`/api/v1/defenses/sessions/${sessionId}/moodle-push`, {
    method: 'POST',
    body: JSON.stringify(body),
    moodleToken,
  });
}

export function pullSessionGradesFromMoodle(
  sessionId: string,
  body: MoodlePullRequest,
  moodleToken?: string | null,
): Promise<MoodlePullResponse> {
  return apiFetch<MoodlePullResponse>(`/api/v1/defenses/sessions/${sessionId}/moodle-pull`, {
    method: 'POST',
    body: JSON.stringify(body),
    moodleToken,
  });
}

export async function downloadMoodleSubmissionFile(
  fileUrl: string,
  filename: string,
  moodleToken?: string | null,
): Promise<void> {
  const headers = new Headers();
  if (supabase) {
    const { data } = await supabase.auth.getSession();
    const accessToken = data.session?.access_token;
    if (accessToken) {
      headers.set('Authorization', `Bearer ${accessToken}`);
    }
  }
  if (moodleToken?.trim()) {
    headers.set('X-Moodle-Token', moodleToken.trim());
  }

  const sp = new URLSearchParams({ url: fileUrl });
  const response = await fetch(`${API_BASE_URL}/api/v1/defenses/moodle-file?${sp.toString()}`, {
    headers,
  });
  if (!response.ok) {
    let code = response.status === 424 ? 'MOODLE_TOKEN_REQUIRED' : 'MOODLE_UPSTREAM_ERROR';
    let message = 'Не вдалося завантажити файл сабміту з Moodle.';
    try {
      const payload = (await response.json()) as { error?: { code?: string; message?: string } };
      if (payload?.error?.code) code = payload.error.code;
      if (payload?.error?.message) message = payload.error.message;
    } catch {
      // Keep fallback message for non-JSON error responses
    }
    throw new ApiError(response.status, code, message);
  }

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename || 'submission';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

export async function bookDefenseTickets(
  sessionId: string,
  body: StudentBookingCreateInput,
): Promise<StudentBooking[]> {
  const data = await apiFetch<StudentBookingCreateResponse>(
    `/api/v1/defenses/sessions/${sessionId}/bookings`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
  );
  return data.tickets;
}

export function cancelDefenseBooking(bookingId: string): Promise<void> {
  return apiFetch<void>(`/api/v1/defenses/bookings/${bookingId}`, {
    method: 'DELETE',
  });
}

export function updateDefenseBooking(
  bookingId: string,
  body: BookingUpdateInput,
): Promise<TeacherTableRow> {
  return apiFetch<TeacherTableRow>(`/api/v1/defenses/bookings/${bookingId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function createManualDefenseBooking(
  sessionId: string,
  body: ManualBookingCreateInput,
): Promise<TeacherTableRow> {
  return apiFetch<TeacherTableRow>(`/api/v1/defenses/sessions/${sessionId}/bookings/manual`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function transferDefenseBooking(
  bookingId: string,
  body: BookingTransferInput,
): Promise<TeacherTableRow> {
  return apiFetch<TeacherTableRow>(`/api/v1/defenses/bookings/${bookingId}/transfer`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function reorderDefenseBooking(
  sessionId: string,
  body: BookingReorderInput,
): Promise<TeacherSessionTable> {
  return apiFetch<TeacherSessionTable>(`/api/v1/defenses/sessions/${sessionId}/bookings/reorder`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/* Read-only reference helpers (streams, groups, assignments, stream students) */
export async function fetchDefenseStreams(): Promise<DefenseStream[]> {
  const data = await apiFetch<DefenseStreamListResponse>('/api/v1/streams?include_archived=false');
  return data.streams;
}

export async function fetchDefenseGroups(streamId: string): Promise<DefenseGroupOption[]> {
  const qs = buildQuery({ stream_id: streamId, include_inactive: false });
  const data = await apiFetch<DefenseGroupListResponse>(`/api/v1/groups${qs}`);
  return data.groups;
}

export async function fetchDefenseStreamAssignments(
  streamId: string,
): Promise<DefenseStreamAssignment[]> {
  const data = await apiFetch<DefenseStreamAssignmentListResponse>(
    `/api/v1/streams/${streamId}/assignments?include_inactive=false`,
  );
  return data.assignments;
}

export async function fetchDefenseStreamStudents(
  streamId: string,
  q?: string,
): Promise<DefenseStudentOption[]> {
  const qs = buildQuery({
    role: 'student',
    stream_id: streamId,
    q: q?.trim() || undefined,
  });
  const data = await apiFetch<DefenseStudentListResponse>(`/api/v1/users${qs}`);
  return data.users;
}
