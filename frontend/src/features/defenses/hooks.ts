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
  StudentBookingCreateInput,
} from './types';

export const defensesKeys = {
  all: ['defenses'] as const,
  sessions: (params: FetchDefenseSessionsParams = {}) => ['defenses', 'sessions', params] as const,
  sessionsAll: () => ['defenses', 'sessions'] as const,
  table: (sessionId: string) => ['defenses', 'table', sessionId] as const,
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

export function useDefenseSessionTable(sessionId: string | null) {
  return useQuery({
    queryKey: defensesKeys.table(sessionId ?? ''),
    queryFn: () => fetchDefenseSessionTable(sessionId as string),
    enabled: Boolean(sessionId),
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
      void qc.invalidateQueries({ queryKey: defensesKeys.table(vars.sessionId) });
    },
  });
}

export function useDeleteDefenseSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (sessionId: string) => deleteDefenseSession(sessionId),
    onSuccess: (_data, sessionId) => {
      void qc.invalidateQueries({ queryKey: defensesKeys.sessionsAll() });
      void qc.removeQueries({ queryKey: defensesKeys.table(sessionId) });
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
      void qc.invalidateQueries({ queryKey: defensesKeys.table(vars.sessionId) });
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
        void qc.invalidateQueries({ queryKey: defensesKeys.table(vars.sessionId) });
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
      void qc.invalidateQueries({ queryKey: defensesKeys.table(vars.sessionId) });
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
      void qc.invalidateQueries({ queryKey: defensesKeys.table(vars.sessionId) });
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
      void qc.invalidateQueries({ queryKey: defensesKeys.table(vars.sourceSessionId) });
      void qc.invalidateQueries({ queryKey: defensesKeys.table(vars.body.target_session_id) });
    },
  });
}

export function useReorderDefenseBooking() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ sessionId, body }: { sessionId: string; body: BookingReorderInput }) =>
      reorderDefenseBooking(sessionId, body),
    onSuccess: (table, vars) => {
      qc.setQueryData(defensesKeys.table(vars.sessionId), table);
      void qc.invalidateQueries({ queryKey: defensesKeys.sessionsAll() });
    },
  });
}
