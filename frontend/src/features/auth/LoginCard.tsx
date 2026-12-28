import * as Collapsible from '@radix-ui/react-collapsible';
import { AlertCircle, ArrowRight, ChevronDown, KeyRound, Loader2 } from 'lucide-react';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '@/shared/lib/cn';
import { ALLOWED_DOMAIN_AT } from '@/shared/lib/config';
import { Button } from '@/shared/ui';
import { useAuth } from './AuthContext';

export interface LoginCardProps {
  title?: string;
  description?: string;
  showCoursesLink?: boolean;
  className?: string;
}

function GoogleMark() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.94-2.91l-3.88-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.27v3.1A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.29A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.29V6.61H1.27a12 12 0 0 0 0 10.78l4.01-3.1Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.27 6.61l4.01 3.1C6.23 6.87 8.88 4.76 12 4.76Z"
      />
    </svg>
  );
}

export function LoginCard({
  title = 'Вхід до кабінету',
  description = `Використовуй корпоративну пошту ${ALLOWED_DOMAIN_AT} для доступу до захистів, оцінок та прогресу.`,
  showCoursesLink = true,
  className,
}: LoginCardProps) {
  const { signInWithGoogle, signInWithPassword, isConfigured, error: authError } = useAuth();

  const [passwordOpen, setPasswordOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [googlePending, setGooglePending] = useState(false);
  const [passwordPending, setPasswordPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const emailId = useId();
  const passwordId = useId();

  // Reset Google button spinner if user cancels OAuth and navigates back (bfcache / tab focus)
  useEffect(() => {
    if (!googlePending) return;

    const resetPending = () => setGooglePending(false);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        setGooglePending(false);
      }
    };

    const fallbackTimer = window.setTimeout(resetPending, 8000);
    window.addEventListener('pageshow', resetPending);
    window.addEventListener('focus', resetPending);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearTimeout(fallbackTimer);
      window.removeEventListener('pageshow', resetPending);
      window.removeEventListener('focus', resetPending);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [googlePending]);

  // Surface OAuth cancellation or domain-rejection errors returned in URL query/hash
  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const errorCode = (
      searchParams.get('error_code') ||
      hashParams.get('error_code') ||
      searchParams.get('error') ||
      hashParams.get('error') ||
      ''
    ).toLowerCase();
    const oauthError =
      searchParams.get('error_description') ||
      hashParams.get('error_description') ||
      searchParams.get('error') ||
      hashParams.get('error');

    if (!oauthError && !errorCode) return;

    const decoded = (oauthError ?? '').replace(/\+/g, ' ');
    const normalized = decoded.toLowerCase();
    if (errorCode === 'access_denied' || normalized.includes('access_denied')) {
      setFormError('Вхід через Google було скасовано.');
    } else if (
      errorCode === 'forbidden_domain' ||
      errorCode === '42501' ||
      errorCode === 'unexpected_failure' ||
      normalized.includes('42501') ||
      normalized.includes('database error saving new user')
    ) {
      setFormError(`Доступ дозволено лише для корпоративної пошти ${ALLOWED_DOMAIN_AT}.`);
    } else {
      setFormError(`Не вдалося увійти через Google: ${decoded || errorCode}`);
    }
  }, []);

  const handleGoogleSignIn = async () => {
    setFormError(null);
    setGooglePending(true);
    try {
      const result = await signInWithGoogle();
      if (result.error) {
        setFormError(result.error);
        setGooglePending(false);
      }
    } catch {
      setFormError('Не вдалося запустити вхід через Google. Спробуйте ще раз.');
      setGooglePending(false);
    }
  };

  const handlePasswordSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    setPasswordPending(true);
    try {
      const result = await signInWithPassword(email, password);
      if (result.error) {
        setFormError(result.error);
      }
    } finally {
      setPasswordPending(false);
    }
  };

  const isBusy = googlePending || passwordPending;
  const visibleError = formError ?? authError;

  return (
    <section
      aria-label={title}
      className={cn(
        'flex w-full max-w-[400px] flex-col gap-4 rounded-[12px] border border-border-glass bg-bg-panel-solid p-5',
        className,
      )}
    >
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-2 font-mono text-[11px] font-semibold tracking-wide text-accent uppercase">
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />
          <span>АВТОРИЗАЦІЯ</span>
        </div>
        <h2 className="m-0 font-sans text-base font-semibold tracking-tight text-text-main">
          {title}
        </h2>
        <p className="m-0 font-sans text-xs leading-relaxed text-text-muted">{description}</p>
      </div>

      {!isConfigured && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-[8px] border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3 py-2.5 text-xs text-[var(--status-warn-fg)]"
        >
          <AlertCircle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0" />
          <span className="font-sans leading-relaxed">
            Змінні середовища Supabase (<code className="font-mono">VITE_SUPABASE_URL</code>) не
            налаштовані в цьому оточенні.
          </span>
        </div>
      )}

      {visibleError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[8px] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2.5 text-xs text-[var(--status-danger-fg)]"
        >
          <AlertCircle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0" />
          <span className="font-sans leading-relaxed">{visibleError}</span>
        </div>
      )}

      <Button
        variant="secondary"
        size="lg"
        onClick={handleGoogleSignIn}
        disabled={!isConfigured || isBusy}
        className="h-10.5 w-full justify-center gap-2.5 rounded-[8px] border-border-glass-hover bg-bg-surface px-4 text-xs font-semibold text-text-main hover:border-accent-border hover:bg-bg-surface-hover"
      >
        {googlePending ? (
          <Loader2 size={15} strokeWidth={1.75} className="animate-spin" />
        ) : (
          <GoogleMark />
        )}
        <span className="truncate">Увійти через Google ({ALLOWED_DOMAIN_AT})</span>
      </Button>

      <Collapsible.Root
        open={passwordOpen}
        onOpenChange={setPasswordOpen}
        className="border-t border-border-subtle pt-3"
      >
        <Collapsible.Trigger asChild>
          <button
            type="button"
            className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-[6px] px-1.5 py-1.5 font-mono text-[11px] text-text-muted transition-colors duration-150 hover:bg-bg-surface hover:text-text-main"
          >
            <span className="flex items-center gap-1.5">
              <KeyRound size={13} strokeWidth={1.75} />
              <span>Вхід за поштою та паролем</span>
            </span>
            <ChevronDown
              size={14}
              strokeWidth={1.75}
              className={cn(
                'shrink-0 transition-transform duration-150',
                passwordOpen && 'rotate-180',
              )}
            />
          </button>
        </Collapsible.Trigger>

        <Collapsible.Content className="pt-3">
          <form onSubmit={handlePasswordSubmit} className="flex flex-col gap-3" noValidate>
            <div className="flex flex-col gap-1">
              <label
                htmlFor={emailId}
                className="font-mono text-[11px] font-medium text-text-muted"
              >
                Email
              </label>
              <input
                id={emailId}
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={!isConfigured || isBusy}
                placeholder={`name${ALLOWED_DOMAIN_AT}`}
                className="h-9 w-full min-w-0 rounded-[6px] border border-border-glass bg-bg-surface px-3 font-mono text-xs text-text-main placeholder:text-text-dim transition-colors duration-150 focus:border-accent-border focus:outline-none disabled:opacity-50"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor={passwordId}
                className="font-mono text-[11px] font-medium text-text-muted"
              >
                Пароль
              </label>
              <input
                id={passwordId}
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={!isConfigured || isBusy}
                placeholder="••••••••"
                className="h-9 w-full min-w-0 rounded-[6px] border border-border-glass bg-bg-surface px-3 font-mono text-xs text-text-main placeholder:text-text-dim transition-colors duration-150 focus:border-accent-border focus:outline-none disabled:opacity-50"
              />
            </div>

            <Button
              type="submit"
              variant="secondary"
              size="md"
              disabled={!isConfigured || isBusy}
              className="mt-0.5 h-9 w-full rounded-[6px]"
            >
              {passwordPending ? (
                <>
                  <Loader2 size={14} strokeWidth={1.75} className="animate-spin" />
                  <span>Вхід...</span>
                </>
              ) : (
                <span>Увійти</span>
              )}
            </Button>
          </form>
        </Collapsible.Content>
      </Collapsible.Root>

      {showCoursesLink && (
        <div className="flex items-center justify-between gap-2 pt-1 font-sans text-[11.5px] text-text-dim">
          <span>Матеріали курсів відкриті без входу</span>
          <Link
            to="/"
            className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] text-text-muted no-underline transition-colors hover:text-accent"
          >
            <span>До курсів</span>
            <ArrowRight size={11} strokeWidth={2} />
          </Link>
        </div>
      )}
    </section>
  );
}
