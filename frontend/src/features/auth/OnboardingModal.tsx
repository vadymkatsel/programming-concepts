import { ArrowLeft, ArrowRight, Calendar, EyeOff, RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { cn } from '@/shared/lib/cn';
import { Badge, Button, Modal } from '@/shared/ui';

export const ONBOARDING_STORAGE_KEY = 'pc_onboarding_v1_seen';

export function hasSeenOnboarding(): boolean {
  try {
    return localStorage.getItem(ONBOARDING_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markOnboardingSeen(): void {
  try {
    localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');
  } catch {
    // Ignore storage errors (private mode / quota)
  }
}

export interface OnboardingModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groupName?: string | null;
}

const TOTAL_STEPS = 3;

interface StepContentProps {
  groupName?: string | null;
}

function StepOneTickets({ groupName }: StepContentProps) {
  return (
    <div className="flex flex-col gap-4">
      {/* Mini ticket stack schematic */}
      <div
        aria-hidden="true"
        className="flex flex-col gap-2 rounded-[10px] border border-border-glass bg-bg-surface p-3.5"
      >
        <div className="flex items-center justify-between gap-2 pb-1">
          <span className="font-sans text-[11px] font-medium text-text-dim">
            Обрані роботи · 2 тікети
          </span>
          <span className="font-mono text-[10.5px] text-text-dim tabular-nums">~15 хв / шт</span>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-[8px] border border-accent-border bg-accent-soft px-3 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="shrink-0 font-mono text-xs font-bold text-accent tabular-nums">
              #04
            </span>
            <span className="truncate font-sans text-xs font-medium text-text-main">
              Практична №3 · Цикли
            </span>
          </div>
          <span className="shrink-0 font-mono text-[11px] text-text-muted tabular-nums">
            ~14:45
          </span>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-[8px] border border-border-glass bg-bg-panel-solid px-3 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="shrink-0 font-mono text-xs font-semibold text-text-muted tabular-nums">
              #05
            </span>
            <span className="truncate font-sans text-xs font-medium text-text-main">
              Практична №4 · Списки
            </span>
          </div>
          <span className="shrink-0 font-mono text-[11px] text-text-dim tabular-nums">~15:00</span>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <h3 className="m-0 font-sans text-[15px] font-semibold tracking-[-0.01em] text-text-main">
          1 робота = 1 тікет у черзі
        </h3>
        <p className="m-0 font-sans text-[13px] leading-relaxed text-text-muted">
          Кожна практична отримує окреме місце в черзі
          {groupName ? (
            <>
              {' '}
              твоєї групи{' '}
              <span className="font-mono text-xs font-medium text-text-main">{groupName}</span>
            </>
          ) : null}{' '}
          із автоматичним розрахунком орієнтовного часу. Можеш обрати одразу кілька робіт — система
          закріпить найближчі вільні слоти в одному записі.
        </p>
      </div>
    </div>
  );
}

function StepTwoPrivacy() {
  const slots = [
    { pos: '#01', label: 'Зайнято', state: 'hidden' as const },
    { pos: '#02', label: 'Скасовано', state: 'cancelled' as const },
    { pos: '#03', label: 'Твій тікет · Практична №4', state: 'mine' as const },
    { pos: '#04', label: 'Зайнято', state: 'hidden' as const },
  ];

  return (
    <div className="flex flex-col gap-4">
      {/* Mini queue lottery schematic */}
      <div
        aria-hidden="true"
        className="flex flex-col divide-y divide-border-subtle rounded-[10px] border border-border-glass bg-bg-surface px-3.5 py-1.5"
      >
        {slots.map((slot) => (
          <div key={slot.pos} className="flex items-center justify-between gap-3 py-2 text-xs">
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                className={cn(
                  'w-7 shrink-0 font-mono text-[11px] font-semibold tabular-nums',
                  slot.state === 'mine' ? 'text-accent' : 'text-text-dim',
                )}
              >
                {slot.pos}
              </span>
              {slot.state === 'hidden' && (
                <div className="flex items-center gap-1.5 text-text-dim">
                  <EyeOff size={12} strokeWidth={1.75} />
                  <span className="font-sans text-[11.5px]">Приховано</span>
                </div>
              )}
              {slot.state === 'cancelled' && (
                <span className="font-sans text-[11.5px] text-text-dim line-through">
                  Звільнено (без зсуву)
                </span>
              )}
              {slot.state === 'mine' && (
                <span className="truncate font-sans font-medium text-text-main">{slot.label}</span>
              )}
            </div>
            {slot.state === 'mine' ? (
              <Badge variant="accent" className="shrink-0 px-1.5 py-0.5 text-[10px]">
                Ти
              </Badge>
            ) : (
              <span className="h-1.5 w-10 shrink-0 rounded-full bg-bg-surface-hover" />
            )}
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-1.5">
        <h3 className="m-0 font-sans text-[15px] font-semibold tracking-[-0.01em] text-text-main">
          Приватна черга без зсувів
        </h3>
        <p className="m-0 font-sans text-[13px] leading-relaxed text-text-muted">
          Ти бачиш лише кількість вільних місць і власні тікети — чужі імена та конкретні номери
          приховані. Якщо хтось скасує запис, решта позицій не зміщується, тож твій час лишається
          стабільним.
        </p>
      </div>
    </div>
  );
}

function StepThreeCalendar() {
  return (
    <div className="flex flex-col gap-4">
      {/* Mini status & calendar schematic */}
      <div
        aria-hidden="true"
        className="flex flex-col gap-3 rounded-[10px] border border-border-glass bg-bg-surface p-3.5"
      >
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="info">Активний</Badge>
          <span className="font-mono text-[11px] text-text-dim">→</span>
          <Badge variant="success">Здано</Badge>
          <span className="font-sans text-[11px] text-text-dim">або</span>
          <Badge variant="danger">Не здано</Badge>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-border-subtle pt-3">
          <div className="flex min-w-0 items-center gap-2 text-xs text-text-muted">
            <RotateCcw size={13} strokeWidth={1.75} className="shrink-0 text-text-dim" />
            <span className="font-sans">При «Не здано» перезапис відкривається одразу</span>
          </div>
          <div className="inline-flex shrink-0 items-center gap-1.5 rounded-[6px] border border-border-glass bg-bg-panel-solid px-2.5 py-1 font-mono text-[10.5px] font-medium text-text-main">
            <Calendar size={11} strokeWidth={1.75} className="text-accent" />
            <span>Google / .ics</span>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <h3 className="m-0 font-sans text-[15px] font-semibold tracking-[-0.01em] text-text-main">
          Календар і перезапис без зайвого стресу
        </h3>
        <p className="m-0 font-sans text-[13px] leading-relaxed text-text-muted">
          Свій слот можна в 1 клік додати в Google Calendar або завантажити як{' '}
          <span className="font-mono text-xs text-text-main">.ics</span>. Поки робота активна чи
          здана, дубль заблокований — а якщо потрібно перездати, запис на нову сесію відкриється
          автоматично.
        </p>
      </div>
    </div>
  );
}

export function OnboardingModal({ open, onOpenChange, groupName }: OnboardingModalProps) {
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (open) setStep(0);
  }, [open]);

  const finishAndClose = () => {
    markOnboardingSeen();
    onOpenChange(false);
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'ArrowRight') {
        setStep((prev) => Math.min(prev + 1, TOTAL_STEPS - 1));
      } else if (e.key === 'ArrowLeft') {
        setStep((prev) => Math.max(prev - 1, 0));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const stepLabel = `0${step + 1} / 0${TOTAL_STEPS}`;

  return (
    <Modal
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) markOnboardingSeen();
        onOpenChange(nextOpen);
      }}
      title="Як працюють захисти"
      description="Короткий гайд на 3 кроки — завжди доступний у розділі «Захист» та профілі"
      className="max-w-[540px]"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <fieldset
              className="m-0 flex items-center gap-1.5 border-0 p-0"
              aria-label="Кроки гайду"
            >
              {[0, 1, 2].map((idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-label={`Крок ${idx + 1}`}
                  aria-current={step === idx ? 'step' : undefined}
                  onClick={() => setStep(idx)}
                  className={cn(
                    'h-1.5 cursor-pointer rounded-full border-0 p-0 transition-all',
                    step === idx ? 'w-5 bg-accent' : 'w-2 bg-border-glass-hover hover:bg-text-dim',
                  )}
                />
              ))}
            </fieldset>
            <span className="font-mono text-[11px] text-text-dim tabular-nums">{stepLabel}</span>
            {step < TOTAL_STEPS - 1 && (
              <Button variant="ghost" size="sm" onClick={finishAndClose}>
                Пропустити
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {step > 0 && (
              <Button variant="secondary" size="sm" onClick={() => setStep((s) => s - 1)}>
                <ArrowLeft size={12} strokeWidth={1.75} />
                <span>Назад</span>
              </Button>
            )}
            {step < TOTAL_STEPS - 1 ? (
              <Button variant="primary" size="sm" onClick={() => setStep((s) => s + 1)}>
                <span>Далі</span>
                <ArrowRight size={12} strokeWidth={2} />
              </Button>
            ) : (
              <Button variant="primary" size="sm" onClick={finishAndClose}>
                Зрозуміло
              </Button>
            )}
          </div>
        </div>
      }
    >
      {step === 0 && <StepOneTickets groupName={groupName} />}
      {step === 1 && <StepTwoPrivacy />}
      {step === 2 && <StepThreeCalendar />}
    </Modal>
  );
}
