import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type CourseModuleReorderRequest,
  courseModuleOverridesQueryKey,
} from '@/shared/courses/overrides';
import {
  bulkDetachGroupStudents,
  createAllowedEmail,
  createGroup,
  createStream,
  createStreamAssignment,
  deleteAllowedEmail,
  deleteGroup,
  deleteStream,
  deleteStreamAssignment,
  detachGroupStudent,
  type FetchGroupsParams,
  type FetchUsersParams,
  fetchAdminCourseModuleOverrides,
  fetchAllowedEmails,
  fetchGroupStudents,
  fetchGroups,
  fetchStreamAssignments,
  fetchStreams,
  fetchUsers,
  importGroupCsv,
  importStreamCsv,
  importStreamMoodle,
  resetCourseModuleOverrides,
  saveCourseModuleOverrides,
  syncStreamAssignmentsFromMoodle,
  updateGroup,
  updateStream,
  updateStreamAssignment,
  updateUser,
  upsertGroupStudent,
} from './api';
import type {
  AllowedEmailCreateInput,
  BulkDetachRequest,
  GroupCreateInput,
  GroupStudentUpsertInput,
  GroupUpdateInput,
  MoodleAssignmentSyncRequest,
  MoodleRosterImportRequest,
  StreamAssignmentCreateInput,
  StreamAssignmentUpdateInput,
  StreamCreateInput,
  StreamUpdateInput,
  UserUpdateInput,
} from './types';

export const adminKeys = {
  all: ['admin'] as const,
  streams: (includeArchived: boolean) => ['admin', 'streams', { includeArchived }] as const,
  assignments: (streamId: string, includeInactive: boolean) =>
    ['admin', 'assignments', streamId, { includeInactive }] as const,
  groups: (params: FetchGroupsParams) => ['admin', 'groups', params] as const,
  groupStudents: (groupId: string) => ['admin', 'groupStudents', groupId] as const,
  users: (params: FetchUsersParams) => ['admin', 'users', params] as const,
  allowedEmails: () => ['admin', 'allowedEmails'] as const,
};

/* Streams */
export function useStreams(includeArchived: boolean) {
  return useQuery({
    queryKey: adminKeys.streams(includeArchived),
    queryFn: () => fetchStreams(includeArchived),
  });
}

export function useCreateStream() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: StreamCreateInput) => createStream(body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'streams'] });
    },
  });
}

export function useUpdateStream() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: StreamUpdateInput }) => updateStream(id, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'streams'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'groups'] });
      void qc.invalidateQueries({ queryKey: ['defenses'] });
    },
  });
}

export function useDeleteStream() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteStream(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'streams'] });
    },
  });
}

/* Stream Assignments */
export function useStreamAssignments(streamId: string | null, includeInactive: boolean) {
  return useQuery({
    queryKey: adminKeys.assignments(streamId ?? '', includeInactive),
    queryFn: () => fetchStreamAssignments(streamId as string, includeInactive),
    enabled: Boolean(streamId),
  });
}

export function useCreateStreamAssignment(streamId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: StreamAssignmentCreateInput) => createStreamAssignment(streamId, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'assignments', streamId] });
    },
  });
}

export function useUpdateStreamAssignment(streamId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: StreamAssignmentUpdateInput }) =>
      updateStreamAssignment(id, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'assignments', streamId] });
      void qc.invalidateQueries({ queryKey: ['defenses'] });
    },
  });
}

export function useDeleteStreamAssignment(streamId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteStreamAssignment(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'assignments', streamId] });
    },
  });
}

export function useSyncStreamAssignmentsFromMoodle(streamId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: MoodleAssignmentSyncRequest) =>
      syncStreamAssignmentsFromMoodle(streamId, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'assignments', streamId] });
      void qc.invalidateQueries({ queryKey: ['defenses'] });
    },
  });
}

/* Groups & Roster */
export function useGroups(params: FetchGroupsParams = {}, enabled = true) {
  return useQuery({
    queryKey: adminKeys.groups(params),
    queryFn: () => fetchGroups(params),
    enabled,
  });
}

export function useCreateGroup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: GroupCreateInput) => createGroup(body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'groups'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'streams'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
  });
}

export function useUpdateGroup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: GroupUpdateInput }) => updateGroup(id, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'groups'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
  });
}

export function useDeleteGroup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteGroup(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'groups'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'streams'] });
    },
  });
}

export function useGroupStudents(groupId: string | null) {
  return useQuery({
    queryKey: adminKeys.groupStudents(groupId ?? ''),
    queryFn: () => fetchGroupStudents(groupId as string),
    enabled: Boolean(groupId),
  });
}

export function useUpsertGroupStudent(groupId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: GroupStudentUpsertInput) => upsertGroupStudent(groupId, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: adminKeys.groupStudents(groupId) });
      void qc.invalidateQueries({ queryKey: ['admin', 'groups'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'streams'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
  });
}

