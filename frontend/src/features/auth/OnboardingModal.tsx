import { ArrowLeft, ArrowRight, CalendarPlus, Clock, Download, EyeOff, LogOut } from 'lucide-react';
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
  const previewTickets = [
    { pos: '#1', title: 'Assignment 1', time: '~15:00' },
    { pos: '#2', title: 'Assignment 2', time: '~15:10' },
  ];

  return (
    <div className="flex flex-col gap-4">
      {/* Mini booking & ticket stack schematic */}
      <div
        aria-hidden="true"
        className="flex flex-col gap-2 rounded-[10px] border border-border-glass bg-bg-surface p-3.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
          <Badge variant="success" className="font-mono tabular-nums">
            Вільно 8 / 10
          </Badge>
          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-text-dim tabular-nums">
            <Clock size={11} strokeWidth={1.75} className="shrink-0" />
            <span>~10 хв/слот</span>
          </span>
        </div>

        {previewTickets.map((ticket) => (
          <div
            key={ticket.pos}
            className="flex min-w-0 items-center justify-between gap-2.5 rounded-[8px] border border-border-glass bg-bg-panel-solid px-3 py-2"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="inline-flex h-6 shrink-0 items-center justify-center rounded-[6px] border border-accent-border bg-accent-soft px-2 font-mono text-[11px] font-bold leading-none text-accent tabular-nums">
                {ticket.pos}
              </span>
              <span className="truncate font-sans text-xs font-medium text-text-main">
                {ticket.title}
              </span>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] text-text-muted tabular-nums">
              <Clock size={11} strokeWidth={1.75} className="shrink-0 text-text-dim" />
              <span>{ticket.time}</span>
            </span>
          </div>
        ))}

        <div className="flex flex-wrap items-center gap-1.5 border-t border-border-subtle pt-2.5">
          <span className="inline-flex items-center gap-1 rounded-[6px] border border-border-glass bg-bg-panel-solid px-2 py-1 font-mono text-[10.5px] font-medium text-text-main">
            <CalendarPlus size={11} strokeWidth={1.75} className="shrink-0 text-text-muted" />
            <span>Google Calendar</span>
          </span>
          <span className="inline-flex items-center gap-1 rounded-[6px] border border-border-glass bg-bg-panel-solid px-2 py-1 font-mono text-[10.5px] font-medium text-text-main">
            <Download size={11} strokeWidth={1.75} className="shrink-0 text-text-muted" />
            <span>.ics</span>
          </span>
          <span className="inline-flex items-center gap-1 rounded-[6px] border border-[var(--status-danger-border)] bg-bg-panel-solid px-2 py-1 font-mono text-[10.5px] font-medium text-[var(--status-danger-fg)] sm:ml-auto">
            <LogOut size={11} strokeWidth={1.75} className="shrink-0" />
            <span>Вийти з черги</span>
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <h3 className="m-0 font-sans text-[15px] font-semibold tracking-[-0.01em] text-text-main">
          Запис у чергу: 1 робота = 1 слот
        </h3>
        <p className="m-0 font-sans text-[13px] leading-relaxed text-text-muted">
          Обирай відкриту сесію своєї групи
          {groupName ? (
            <>
              {' '}
              <span className="font-mono text-xs font-medium text-text-main">{groupName}</span>
            </>
          ) : null}{' '}
          та позначай потрібні роботи. Кожна робота отримує окремий номер у черзі з орієнтовним
          часом захисту — запис одразу можна додати в Google Calendar або{' '}
          <span className="font-mono text-xs text-text-main">.ics</span>.
        </p>
      </div>
    </div>
  );
}

