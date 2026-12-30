import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  ExternalLink,
  ShieldCheck,
} from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/shared/lib/cn';
import { Badge, Button } from '@/shared/ui';
import { MOODLE_BASE_URL, MOODLE_LAUNCH_COMMAND } from './api';

export interface MoodleTokenHelpProps {
  /** 'panel' renders an always-visible card (used in the 2-column /profile layout); 'collapsible' renders a compact <details>. */
  variant?: 'panel' | 'collapsible';
  className?: string;
}

const STEPS = [
  { num: '01', label: 'Network' },
  { num: '02', label: 'Console' },
  { num: '03', label: 'Токен' },
] as const;

function KeyCap({ children }: { children: string }) {
  return (
    <kbd className="inline-flex items-center rounded-[4px] border border-border-glass bg-bg-panel-solid px-1.5 py-0.5 font-mono text-[10px] leading-none text-text-main shadow-none">
      {children}
    </kbd>
  );
}

function GuideBody() {
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(MOODLE_LAUNCH_COMMAND);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted browser contexts
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {/* Compact 3-step switcher */}
      <div
        role="tablist"
        aria-label="Кроки отримання wstoken"
        className="grid grid-cols-3 gap-1 rounded-[8px] border border-border-glass bg-bg-panel-solid p-1"
      >
        {STEPS.map((item, idx) => {
          const active = step === idx;
          return (
            <button
              key={item.num}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setStep(idx as 0 | 1 | 2)}
              className={cn(
                'inline-flex min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-[6px] border px-2 py-1.5 font-mono text-[10.5px] font-medium transition-colors',
                active
                  ? 'border-accent-border bg-accent-soft text-accent'
                  : 'border-transparent bg-transparent text-text-muted hover:bg-bg-surface-hover hover:text-text-main',
              )}
            >
              <span className={cn('tabular-nums', active ? 'text-accent' : 'text-text-dim')}>
                {item.num}
              </span>
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Fixed-min-height step body so the card never jumps */}
      <div className="flex min-h-[124px] min-w-0 flex-col justify-center gap-2.5">
        {step === 0 && (
          <>
            <div className="font-sans text-xs font-medium text-text-main">
              Відкрий Moodle і ввімкни збереження журналу запитів
            </div>
            <div className="flex flex-wrap items-center gap-1.5 font-sans text-[11px] leading-relaxed text-text-dim">
              <a
                href={`${MOODLE_BASE_URL}/my/`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-[5px] border border-border-glass bg-bg-panel-solid px-1.5 py-0.5 font-mono text-[10.5px] text-accent no-underline transition-colors hover:border-accent-border"
              >
                <span>teaching.kse.org.ua/my</span>
                <ExternalLink size={10} strokeWidth={2} className="shrink-0" />
              </a>
              <ArrowRight size={10} strokeWidth={1.75} className="shrink-0 text-text-dim" />
              <span className="inline-flex items-center gap-1">
                <KeyCap>Ctrl</KeyCap>
                <span>+</span>
                <KeyCap>Shift</KeyCap>
                <span>+</span>
                <KeyCap>I</KeyCap>
              </span>
              <ArrowRight size={10} strokeWidth={1.75} className="shrink-0 text-text-dim" />
              <span className="rounded-[5px] border border-border-subtle bg-bg-panel-solid px-1.5 py-0.5 font-mono text-[10px] text-text-main">
                Network
              </span>
              <ArrowRight size={10} strokeWidth={1.75} className="shrink-0 text-text-dim" />
              <span className="rounded-[5px] border border-border-subtle bg-bg-panel-solid px-1.5 py-0.5 font-mono text-[10px] text-text-main">
                Preserve log
              </span>
            </div>
            <p className="m-0 font-sans text-[11px] leading-relaxed text-text-dim">
              У деяких браузерах перемикач називається{' '}
              <span className="font-mono text-text-muted">Keep logs</span> або{' '}
              <span className="font-mono text-text-muted">Persist logs</span>. Токен мобільного
              додатку працює з 2FA (Personal access token із Moodle 5.3 ще не підтримує завдання).
            </p>
          </>
        )}

        {step === 1 && (
          <>
            <div className="font-sans text-xs font-medium text-text-main">
              Виконай команду у вкладці <span className="font-mono text-[11px]">Console</span>
            </div>
            <div className="overflow-hidden rounded-[8px] border border-border-glass bg-bg-panel-solid">
              <div className="flex h-7 items-center justify-between border-b border-border-subtle bg-bg-surface/60 px-2.5">
                <span className="font-mono text-[10px] text-text-dim">Console</span>
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="inline-flex h-5 cursor-pointer items-center gap-1 rounded-[4px] border border-border-subtle bg-bg-panel-solid px-1.5 font-mono text-[10px] text-text-muted transition-colors hover:border-border-glass-hover hover:text-text-main"
                >
                  {copied ? (
                    <>
                      <Check
                        size={10}
                        strokeWidth={2.25}
                        className="text-[var(--status-success-fg)]"
                      />
                      <span className="text-[var(--status-success-fg)]">Скопійовано</span>
                    </>
                  ) : (
                    <>
                      <Copy size={10} strokeWidth={1.75} />
                      <span>Копіювати</span>
                    </>
                  )}
                </button>
              </div>
              <code className="block break-all px-2.5 py-2 font-mono text-[10.5px] leading-relaxed text-text-main">
                {MOODLE_LAUNCH_COMMAND}
              </code>
            </div>
            <p className="m-0 font-sans text-[11px] leading-relaxed text-text-dim">
              Після виконання браузер спробує відкрити додаток — ігноруй це, потрібний запит уже
              збережеться у <span className="font-mono text-text-muted">Network</span>.
            </p>
          </>
        )}

        {step === 2 && (
          <>
            <div className="font-sans text-xs font-medium text-text-main">
              Скопіюй рядок <span className="font-mono text-[11px]">location</span> із відповіді{' '}
              <span className="font-mono text-[11px]">launch.php</span>
            </div>
            <div
              aria-hidden="true"
              className="flex flex-col gap-1.5 rounded-[8px] border border-border-glass bg-bg-panel-solid px-2.5 py-2"
            >
              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-text-dim">
                <span className="text-text-muted">launch.php</span>
                <span className="rounded-[4px] border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-1 py-0 text-[9.5px] font-semibold text-[var(--status-warn-fg)] tabular-nums">
                  302
                </span>
                <ArrowRight size={9} strokeWidth={1.75} />
                <span>Response Headers</span>
              </div>
              <div className="flex min-w-0 items-center gap-1.5 rounded-[5px] border border-accent-border/60 bg-accent-soft/60 px-2 py-1 font-mono text-[10.5px]">
                <span className="shrink-0 text-text-muted">location:</span>
                <span className="truncate font-medium text-accent">
                  moodlemobile://token=eyJ...
                </span>
              </div>
            </div>
            <div className="flex items-start gap-1.5 font-sans text-[11px] leading-relaxed text-text-dim">
              <ShieldCheck
                size={13}
                strokeWidth={1.75}
                className="mt-0.5 shrink-0 text-[var(--status-success-fg)]"
              />
              <span>
                Встав увесь рядок або просто Base64 — браузер локально витягне лише 32-символьний{' '}
                <span className="font-mono text-text-main">wstoken</span> (без{' '}
                <span className="font-mono text-text-muted">privatetoken</span>).
              </span>
            </div>
          </>
        )}
      </div>

      {/* Slim prev/next footer */}
      <div className="flex items-center justify-between gap-2 border-t border-border-subtle pt-2.5">
        <span className="font-mono text-[10.5px] text-text-dim tabular-nums">
          Крок {step + 1} з {STEPS.length}
        </span>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-[11px]"
            disabled={step === 0}
            onClick={() => setStep((prev) => Math.max(0, prev - 1) as 0 | 1 | 2)}
          >
            <ArrowLeft size={11} strokeWidth={1.75} />
            <span>Назад</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="h-6 px-2.5 text-[11px]"
            disabled={step === 2}
            onClick={() => setStep((prev) => Math.min(2, prev + 1) as 0 | 1 | 2)}
          >
            <span>Далі</span>
            <ArrowRight size={11} strokeWidth={1.75} />
          </Button>
        </div>
      </div>
    </div>
  );
}

export function MoodleTokenHelp({ variant = 'collapsible', className }: MoodleTokenHelpProps) {
  if (variant === 'panel') {
    return (
      <aside
        className={cn(
          'flex min-w-0 flex-col gap-3 rounded-[10px] border border-border-glass bg-bg-surface p-3.5',
          className,
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-2">
          <span className="font-mono text-[10.5px] font-semibold tracking-wider text-text-dim uppercase">
            Як отримати wstoken
          </span>
          <Badge variant="default" className="font-mono text-[10px]">
            Працює з 2FA
          </Badge>
        </div>
        <GuideBody />
      </aside>
    );
  }

  return (
    <details
      className={cn(
        'mt-1 min-w-0 rounded-[8px] border border-border-glass bg-bg-surface px-3 py-2 text-xs',
        className,
      )}
    >
      <summary className="cursor-pointer select-none font-sans text-[11px] font-medium text-text-muted hover:text-text-main">
        Як отримати <span className="font-mono">wstoken</span> у KSE Moodle (працює з 2FA)?
      </summary>
      <div className="mt-3 border-t border-border-subtle pt-3">
        <GuideBody />
      </div>
    </details>
  );
}
