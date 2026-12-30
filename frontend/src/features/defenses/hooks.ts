import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  bookDefenseTickets,
  cancelDefenseBooking,
  createDefenseSession,
  createManualDefenseBooking,
  deleteDefenseSession,
  type FetchDefenseSessionsParams,
  fetchDefenseGroups,
  fetchDefenseSessions,
  fetchDefenseSessionTable,
  fetchDefenseStreamAssignments,
  fetchDefenseStreamStudents,
  fetchDefenseStreams,
  pullSessionGradesFromMoodle,
  pushSessionGradesToMoodle,
  reorderDefenseBooking,
  transferDefenseBooking,
  updateDefenseBooking,
  updateDefenseSession,
} from './api';
import type {
  BookingReorderInput,
  BookingTransferInput,
  BookingUpdateInput,
  DefenseSessionCreateInput,
  DefenseSessionUpdateInput,
  ManualBookingCreateInput,
  MoodlePullRequest,
  MoodlePushRequest,
  StudentBookingCreateInput,
} from './types';

export const defensesKeys = {
  all: ['defenses'] as const,
  sessions: (params: FetchDefenseSessionsParams = {}) => ['defenses', 'sessions', params] as const,
  sessionsAll: () => ['defenses', 'sessions'] as const,
  table: (sessionId: string, moodleKey = 'none') =>
    ['defenses', 'table', sessionId, moodleKey] as const,
  tableBySession: (sessionId: string) => ['defenses', 'table', sessionId] as const,
  tablesAll: () => ['defenses', 'table'] as const,
  streams: () => ['defenses', 'streams'] as const,
  groups: (streamId: string) => ['defenses', 'groups', streamId] as const,
  streamAssignments: (streamId: string) => ['defenses', 'streamAssignments', streamId] as const,
  streamAssignmentsAll: () => ['defenses', 'streamAssignments'] as const,
  streamStudents: (streamId: string, q: string) =>
    ['defenses', 'streamStudents', streamId, q] as const,
};

export function useDefenseSessions(params: FetchDefenseSessionsParams = {}, enabled = true) {
  return useQuery({
    queryKey: defensesKeys.sessions(params),
    queryFn: () => fetchDefenseSessions(params),
    enabled,
  });
}

export function useDefenseSessionTable(
  sessionId: string | null,
  options: { moodleToken?: string | null; moodleKey?: string } = {},
) {
  const moodleKey = options.moodleKey ?? 'none';
  return useQuery({
    queryKey: defensesKeys.table(sessionId ?? '', moodleKey),
    queryFn: () => fetchDefenseSessionTable(sessionId as string, options.moodleToken),
    enabled: Boolean(sessionId),
    staleTime: 60_000,
  });
}

export function useDefenseStreams(enabled = true) {
  return useQuery({
    queryKey: defensesKeys.streams(),
    queryFn: fetchDefenseStreams,
    enabled,
  });
}

export function useDefenseGroups(streamId: string | null, enabled = true) {
  return useQuery({
    queryKey: defensesKeys.groups(streamId ?? ''),
    queryFn: () => fetchDefenseGroups(streamId as string),
    enabled: enabled && Boolean(streamId),
  });
}

export function useDefenseStreamAssignments(streamId: string | null, enabled = true) {
  return useQuery({
    queryKey: defensesKeys.streamAssignments(streamId ?? ''),
    queryFn: () => fetchDefenseStreamAssignments(streamId as string),
    enabled: enabled && Boolean(streamId),
  });
}

export function useDefenseStreamStudents(streamId: string | null, q = '', enabled = true) {
  return useQuery({
    queryKey: defensesKeys.streamStudents(streamId ?? '', q.trim()),
    queryFn: () => fetchDefenseStreamStudents(streamId as string, q),
    enabled: enabled && Boolean(streamId),
  });
}

export function useCreateDefenseSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: DefenseSessionCreateInput) => createDefenseSession(body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: defensesKeys.sessionsAll() });
    },
  });
}

export function useUpdateDefenseSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ sessionId, body }: { sessionId: string; body: DefenseSessionUpdateInput }) =>
      updateDefenseSession(sessionId, body),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: defensesKeys.sessionsAll() });
      void qc.invalidateQueries({ queryKey: defensesKeys.tableBySession(vars.sessionId) });
    },
  });
}