export function useDetachGroupStudent(groupId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (email: string) => detachGroupStudent(groupId, email),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: adminKeys.groupStudents(groupId) });
      void qc.invalidateQueries({ queryKey: ['admin', 'groups'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'streams'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
  });
}

export function useBulkDetachGroupStudents(groupId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: BulkDetachRequest) => bulkDetachGroupStudents(groupId, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: adminKeys.groupStudents(groupId) });
      void qc.invalidateQueries({ queryKey: ['admin', 'groups'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'streams'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
  });
}

export function useImportGroupCsv(groupId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ file, dryRun }: { file: File; dryRun: boolean }) =>
      importGroupCsv(groupId, file, dryRun),
    onSuccess: (_data, variables) => {
      if (!variables.dryRun) {
        void qc.invalidateQueries({ queryKey: adminKeys.groupStudents(groupId) });
        void qc.invalidateQueries({ queryKey: ['admin', 'groups'] });
        void qc.invalidateQueries({ queryKey: ['admin', 'streams'] });
        void qc.invalidateQueries({ queryKey: ['admin', 'users'] });
      }
    },
  });
}

export function useImportStreamCsv(streamId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      file,
      dryRun,
      groupMapping,
    }: {
      file: File;
      dryRun: boolean;
      groupMapping?: Record<string, string>;
    }) => importStreamCsv(streamId, file, dryRun, groupMapping),
    onSuccess: (_data, variables) => {
      if (!variables.dryRun) {
        void qc.invalidateQueries({ queryKey: ['admin', 'groups'] });
        void qc.invalidateQueries({ queryKey: ['admin', 'groupStudents'] });
        void qc.invalidateQueries({ queryKey: ['admin', 'streams'] });
        void qc.invalidateQueries({ queryKey: ['admin', 'users'] });
      }
    },
  });
}

export function useImportStreamMoodle(streamId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      body,
      moodleToken,
    }: {
      body: MoodleRosterImportRequest;
      moodleToken?: string | null;
    }) => importStreamMoodle(streamId, body, moodleToken),
    onSuccess: (_data, variables) => {
      if (!variables.body.dry_run) {
        void qc.invalidateQueries({ queryKey: ['admin', 'groups'] });
        void qc.invalidateQueries({ queryKey: ['admin', 'groupStudents'] });
        void qc.invalidateQueries({ queryKey: ['admin', 'streams'] });
        void qc.invalidateQueries({ queryKey: ['admin', 'users'] });
      }
    },
  });
}

/* Users */
export function useUsers(params: FetchUsersParams = {}, enabled = true) {
  return useQuery({
    queryKey: adminKeys.users(params),
    queryFn: () => fetchUsers(params),
    enabled,
  });
}

export function useUpdateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UserUpdateInput }) => updateUser(id, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'groups'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'groupStudents'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'streams'] });
    },
  });
}

/* Allowed Emails */
export function useAllowedEmails(enabled = true) {
  return useQuery({
    queryKey: adminKeys.allowedEmails(),
    queryFn: fetchAllowedEmails,
    enabled,
  });
}

export function useCreateAllowedEmail() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AllowedEmailCreateInput) => createAllowedEmail(body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: adminKeys.allowedEmails() });
    },
  });
}

export function useDeleteAllowedEmail() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (email: string) => deleteAllowedEmail(email),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: adminKeys.allowedEmails() });
    },
  });
}

/* Course Module Overrides */
export const adminCourseModulesQueryKey = (slug: string) =>
  ['admin', 'course-modules', slug] as const;

export function useAdminCourseModuleOverrides(slug: string | undefined) {
  return useQuery({
    queryKey: adminCourseModulesQueryKey(slug ?? ''),
    queryFn: () => fetchAdminCourseModuleOverrides(slug as string),
    enabled: Boolean(slug),
    staleTime: 0,
    refetchOnWindowFocus: false,
  });
}

export function useSaveCourseModuleOverrides(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CourseModuleReorderRequest) => saveCourseModuleOverrides(slug, body),
    onSuccess: (data) => {
      qc.setQueryData(adminCourseModulesQueryKey(slug), data.overrides);
      qc.setQueryData(courseModuleOverridesQueryKey(slug), data.overrides);
      void qc.invalidateQueries({ queryKey: adminCourseModulesQueryKey(slug) });
    },
  });
}

export function useResetCourseModuleOverrides(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => resetCourseModuleOverrides(slug),
    onSuccess: () => {
      qc.setQueryData(adminCourseModulesQueryKey(slug), []);
      qc.setQueryData(courseModuleOverridesQueryKey(slug), []);
      void qc.invalidateQueries({ queryKey: adminCourseModulesQueryKey(slug) });
    },
  });
}
