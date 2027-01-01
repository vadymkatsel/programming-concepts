import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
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

export interface MoodleTokenProviderProps {
  userId: string | null;
  isStaff: boolean;
  children: ReactNode;
}

export function MoodleTokenProvider({ userId, isStaff, children }: MoodleTokenProviderProps) {
  const queryClient = useQueryClient();

  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [sessionAccount, setSessionAccount] = useState<MoodleAccountSummary | null>(null);
  const [sessionOwnerId, setSessionOwnerId] = useState<string | null>(null);
  const [tokenVersion, setTokenVersion] = useState(0);

  // Always wipe RAM token and status cache on user change, logout, or staff demotion.
  const authGenRef = useRef(0);
  const prevUserIdRef = useRef<string | null>(userId);
  const prevIsStaffRef = useRef<boolean>(isStaff);
  useEffect(() => {
    const userChanged = prevUserIdRef.current !== userId;
    const demoted = prevIsStaffRef.current && !isStaff;
    prevUserIdRef.current = userId;
    prevIsStaffRef.current = isStaff;
    if (userChanged || demoted) {
      authGenRef.current += 1;
      setSessionToken(null);
      setSessionAccount(null);
      setSessionOwnerId(null);
      setTokenVersion((v) => v + 1);
      queryClient.removeQueries({ queryKey: MOODLE_TOKEN_STATUS_KEY });
    }
  }, [userId, isStaff, queryClient]);

  const statusQuery = useQuery({
    queryKey: [...MOODLE_TOKEN_STATUS_KEY, userId],
    queryFn: fetchMoodleTokenStatus,
    enabled: isStaff,
    staleTime: 60_000,
    retry: 1,
  });

  const connectSessionToken = useCallback(
    async (rawToken: string) => {
      const gen = authGenRef.current;
      const trimmed = rawToken.trim();
      const verified = await verifyMoodleToken(trimmed);
      if (authGenRef.current !== gen) {
        return verified;
      }
      setSessionToken(trimmed);
      setSessionOwnerId(userId);
      setSessionAccount({
        moodle_user_id: verified.moodle_user_id,
        fullname: verified.fullname,
        username: verified.username,
        sitename: verified.sitename,
      });
      setTokenVersion((v) => v + 1);
      return verified;
    },
    [userId],
  );

  const clearSessionToken = useCallback(() => {
    authGenRef.current += 1;
    setSessionToken(null);
    setSessionAccount(null);
    setSessionOwnerId(null);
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

  const ownsSessionToken = isStaff && sessionOwnerId === userId;
  const effectiveSessionToken = ownsSessionToken ? sessionToken : null;
  const effectiveSessionAccount = ownsSessionToken ? sessionAccount : null;

  const hasSessionToken = Boolean(effectiveSessionToken);
  const hasSavedToken = Boolean(isStaff && statusQuery.data?.configured);
  const encryptionAvailable = Boolean(statusQuery.data?.encryption_available ?? true);
  const mode: MoodleConnectionMode = hasSessionToken ? 'session' : hasSavedToken ? 'saved' : 'none';

  const value = useMemo<MoodleTokenContextValue>(
    () => ({
      sessionToken: effectiveSessionToken,
      sessionAccount: effectiveSessionAccount,
      hasSessionToken,
      hasSavedToken,
      encryptionAvailable,
      savedUpdatedAt: isStaff ? (statusQuery.data?.updated_at ?? null) : null,
      savedConsentVersion: isStaff ? (statusQuery.data?.consent_version ?? null) : null,
      statusLoading: isStaff && statusQuery.isLoading,
      isConnected: hasSessionToken || hasSavedToken,
      mode,
      tokenVersion,
      connectSessionToken,
      clearSessionToken,
      refreshSavedStatus,
    }),
    [
      effectiveSessionToken,
      effectiveSessionAccount,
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
