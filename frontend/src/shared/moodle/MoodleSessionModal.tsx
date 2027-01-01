import { CheckCircle2, KeyRound, Loader2, Unplug } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '@/shared/lib/cn';
import { AlertBanner, Button, Modal } from '@/shared/ui';
import { formatMoodleError, validateMoodleTokenInput } from './api';
import { MoodleTokenHelp } from './MoodleTokenHelp';
import { useMoodleToken } from './MoodleTokenContext';
import { MoodleTokenInput } from './MoodleTokenInput';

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
    const { token, error } = validateMoodleTokenInput(tokenInput);
    if (!token) {
      setErrorMsg(error);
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
            <AlertBanner
              variant="success"
              action={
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
              }
            >
              <span className="block truncate">
                Активний сесійний токен
                {sessionAccount?.fullname ? ` · ${sessionAccount.fullname}` : ''}
              </span>
            </AlertBanner>
          )}

          {!hasSessionToken && hasSavedToken && (
            <AlertBanner
              variant="info"
              icon={
                <CheckCircle2
                  size={14}
                  strokeWidth={1.75}
                  className="mt-0.5 shrink-0 text-[var(--status-success-fg)]"
                />
              }
            >
              Зараз використовується збережений токен із профілю. Можеш тимчасово перекрити його
              сесійним нижче.
            </AlertBanner>
          )}

          <MoodleTokenInput
            id="moodle-session-token-input"
            value={tokenInput}
            onChange={setTokenInput}
            showToken={showToken}
            onToggleShowToken={() => setShowToken((prev) => !prev)}
            disabled={pending}
            footer={<MoodleTokenHelp />}
          />

          {errorMsg && <AlertBanner variant="danger">{errorMsg}</AlertBanner>}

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
