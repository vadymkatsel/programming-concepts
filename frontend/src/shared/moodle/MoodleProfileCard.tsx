import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Unplug,
} from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';
import { Badge, Button, ConfirmModal, GlassPanel, Input } from '@/shared/ui';
import {
  deleteMoodleToken,
  formatMoodleError,
  parseMoodleTokenInput,
  saveMoodleToken,
  verifyMoodleToken,
} from './api';
import { MoodleTokenHelp } from './MoodleTokenHelp';
import { useMoodleToken } from './MoodleTokenContext';

const UPDATED_AT_FMT = new Intl.DateTimeFormat('uk-UA', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/**
 * Staff-only Moodle API integration card for /profile.
 * Supports both opt-in encrypted server storage (Fernet) and RAM-only session mode.
 */
export function MoodleProfileCard() {
  const {
    sessionAccount,
    hasSessionToken,
    hasSavedToken,
    encryptionAvailable,
    savedUpdatedAt,
    mode,
    statusLoading,
    connectSessionToken,
    clearSessionToken,
    refreshSavedStatus,
  } = useMoodleToken();

  const [editing, setEditing] = useState(false);
  const [tokenInput, setTokenInput] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);
  const [pending, setPending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  const parsedPreview = useMemo(() => parseMoodleTokenInput(tokenInput), [tokenInput]);
  const showForm = !hasSavedToken || editing;

  const badgeMeta =
    mode === 'saved'
      ? { label: 'Збережено', variant: 'success' as const }
      : mode === 'session'
        ? { label: 'Лише сесія', variant: 'warn' as const }
        : { label: 'Не підключено', variant: 'default' as const };

  const handleVerifySaved = async () => {
    setVerifying(true);
    setFeedback(null);
    try {
      const info = await verifyMoodleToken(null);
      setFeedback({
        type: 'success',
        text: `Звʼязок працює: ${info.fullname || info.username} (${info.sitename || 'Moodle'}).`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: formatMoodleError(err) });
    } finally {
      setVerifying(false);
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    const { token, extractedFromLaunchUri, invalidLaunchUri } = parseMoodleTokenInput(tokenInput);
    if (invalidLaunchUri) {
      setFeedback({
        type: 'error',
        text: 'Не вдалося витягти токен із цього посилання — скопіюй повний рядок moodlemobile://token=... або сам 32-символьний токен.',
      });
      return;
    }
    if (token.length < 8) {
      setFeedback({
        type: 'error',
        text: 'Введи коректний wstoken або moodlemobile://token=... (щонайменше 8 символів).',
      });
      return;
    }
    if (!consentChecked) {
      setFeedback({ type: 'error', text: 'Підтвердь згоду на зашифроване збереження токена.' });
      return;
    }

    setPending(true);
    setFeedback(null);
    try {
      const saved = await saveMoodleToken({
        token,
        consent_accepted: true,
        consent_version: 'v1',
      });
      setTokenInput('');
      setShowToken(false);
      setConsentChecked(false);
      setEditing(false);
      await refreshSavedStatus();
      setFeedback({
        type: 'success',
        text: `${extractedFromLaunchUri ? 'Витягнуто wstoken, перевірено й збережено' : 'Токен перевірено й збережено'} в зашифрованому вигляді (${saved.fullname || saved.username}).`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: formatMoodleError(err) });
    } finally {
      setPending(false);
    }
  };

  const handleUseSessionOnly = async () => {
    const { token, extractedFromLaunchUri, invalidLaunchUri } = parseMoodleTokenInput(tokenInput);
    if (invalidLaunchUri) {
      setFeedback({
        type: 'error',
        text: 'Не вдалося витягти токен із цього посилання — скопіюй повний рядок moodlemobile://token=... або сам 32-символьний токен.',
      });
      return;
    }
    if (token.length < 8) {
      setFeedback({
        type: 'error',
        text: 'Введи коректний wstoken або moodlemobile://token=... (щонайменше 8 символів).',
      });
      return;
    }
    setPending(true);
    setFeedback(null);
    try {
      const verified = await connectSessionToken(token);
      setTokenInput('');
      setShowToken(false);
      setConsentChecked(false);
      setEditing(false);
      setFeedback({
        type: 'success',
        text: `${extractedFromLaunchUri ? 'Витягнуто wstoken і підключено' : 'Підключено'} на цю сесію: ${verified.fullname || verified.username}. У БД нічого не збережено.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: formatMoodleError(err) });
    } finally {
      setPending(false);
    }
  };

  const handleConfirmDelete = async () => {
    setDeleting(true);
    setFeedback(null);
    try {
      await deleteMoodleToken();
      await refreshSavedStatus();
      setConfirmDeleteOpen(false);
      setEditing(false);
      setFeedback({
        type: 'success',
        text: 'Збережений токен Moodle видалено з сервера.',
      });
    } catch (err) {
      setFeedback({ type: 'error', text: formatMoodleError(err) });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <GlassPanel
      padding="md"
      radius="lg"
      className="flex min-w-0 flex-col gap-4 rounded-[12px]"
    >
      <div className="flex flex-col gap-1.5 border-b border-border-subtle pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <KeyRound size={15} strokeWidth={1.75} className="shrink-0 text-accent" />
          <h2 className="m-0 font-mono text-xs font-semibold tracking-wider text-text-main uppercase">
            Moodle API
          </h2>
          {!statusLoading && <Badge variant={badgeMeta.variant}>{badgeMeta.label}</Badge>}
        </div>
        <p className="m-0 font-sans text-xs leading-relaxed text-text-muted sm:text-[13px]">
          Опційне підключення для підтягування робіт, сабмітів і синхронізації оцінок із KSE Moodle.
          Без токена захисти та локальні оцінки працюють у звичайному режимі.
        </p>
      </div>

      {hasSessionToken && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3 py-2 text-xs text-[var(--status-warn-fg)]">
          <span className="min-w-0 font-sans">
            Активний сесійний токен (лише в памʼяті вкладки)
            {sessionAccount?.fullname ? ` · ${sessionAccount.fullname}` : ''}.
          </span>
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

      {hasSavedToken && !editing && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-border-glass bg-bg-surface px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] border border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-fg)]">
              <ShieldCheck size={15} strokeWidth={1.85} />
            </div>
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="font-sans text-xs font-semibold text-text-main sm:text-[13px]">
                Токен збережено в зашифрованому вигляді
              </span>
              {savedUpdatedAt && (
                <span className="font-mono text-[11px] text-text-dim tabular-nums">
                  Оновлено: {UPDATED_AT_FMT.format(new Date(savedUpdatedAt))}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={verifying}
              onClick={() => void handleVerifySaved()}
            >
              {verifying ? (
                <Loader2 size={12} strokeWidth={2} className="animate-spin" />
              ) : (
                <RefreshCw size={12} strokeWidth={1.75} />
              )}
              <span>Перевірити</span>
            </Button>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                setFeedback(null);
                setEditing(true);
              }}
            >
              Замінити
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="border-[var(--status-danger-border)] text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-bg)]"
              onClick={() => setConfirmDeleteOpen(true)}
            >
              <Trash2 size={12} strokeWidth={1.75} />
              <span>Видалити</span>
            </Button>
          </div>
        </div>
      )}

      {showForm && (
        <div className="grid min-w-0 grid-cols-1 items-stretch gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
          <form onSubmit={(e) => void handleSave(e)} className="flex min-w-0 flex-col gap-3.5">
            {!encryptionAvailable && (
              <div className="rounded-[8px] border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3 py-2 font-sans text-xs leading-relaxed text-[var(--status-warn-fg)]">
                Серверне шифрування токенів ще не налаштовано — довгострокове збереження вимкнене,
                але режим «Лише на цю сесію» працює повністю.
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="moodle-profile-token-input"
                className="font-sans text-xs font-medium text-text-muted"
              >
                Moodle Web Services token (<span className="font-mono">wstoken</span>)
              </label>
              <div className="relative flex w-full items-center">
                <Input
                  id="moodle-profile-token-input"
                  type={showToken ? 'text' : 'password'}
                  mono
                  autoComplete="off"
                  placeholder="32-символьний wstoken або moodlemobile://token=..."
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  className="w-full pr-9"
                />
                <button
                  type="button"
                  onClick={() => setShowToken((prev) => !prev)}
                  aria-label={showToken ? 'Сховати токен' : 'Показати токен'}
                  className="absolute right-2 flex h-6 w-6 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-text-dim transition-colors hover:text-text-main"
                >
                  {showToken ? (
                    <EyeOff size={14} strokeWidth={1.75} />
                  ) : (
                    <Eye size={14} strokeWidth={1.75} />
                  )}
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
            </div>

            <label className="flex w-full cursor-pointer items-start gap-2.5 rounded-[10px] border border-border-glass bg-bg-surface px-3.5 py-3 font-sans text-xs leading-relaxed text-text-muted">
              <input
                type="checkbox"
                checked={consentChecked}
                disabled={!encryptionAvailable}
                onChange={(e) => setConsentChecked(e.target.checked)}
                className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[var(--accent-color)]"
              />
              <span>
                Я розумію, що токен дає доступ до Moodle API від мого імені. Він зберігається в БД у
                зашифрованому вигляді, ключ шифрування зберігається окремо від бази даних, і я можу
                видалити токен тут в 1 клік або відкликати його в Moodle у будь-який момент.
              </span>
            </label>

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={pending || !encryptionAvailable || !consentChecked || !tokenInput.trim()}
              >
                {pending && <Loader2 size={12} strokeWidth={2} className="animate-spin" />}
                <span>Перевірити й зберегти</span>
              </Button>

              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={pending || !tokenInput.trim()}
                onClick={() => void handleUseSessionOnly()}
              >
                Лише на цю сесію
              </Button>

              {editing && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={pending}
                  onClick={() => {
                    setEditing(false);
                    setTokenInput('');
                    setConsentChecked(false);
                    setShowToken(false);
                  }}
                >
                  Скасувати
                </Button>
              )}
            </div>
          </form>

          <MoodleTokenHelp variant="panel" />
        </div>
      )}

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={
            feedback.type === 'success'
              ? 'flex items-start gap-2 rounded-[8px] border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-3 py-2 font-sans text-xs text-[var(--status-success-fg)]'
              : 'flex items-start gap-2 rounded-[8px] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 font-sans text-xs text-[var(--status-danger-fg)]'
          }
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 size={14} strokeWidth={1.75} className="mt-0.5 shrink-0" />
          ) : (
            <AlertCircle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0" />
          )}
          <span className="leading-relaxed">{feedback.text}</span>
        </div>
      )}

      <ConfirmModal
        open={confirmDeleteOpen}
        onOpenChange={setConfirmDeleteOpen}
        title="Видалити збережений токен Moodle?"
        description="Токен буде видалено з бази даних сервера. За потреби ти завжди зможеш підключити новий токен на сесію або зберегти його повторно."
        confirmLabel="Видалити"
        pending={deleting}
        onConfirm={handleConfirmDelete}
      />
    </GlassPanel>
  );
}
