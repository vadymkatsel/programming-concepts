import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useAuth } from '@/features/auth';
import { fetchMoodleTokenStatus, type MoodleTokenVerifyResponse, verifyMoodleToken } from './api';

export interface MoodleAccountSummary {
  moodle_user_id: number;
  fullname: string;
  username: string;
  sitename: string;
}

export type MoodleConnectionMode = 'session' | 'saved' | 'none';

export interface MoodleTokenContextValue {
  /** Ephemeral RAM-only token (never written to localStorage/sessionStorage). */
  sessionToken: string | null;
  sessionAccount: MoodleAccountSummary | null;
  hasSessionToken: boolean;
  hasSavedToken: boolean;
  encryptionAvailable: boolean;
  savedUpdatedAt: string | null;
  savedConsentVersion: string | null;
  statusLoading: boolean;
  isConnected: boolean;
  mode: MoodleConnectionMode;
  /** Non-secret monotonic counter bumped whenever session/saved token changes. */
  tokenVersion: number;
  connectSessionToken: (token: string) => Promise<MoodleTokenVerifyResponse>;
  clearSessionToken: () => void;
  refreshSavedStatus: () => Promise<void>;
}

const MOODLE_TOKEN_STATUS_KEY = ['moodle', 'token-status'] as const;

const MoodleTokenContext = createContext<MoodleTokenContextValue | null>(null);

export function MoodleTokenProvider({ children }: { children: ReactNode }) {
  const { session, user } = useAuth();
  const queryClient = useQueryClient();
  const isStaff = Boolean(session && user && (user.role === 'teacher' || user.role === 'superadmin'));

  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [sessionAccount, setSessionAccount] = useState<MoodleAccountSummary | null>(null);
  const [tokenVersion, setTokenVersion] = useState(0);

  // Always wipe RAM token when the authenticated user changes or signs out.
  const currentUserId = user?.id ?? null;
  useEffect(() => {
    void currentUserId;
    setSessionToken(null);
    setSessionAccount(null);
    setTokenVersion((v) => v + 1);
  }, [currentUserId]);

  const statusQuery = useQuery({
    queryKey: [...MOODLE_TOKEN_STATUS_KEY, currentUserId],
    queryFn: fetchMoodleTokenStatus,
    enabled: isStaff,
    staleTime: 60_000,
    retry: 1,
  });

  const connectSessionToken = useCallback(async (rawToken: string) => {
    const trimmed = rawToken.trim();
    const verified = await verifyMoodleToken(trimmed);
    setSessionToken(trimmed);
    setSessionAccount({
      moodle_user_id: verified.moodle_user_id,
      fullname: verified.fullname,
      username: verified.username,
      sitename: verified.sitename,
    });
    setTokenVersion((v) => v + 1);
    return verified;
  }, []);

  const clearSessionToken = useCallback(() => {
    setSessionToken(null);
    setSessionAccount(null);
    setTokenVersion((v) => v + 1);
  }, []);

  const refreshSavedStatus = useCallback(async () => {
    setTokenVersion((v) => v + 1);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: MOODLE_TOKEN_STATUS_KEY }),
      queryClient.invalidateQueries({ queryKey: ['moodle'] }),
      queryClient.invalidateQueries({ queryKey: ['defenses'] }),
    ]);
  }, [queryClient]);

  const hasSessionToken = Boolean(sessionToken);
  const hasSavedToken = Boolean(isStaff && statusQuery.data?.configured);
  const encryptionAvailable = Boolean(statusQuery.data?.encryption_available ?? true);
  const mode: MoodleConnectionMode = hasSessionToken ? 'session' : hasSavedToken ? 'saved' : 'none';

  const value = useMemo<MoodleTokenContextValue>(
    () => ({
      sessionToken,
      sessionAccount,
      hasSessionToken,
      hasSavedToken,
      encryptionAvailable,
      savedUpdatedAt: statusQuery.data?.updated_at ?? null,
      savedConsentVersion: statusQuery.data?.consent_version ?? null,
      statusLoading: isStaff && statusQuery.isLoading,
      isConnected: hasSessionToken || hasSavedToken,
      mode,
      tokenVersion,
      connectSessionToken,
      clearSessionToken,
      refreshSavedStatus,
    }),
    [
      sessionToken,
      sessionAccount,
      hasSessionToken,
      hasSavedToken,
      encryptionAvailable,
      statusQuery.data?.updated_at,
      statusQuery.data?.consent_version,
      statusQuery.isLoading,
      isStaff,
      mode,
      tokenVersion,
      connectSessionToken,
      clearSessionToken,
      refreshSavedStatus,
    ],
  );

  return <MoodleTokenContext.Provider value={value}>{children}</MoodleTokenContext.Provider>;
}

export function useMoodleToken(): MoodleTokenContextValue {
  const ctx = useContext(MoodleTokenContext);
  if (!ctx) {
    throw new Error('useMoodleToken must be used inside MoodleTokenProvider.');
  }
  return ctx;
}
