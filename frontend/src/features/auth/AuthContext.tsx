import type { Session } from '@supabase/supabase-js';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ApiError, apiFetch } from '@/shared/lib/api';
import { ALLOWED_DOMAIN, ALLOWED_DOMAIN_AT } from '@/shared/lib/config';
import { isSupabaseConfigured, supabase } from '@/shared/lib/supabase';
import type { AuthMe } from './types';

export interface AuthActionResult {
  error: string | null;
}

export interface AuthContextValue {
  session: Session | null;
  user: AuthMe | null;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  isFallbackProfile: boolean;
  isConfigured: boolean;
  signInWithGoogle: () => Promise<AuthActionResult>;
  signInWithPassword: (email: string, password: string) => Promise<AuthActionResult>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function buildFallbackProfile(session: Session): AuthMe {
  const sbUser = session.user;
  const meta = (sbUser.user_metadata ?? {}) as Record<string, unknown>;
  const email = sbUser.email ?? '';
  const rawName =
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    email.split('@')[0] ||
    'Користувач';
  const rawAvatar =
    (typeof meta.avatar_url === 'string' && meta.avatar_url.trim()) ||
    (typeof meta.picture === 'string' && meta.picture.trim()) ||
    null;

  return {
    id: sbUser.id,
    email,
    full_name: rawName,
    avatar_url: rawAvatar,
    role: 'student',
    group: null,
    teacher_groups: [],
    has_group: false,
    has_active_group: false,
  };
}

export function mapAuthErrorMessage(
  err: { code?: string; message?: string } | string,
): string {
  const code = (typeof err === 'string' ? '' : (err.code ?? '')).toLowerCase();
  const normalized = (typeof err === 'string' ? err : (err.message ?? '')).toLowerCase();

  if (code === 'invalid_credentials' || normalized.includes('invalid login credentials')) {
    return 'Невірна електронна пошта або пароль.';
  }
  if (code === 'email_not_confirmed' || normalized.includes('email not confirmed')) {
    return 'Електронну пошту ще не підтверджено.';
  }
  if (
    code === 'forbidden_domain' ||
    code === '42501' ||
    code === 'insufficient_privilege' ||
    normalized.includes('42501') ||
    normalized.includes('database error saving new user')
  ) {
    return `Вхід дозволено лише для університетських акаунтів ${ALLOWED_DOMAIN_AT}.`;
  }
  if (
    code === 'over_request_rate_limit' ||
    normalized.includes('rate limit') ||
    normalized.includes('too many requests')
  ) {
    return 'Забагато спроб входу. Спробуйте знову за хвилину.';
  }
  if (normalized.includes('network') || normalized.includes('fetch')) {
    return 'Проблема зі зʼєднанням. Перевірте інтернет і спробуйте ще раз.';
  }

  return 'Не вдалося виконати вхід. Перевірте дані або спробуйте ще раз.';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<AuthMe | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isFallbackProfile, setIsFallbackProfile] = useState<boolean>(false);

  const fetchSeqRef = useRef(0);
  const sessionRef = useRef<Session | null>(null);

  const loadProfile = useCallback(async (activeSession: Session | null) => {
    const seq = ++fetchSeqRef.current;

    if (!activeSession) {
      setUser(null);
      setError(null);
      setIsFallbackProfile(false);
      return;
    }

    try {
      const me = await apiFetch<AuthMe>('/api/v1/auth/me', {
        accessToken: activeSession.access_token,
      });

      if (seq !== fetchSeqRef.current) return;

      setUser({
        ...me,
        teacher_groups: me.teacher_groups ?? [],
      });
      setError(null);
      setIsFallbackProfile(false);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;

      if (err instanceof ApiError && err.code === 'FORBIDDEN_DOMAIN') {
        if (supabase) {
          void supabase.auth.signOut();
        }
        sessionRef.current = null;
        setSession(null);
        setUser(null);
        setIsFallbackProfile(false);
        setError(
          err.message ||
            `Доступ дозволено лише для університетських акаунтів ${ALLOWED_DOMAIN_AT}.`,
        );
        return;
      }

      if (err instanceof ApiError && err.status === 401) {
        setError('Не вдалося підтвердити сесію на сервері. Спробуйте оновити сторінку або увійти ще раз.');
      } else {
        setError(
          'Сервер профілю тимчасово недоступний — показано базові дані з акаунта.',
        );
      }

      const fallback = buildFallbackProfile(activeSession);
      setUser(fallback);
      setIsFallbackProfile(true);
    }
  }, []);

  useEffect(() => {
    const client = supabase;
    if (!client) {
      setLoading(false);
      return;
    }

    let isMounted = true;

    const init = async () => {
      try {
        const { data } = await client.auth.getSession();
        if (!isMounted) return;
        const initialSession = data.session ?? null;
        sessionRef.current = initialSession;
        setSession(initialSession);
        await loadProfile(initialSession);
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    void init();

    const { data: subscription } = client.auth.onAuthStateChange(
      (_event, nextSession) => {
        if (!isMounted) return;
        sessionRef.current = nextSession;
        setSession(nextSession);
        void loadProfile(nextSession);
      },
    );

    return () => {
      isMounted = false;
      subscription.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const signInWithGoogle = useCallback(async (): Promise<AuthActionResult> => {
    if (!supabase) {
      return {
        error: 'Авторизація ще не налаштована (відсутні ключі Supabase).',
      };
    }

    const redirectTo = `${window.location.origin}${window.location.pathname}`;
    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        queryParams: { hd: ALLOWED_DOMAIN },
        redirectTo,
      },
    });

    if (oauthError) {
      return { error: mapAuthErrorMessage(oauthError) };
    }

    return { error: null };
  }, []);

  const signInWithPassword = useCallback(
    async (email: string, password: string): Promise<AuthActionResult> => {
      if (!supabase) {
        return {
          error: 'Авторизація ще не налаштована (відсутні ключі Supabase).',
        };
      }

      const trimmedEmail = email.trim();
      if (!trimmedEmail || !password) {
        return { error: 'Введіть електронну пошту та пароль.' };
      }

      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });

      if (signInError) {
        return { error: mapAuthErrorMessage(signInError) };
      }

      return { error: null };
    },
    [],
  );

  const signOut = useCallback(async () => {
    if (!supabase) return;
    fetchSeqRef.current += 1;
    await supabase.auth.signOut();
    sessionRef.current = null;
    setSession(null);
    setUser(null);
    setError(null);
    setIsFallbackProfile(false);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!supabase) return;
    setRefreshing(true);
    try {
      const { data } = await supabase.auth.getSession();
      const currentSession = data.session ?? sessionRef.current;
      sessionRef.current = currentSession;
      setSession(currentSession);
      await loadProfile(currentSession);
    } finally {
      setRefreshing(false);
    }
  }, [loadProfile]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user,
      loading,
      refreshing,
      error,
      isFallbackProfile,
      isConfigured: isSupabaseConfigured,
      signInWithGoogle,
      signInWithPassword,
      signOut,
      refreshProfile,
    }),
    [
      session,
      user,
      loading,
      refreshing,
      error,
      isFallbackProfile,
      signInWithGoogle,
      signInWithPassword,
      signOut,
      refreshProfile,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