export function useDeleteDefenseSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (sessionId: string) => deleteDefenseSession(sessionId),
    onSuccess: (_data, sessionId) => {
      void qc.invalidateQueries({ queryKey: defensesKeys.sessionsAll() });
      void qc.removeQueries({ queryKey: defensesKeys.tableBySession(sessionId) });
    },
  });
}

export function useBookDefenseTickets() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ sessionId, body }: { sessionId: string; body: StudentBookingCreateInput }) =>
      bookDefenseTickets(sessionId, body),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: defensesKeys.sessionsAll() });
      void qc.invalidateQueries({ queryKey: defensesKeys.tableBySession(vars.sessionId) });
      void qc.invalidateQueries({ queryKey: defensesKeys.streamAssignmentsAll() });
    },
  });
}

export function useCancelDefenseBooking() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ bookingId }: { bookingId: string; sessionId?: string }) =>
      cancelDefenseBooking(bookingId),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: defensesKeys.sessionsAll() });
      if (vars.sessionId) {
        void qc.invalidateQueries({ queryKey: defensesKeys.tableBySession(vars.sessionId) });
      } else {
        void qc.invalidateQueries({ queryKey: defensesKeys.tablesAll() });
      }
      void qc.invalidateQueries({ queryKey: defensesKeys.streamAssignmentsAll() });
    },
  });
}

export function useUpdateDefenseBooking() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      bookingId,
      body,
    }: {
      bookingId: string;
      sessionId: string;
      body: BookingUpdateInput;
    }) => updateDefenseBooking(bookingId, body),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: defensesKeys.sessionsAll() });
      void qc.invalidateQueries({ queryKey: defensesKeys.tableBySession(vars.sessionId) });
    },
  });
}

export function useCreateManualDefenseBooking() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ sessionId, body }: { sessionId: string; body: ManualBookingCreateInput }) =>
      createManualDefenseBooking(sessionId, body),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: defensesKeys.sessionsAll() });
      void qc.invalidateQueries({ queryKey: defensesKeys.tableBySession(vars.sessionId) });
    },
  });
}

export function useTransferDefenseBooking() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      bookingId,
      body,
    }: {
      bookingId: string;
      sourceSessionId: string;
      body: BookingTransferInput;
    }) => transferDefenseBooking(bookingId, body),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: defensesKeys.sessionsAll() });
      void qc.invalidateQueries({ queryKey: defensesKeys.tableBySession(vars.sourceSessionId) });
      void qc.invalidateQueries({
        queryKey: defensesKeys.tableBySession(vars.body.target_session_id),
      });
    },
  });
}

export function useReorderDefenseBooking() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ sessionId, body }: { sessionId: string; body: BookingReorderInput }) =>
      reorderDefenseBooking(sessionId, body),
    onSuccess: (_table, vars) => {
      void qc.invalidateQueries({ queryKey: defensesKeys.tableBySession(vars.sessionId) });
      void qc.invalidateQueries({ queryKey: defensesKeys.sessionsAll() });
    },
  });
}

export function usePushSessionGradesToMoodle() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      sessionId,
      body,
      moodleToken,
    }: {
      sessionId: string;
      body: MoodlePushRequest;
      moodleToken?: string | null;
    }) => pushSessionGradesToMoodle(sessionId, body, moodleToken),
    onSuccess: (_res, vars) => {
      void qc.invalidateQueries({ queryKey: defensesKeys.tableBySession(vars.sessionId) });
    },
  });
}

export function usePullSessionGradesFromMoodle() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      sessionId,
      body,
      moodleToken,
    }: {
      sessionId: string;
      body: MoodlePullRequest;
      moodleToken?: string | null;
    }) => pullSessionGradesFromMoodle(sessionId, body, moodleToken),
    onSuccess: (_res, vars) => {
      void qc.invalidateQueries({ queryKey: defensesKeys.tableBySession(vars.sessionId) });
      void qc.invalidateQueries({ queryKey: defensesKeys.sessionsAll() });
    },
  });
}