function StepTwoPrivacy() {
  const slots = [
    { pos: '#1', label: 'Приховано', state: 'hidden' as const },
    { pos: '#2', label: 'Звільнено без зсуву', state: 'cancelled' as const },
    { pos: '#3', label: 'Assignment 1', state: 'mine' as const },
    { pos: '#4', label: 'Приховано', state: 'hidden' as const },
  ];

  return (
    <div className="flex flex-col gap-4">
      {/* Mini queue lottery schematic */}
      <div
        aria-hidden="true"
        className="flex flex-col divide-y divide-border-subtle rounded-[10px] border border-border-glass bg-bg-surface px-3.5 py-1.5"
      >
        {slots.map((slot) => (
          <div
            key={slot.pos}
            className="flex min-w-0 items-center justify-between gap-3 py-2 text-xs"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                className={cn(
                  'w-6 shrink-0 font-mono text-[11px] font-semibold tabular-nums',
                  slot.state === 'mine' ? 'text-accent' : 'text-text-dim',
                )}
              >
                {slot.pos}
              </span>
              {slot.state === 'hidden' && (
                <div className="flex items-center gap-1.5 text-text-dim">
                  <EyeOff size={12} strokeWidth={1.75} className="shrink-0" />
                  <span className="font-sans text-[11.5px]">{slot.label}</span>
                </div>
              )}
              {slot.state === 'cancelled' && (
                <span className="font-sans text-[11.5px] text-text-dim line-through">
                  {slot.label}
                </span>
              )}
              {slot.state === 'mine' && (
                <span className="truncate font-sans font-medium text-text-main">{slot.label}</span>
              )}
            </div>
            {slot.state === 'mine' ? (
              <Badge variant="accent" className="shrink-0 px-1.5 py-0.5 text-[10px]">
                Твій слот
              </Badge>
            ) : (
              <span className="h-1.5 w-10 shrink-0 rounded-full bg-bg-surface-hover" />
            )}
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-1.5">
        <h3 className="m-0 font-sans text-[15px] font-semibold tracking-[-0.01em] text-text-main">
          Приватна черга і правила виходу
        </h3>
        <p className="m-0 font-sans text-[13px] leading-relaxed text-text-muted">
          Ти бачиш лише кількість вільних місць і власні активні записи — чужі імена приховані.
          Самостійно вийти з черги можна до початку сесії: сусідні номери не зсуваються, а після
          старту пари зміни вносить викладач.
        </p>
      </div>
    </div>
  );
}

function StepThreeProgress() {
  const rows = [
    { title: 'Assignment 1', label: 'Захищено', variant: 'success' as const, grade: '12 / 12' },
    { title: 'Assignment 2', label: 'У черзі', variant: 'accent' as const, grade: '— / 10' },
    { title: 'Assignment 3', label: 'Не здано', variant: 'default' as const, grade: '— / 8' },
  ];

  return (
    <div className="flex flex-col gap-4">
      {/* Mini assignments progress schematic */}
      <div aria-hidden="true" className="flex flex-col gap-2.5">
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-bg-surface">
          <div className="h-full w-1/3 rounded-full bg-accent" />
        </div>

        <div className="overflow-hidden rounded-[10px] border border-border-glass bg-bg-panel-solid">
          <div className="grid grid-cols-3 divide-x divide-border-subtle border-b border-border-subtle bg-bg-surface/60">
            <div className="flex min-w-0 flex-col gap-0.5 px-3 py-2">
              <span className="font-sans text-[10.5px] text-text-dim">Захищено</span>
              <span className="font-mono text-xs font-semibold tabular-nums text-text-main">
                1 / 3
              </span>
            </div>
            <div className="flex min-w-0 flex-col gap-0.5 px-3 py-2">
              <span className="font-sans text-[10.5px] text-text-dim">У черзі</span>
              <span className="font-mono text-xs font-semibold tabular-nums text-accent">1</span>
            </div>
            <div className="flex min-w-0 flex-col gap-0.5 px-3 py-2">
              <span className="font-sans text-[10.5px] text-text-dim">Бали</span>
              <span className="font-mono text-xs font-semibold tabular-nums text-text-main">
                12 / 30
              </span>
            </div>
          </div>

          <div className="divide-y divide-border-subtle">
            {rows.map((row) => (
              <div
                key={row.title}
                className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-3 py-2"
              >
                <span className="min-w-0 truncate font-sans text-xs font-medium text-text-main">
                  {row.title}
                </span>
                <div className="flex shrink-0 items-center gap-2.5">
                  <Badge variant={row.variant} className="px-1.5 py-0.5 text-[10px]">
                    {row.label}
                  </Badge>
                  <span className="w-12 text-right font-mono text-[11px] tabular-nums text-text-muted">
                    {row.grade}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <h3 className="m-0 font-sans text-[15px] font-semibold tracking-[-0.01em] text-text-main">
          Прогрес і оцінки робіт
        </h3>
        <p className="m-0 font-sans text-[13px] leading-relaxed text-text-muted">
          Актуальні статуси й оцінки по всіх роботах курсу зібрані в блоці «Прогрес робіт», а стисле
          зведення є у профілі. Захищені записи автоматично переходять в «Історію захистів».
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
      description="Короткий гайд на 3 кроки — завжди доступний у розділі «Захист»"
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
      {step === 2 && <StepThreeProgress />}
    </Modal>
  );
}
