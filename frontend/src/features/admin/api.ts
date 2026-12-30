import {
  type CourseModuleListResponse,
  type CourseModuleOverride,
  type CourseModuleReorderRequest,
  fetchCourseModuleOverrides,
} from '@/shared/courses/overrides';
import { ApiError, apiFetch } from '@/shared/lib/api';
import type {
  AdminRole,
  AllowedEmail,
  AllowedEmailCreateInput,
  AllowedEmailListResponse,
  BulkDetachRequest,
  BulkDetachResponse,
  CsvImportResponse,
  GroupCreateInput,
  GroupDetail,
  GroupListResponse,
  GroupStudent,
  GroupStudentListResponse,
  GroupStudentUpsertInput,
  GroupUpdateInput,
  MoodleAssignmentSyncRequest,
  MoodleAssignmentSyncResponse,
  MoodleRosterImportRequest,
  Stream,
  StreamAssignment,
  StreamAssignmentCreateInput,
  StreamAssignmentListResponse,
  StreamAssignmentUpdateInput,
  StreamCreateInput,
  StreamListResponse,
  StreamUpdateInput,
  UserAdmin,
  UserListResponse,
  UserUpdateInput,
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

export function formatAdminError(err: unknown): string {
  if (err instanceof ApiError) {
    const msg = err.message.toLowerCase();
    if (msg.includes('only student accounts')) {
      return 'До групи можна додавати лише акаунти з роллю «Студент» (викладачів закріплюють у налаштуваннях групи).';
    }
    if (msg.includes('cannot delete stream with existing')) {
      return 'Не можна видалити потік, у якому є групи або сесії захисту — краще архівуй його.';
    }
    if (msg.includes('cannot delete group with assigned')) {
      return 'Не можна видалити групу, у якій є студенти або сесії захисту — спершу відкріпи студентів або вимкни групу.';
    }
    if (msg.includes('cannot delete assignment with existing')) {
      return 'Не можна видалити роботу, на яку вже є захисти — краще приховай її.';
    }
    if (msg.includes('stream with code') && msg.includes('already exists')) {
      return 'Потік із таким кодом уже існує.';
    }
    if (msg.includes('group') && msg.includes('already exists in')) {
      return 'Група з такою назвою вже існує в цьому потоці.';
    }
    if (msg.includes('assignment') && msg.includes('already exists in')) {
      return 'Робота з такою назвою вже існує в цьому потоці.';
    }
    if (msg.includes('whitelisted') || msg.includes('must belong to @')) {
      return 'Email має належати до корпоративного домену або бути в Whitelist.';
    }
    if (msg.includes('cannot change your own')) {
      return 'Не можна змінити власну роль суперадміна.';
    }
    if (msg.includes('only manage modules for courses linked to your active groups')) {
      return 'Ви можете керувати модулями лише тих курсів, які привʼязані до ваших активних груп.';
    }
    if (err.status === 403) {
      return 'Недостатньо прав для цієї дії.';
    }
    if (err.status === 404) {
      return 'Запис не знайдено — можливо, його вже видалили.';
    }
    if (err.status === 409) {
      return err.message || 'Дія конфліктує з поточним станом даних (залежності або дубль).';
    }
    if (err.status === 422 || err.status === 400) {
      return err.message || 'Перевірте коректність введених даних.';
    }
    return err.message || `Помилка запиту (${err.status}).`;
  }
  return 'Не вдалося виконати запит. Спробуйте ще раз.';
}

/* Streams */
export async function fetchStreams(includeArchived: boolean): Promise<Stream[]> {
  const qs = buildQuery({ include_archived: includeArchived });
  const data = await apiFetch<StreamListResponse>(`/api/v1/streams${qs}`);
  return data.streams;
}

export function createStream(body: StreamCreateInput): Promise<Stream> {
  return apiFetch<Stream>('/api/v1/streams', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateStream(streamId: string, body: StreamUpdateInput): Promise<Stream> {
  return apiFetch<Stream>(`/api/v1/streams/${streamId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function deleteStream(streamId: string): Promise<void> {
  return apiFetch<void>(`/api/v1/streams/${streamId}`, {
    method: 'DELETE',
  });
}

/* Stream Assignments */
export async function fetchStreamAssignments(
  streamId: string,
  includeInactive: boolean,
): Promise<StreamAssignment[]> {
  const qs = buildQuery({ include_inactive: includeInactive });
  const data = await apiFetch<StreamAssignmentListResponse>(
    `/api/v1/streams/${streamId}/assignments${qs}`,
  );
  return data.assignments;
}

export function createStreamAssignment(
  streamId: string,
  body: StreamAssignmentCreateInput,
): Promise<StreamAssignment> {
  return apiFetch<StreamAssignment>(`/api/v1/streams/${streamId}/assignments`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateStreamAssignment(
  assignmentId: string,
  body: StreamAssignmentUpdateInput,
): Promise<StreamAssignment> {
  return apiFetch<StreamAssignment>(`/api/v1/streams/assignments/${assignmentId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function deleteStreamAssignment(assignmentId: string): Promise<void> {
  return apiFetch<void>(`/api/v1/streams/assignments/${assignmentId}`, {
    method: 'DELETE',
  });
}

export function syncStreamAssignmentsFromMoodle(
  streamId: string,
  body: MoodleAssignmentSyncRequest,
): Promise<MoodleAssignmentSyncResponse> {
  return apiFetch<MoodleAssignmentSyncResponse>(
    `/api/v1/streams/${streamId}/assignments/sync-moodle`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
  );
}

/* Groups & Student Roster */
export interface FetchGroupsParams {
  streamId?: string;
  includeInactive?: boolean;
}

export async function fetchGroups(params: FetchGroupsParams = {}): Promise<GroupDetail[]> {
  const qs = buildQuery({
    stream_id: params.streamId,
    include_inactive: params.includeInactive,
  });
  const data = await apiFetch<GroupListResponse>(`/api/v1/groups${qs}`);
  return data.groups;
}

export function createGroup(body: GroupCreateInput): Promise<GroupDetail> {
  return apiFetch<GroupDetail>('/api/v1/groups', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateGroup(groupId: string, body: GroupUpdateInput): Promise<GroupDetail> {
  return apiFetch<GroupDetail>(`/api/v1/groups/${groupId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function deleteGroup(groupId: string): Promise<void> {
  return apiFetch<void>(`/api/v1/groups/${groupId}`, {
    method: 'DELETE',
  });
}

export async function fetchGroupStudents(groupId: string): Promise<GroupStudent[]> {
  const data = await apiFetch<GroupStudentListResponse>(`/api/v1/groups/${groupId}/students`);
  return data.students;
}

export function upsertGroupStudent(
  groupId: string,
  body: GroupStudentUpsertInput,
): Promise<GroupStudent> {
  return apiFetch<GroupStudent>(`/api/v1/groups/${groupId}/students`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function detachGroupStudent(groupId: string, email: string): Promise<void> {
  const qs = buildQuery({ email });
  return apiFetch<void>(`/api/v1/groups/${groupId}/students${qs}`, {
    method: 'DELETE',
  });
}

export function importGroupCsv(
  groupId: string,
  file: File,
  dryRun: boolean,
): Promise<CsvImportResponse> {
  const form = new FormData();
  form.append('file', file);
  form.append('dry_run', String(dryRun));
  return apiFetch<CsvImportResponse>(`/api/v1/groups/${groupId}/import-csv`, {
    method: 'POST',
    body: form,
  });
}

export function importStreamCsv(
  streamId: string,
  file: File,
  dryRun: boolean,
  groupMapping?: Record<string, string>,
): Promise<CsvImportResponse> {
  const form = new FormData();
  form.append('file', file);
  form.append('dry_run', String(dryRun));
  if (groupMapping && Object.keys(groupMapping).length > 0) {
    form.append('group_mapping', JSON.stringify(groupMapping));
  }
  return apiFetch<CsvImportResponse>(`/api/v1/streams/${streamId}/import-csv`, {
    method: 'POST',
    body: form,
  });
}

export function importStreamMoodle(
  streamId: string,
  body: MoodleRosterImportRequest,
  moodleToken?: string | null,
): Promise<CsvImportResponse> {
  return apiFetch<CsvImportResponse>(`/api/v1/streams/${streamId}/import-moodle`, {
    method: 'POST',
    body: JSON.stringify(body),
    moodleToken,
  });
}

export function bulkDetachGroupStudents(
  groupId: string,
  body: BulkDetachRequest,
): Promise<BulkDetachResponse> {
  return apiFetch<BulkDetachResponse>(`/api/v1/groups/${groupId}/students/bulk-detach`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/* Users */
export interface FetchUsersParams {
  role?: AdminRole;
  groupId?: string;
  streamId?: string;
  q?: string;
  unassignedOnly?: boolean;
}

export async function fetchUsers(params: FetchUsersParams = {}): Promise<UserAdmin[]> {
  const qs = buildQuery({
    role: params.role,
    group_id: params.groupId,
    stream_id: params.streamId,
    q: params.q,
    unassigned_only: params.unassignedOnly ? true : undefined,
  });
  const data = await apiFetch<UserListResponse>(`/api/v1/users${qs}`);
  return data.users;
}

export function updateUser(userId: string, body: UserUpdateInput): Promise<UserAdmin> {
  return apiFetch<UserAdmin>(`/api/v1/users/${userId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

/* Allowed Emails */
export async function fetchAllowedEmails(): Promise<AllowedEmail[]> {
  const data = await apiFetch<AllowedEmailListResponse>('/api/v1/allowed-emails');
  return data.items;
}

export function createAllowedEmail(body: AllowedEmailCreateInput): Promise<AllowedEmail> {
  return apiFetch<AllowedEmail>('/api/v1/allowed-emails', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function deleteAllowedEmail(email: string): Promise<void> {
  const qs = buildQuery({ email });
  return apiFetch<void>(`/api/v1/allowed-emails${qs}`, {
    method: 'DELETE',
  });
}

/* Course Module Overrides */
export function fetchAdminCourseModuleOverrides(slug: string): Promise<CourseModuleOverride[]> {
  return fetchCourseModuleOverrides(slug, { fresh: true });
}

export function saveCourseModuleOverrides(
  slug: string,
  body: CourseModuleReorderRequest,
): Promise<CourseModuleListResponse> {
  return apiFetch<CourseModuleListResponse>(
    `/api/v1/courses/${encodeURIComponent(slug)}/modules/reorder`,
    {
      method: 'PATCH',
      body: JSON.stringify(body),
    },
  );
}

export function resetCourseModuleOverrides(slug: string): Promise<void> {
  return apiFetch<void>(`/api/v1/courses/${encodeURIComponent(slug)}/modules/overrides`, {
    method: 'DELETE',
  });
}
