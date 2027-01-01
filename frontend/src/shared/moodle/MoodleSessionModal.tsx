import { AlertCircle, CheckCircle2, Eye, EyeOff, KeyRound, Loader2, Unplug } from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '@/shared/lib/cn';
import { Button, Input, Modal } from '@/shared/ui';
import { formatMoodleError, parseMoodleTokenInput } from './api';
import { MoodleTokenHelp } from './MoodleTokenHelp';
import { useMoodleToken } from './MoodleTokenContext';

export interface MoodleConnectionControlProps {
  className?: string;
  size?: 'sm' | 'md';
}

/**
 * Compact contextual Moodle status trigger + RAM-only session token modal.
 * Safe to drop into /defenses and /admin toolbars without cluttering the UI.
 */
export function MoodleConnectionControl({ className, size = 'sm' }: MoodleConnectionControlProps) {
  const {
    sessionAccount,
    hasSessionToken,
    hasSavedToken,
    isConnected,
    mode,
    connectSessionToken,
    clearSessionToken,
  } = useMoodleToken();

  const [open, setOpen] = useState(false);
  const [tokenInput, setTokenInput] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [pending, setPending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const parsedPreview = useMemo(() => parseMoodleTokenInput(tokenInput), [tokenInput]);

  const label =
    mode === 'session'
      ? 'Moodle: сесія'
      : mode === 'saved'
        ? 'Moodle: підключено'
        : 'Підключити Moodle';

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setTokenInput('');
      setShowToken(false);
      setErrorMsg(null);
    }
  };

  const handleConnect = async (e: FormEvent) => {
    e.preventDefault();
    const { token, invalidLaunchUri } = parseMoodleTokenInput(tokenInput);
    if (invalidLaunchUri) {
      setErrorMsg(
        'Не вдалося витягти токен із цього посилання — скопіюй повний рядок moodlemobile://token=... або сам 32-символьний токен.',
      );
      return;
    }
    if (token.length < 8) {
      setErrorMsg('Введи коректний wstoken або moodlemobile://token=... (щонайменше 8 символів).');
      return;
    }
    setPending(true);
    setErrorMsg(null);
    try {
      await connectSessionToken(token);
      setTokenInput('');
      setShowToken(false);
      setOpen(false);
    } catch (err) {
      setErrorMsg(formatMoodleError(err));
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size={size}
        onClick={() => setOpen(true)}
        className={cn(
          'gap-1.5 font-mono text-[11px]',
          isConnected &&
            'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-fg)] hover:border-[var(--status-success-border)]',
          className,
        )}
        title={
          isConnected
            ? 'Керувати сесійним підключенням Moodle'
            : 'Підключити Moodle на поточну сесію (без збереження в БД)'
        }
      >
        <KeyRound size={12} strokeWidth={1.75} />
        <span>{label}</span>
      </Button>

      <Modal
        open={open}
        onOpenChange={handleOpenChange}
        title="Moodle на поточну сесію"
        description="Токен тримається лише в памʼяті вкладки й зникне після перезавантаження."
      >
        <form onSubmit={(e) => void handleConnect(e)} className="flex flex-col gap-3.5">
          {hasSessionToken && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-3 py-2 text-xs text-[var(--status-success-fg)]">
              <div className="flex min-w-0 items-center gap-2">
                <CheckCircle2 size={14} strokeWidth={1.85} className="shrink-0" />
                <span className="truncate font-sans">
                  Активний сесійний токен
                  {sessionAccount?.fullname ? ` · ${sessionAccount.fullname}` : ''}
                </span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-[11px] text-current hover:bg-bg-surface-hover"
                onClick={clearSessionToken}
              >
                <Unplug size={12} strokeWidth={1.75} />
                <span>Відключити</span>
              </Button>
            </div>
          )}

          {!hasSessionToken && hasSavedToken && (
            <div className="flex items-center gap-2 rounded-[8px] border border-border-glass bg-bg-surface px-3 py-2 font-sans text-xs text-text-muted">
              <CheckCircle2 size={14} strokeWidth={1.75} className="shrink-0 text-[var(--status-success-fg)]" />
              <span>
                Зараз використовується збережений токен із профілю. Можеш тимчасово перекрити його
                сесійним нижче.
              </span>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="moodle-session-token-input"
              className="font-sans text-xs font-medium text-text-muted"
            >
              Moodle Web Services token (<span className="font-mono">wstoken</span>)
            </label>
            <div className="relative flex items-center">
              <Input
                id="moodle-session-token-input"
                type={showToken ? 'text' : 'password'}
                mono
                autoComplete="off"
                placeholder="32-символьний wstoken або moodlemobile://token=..."
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                className="pr-9"
              />
              <button
                type="button"
                onClick={() => setShowToken((prev) => !prev)}
                aria-label={showToken ? 'Сховати токен' : 'Показати токен'}
                className="absolute right-2 flex h-6 w-6 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-text-dim transition-colors hover:text-text-main"
              >
                {showToken ? <EyeOff size={14} strokeWidth={1.75} /> : <Eye size={14} strokeWidth={1.75} />}
              </button>
            </div>
            {parsedPreview.extractedFromLaunchUri && (
              <span className="font-mono text-[10.5px] text-[var(--status-success-fg)] tabular-nums">
                Розпізнано launch-токен: локально буде витягнуто wstoken (
                {parsedPreview.token.length} симв.).
              </span>
            )}
            {parsedPreview.invalidLaunchUri && (
              <span className="font-sans text-[11px] text-[var(--status-danger-fg)]">
                Не вдалося витягти токен із цього посилання — скопіюй повний рядок{' '}
                <span className="font-mono">moodlemobile://token=...</span> або сам 32-символьний
                токен.
              </span>
            )}
            <MoodleTokenHelp />
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[8px] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger-fg)]"
            >
              <AlertCircle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0" />
              <span className="font-sans leading-relaxed">{errorMsg}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-3">
            <Link
              to="/profile"
              onClick={() => handleOpenChange(false)}
              className="font-sans text-[11px] text-text-muted no-underline transition-colors hover:text-accent"
            >
              Зберегти надовго у профілі →
            </Link>

            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" disabled={pending} onClick={() => handleOpenChange(false)}>
                Закрити
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={pending || !tokenInput.trim()}>
                {pending && <Loader2 size={12} strokeWidth={2} className="animate-spin" />}
                <span>Підключити</span>
              </Button>
            </div>
          </div>
        </form>
      </Modal>
    </>
  );
}
