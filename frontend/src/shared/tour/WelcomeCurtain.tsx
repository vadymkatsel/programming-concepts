import { ArrowRight } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/shared/lib/cn';
import styles from './WelcomeCurtain.module.css';

const EXIT_DURATION_MS = 300;

export interface WelcomeCurtainProps {
  open: boolean;
  eyebrow?: string;
  title: string;
  subtitle?: string;
  logo?: ReactNode;
  primaryLabel: string;
  secondaryLabel: string;
  onPrimary: () => void;
  onSecondary: () => void;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function WelcomeCurtain({
  open,
  eyebrow,
  title,
  subtitle,
  logo,
  primaryLabel,
  secondaryLabel,
  onPrimary,
  onSecondary,
}: WelcomeCurtainProps) {
  const titleId = useId();
  const subtitleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const exitTimerRef = useRef<number | null>(null);
  const closingRef = useRef(false);
  const [closing, setClosing] = useState(false);

  const onPrimaryRef = useRef(onPrimary);
  onPrimaryRef.current = onPrimary;
  const onSecondaryRef = useRef(onSecondary);
  onSecondaryRef.current = onSecondary;

  const clearExitTimer = useCallback(() => {
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
  }, []);

  const triggerClose = useCallback(
    (action: 'primary' | 'secondary') => {
      if (closingRef.current) return;
      closingRef.current = true;
      clearExitTimer();

      const invoke = () => {
        if (action === 'primary') {
          onPrimaryRef.current();
        } else {
          onSecondaryRef.current();
        }
      };

      if (prefersReducedMotion()) {
        invoke();
        return;
      }

      setClosing(true);
      exitTimerRef.current = window.setTimeout(() => {
        exitTimerRef.current = null;
        invoke();
      }, EXIT_DURATION_MS);
    },
    [clearExitTimer],
  );

  // Reset closing state and cancel pending timer whenever `open` transitions (including HMR/re-open).
  useEffect(() => {
    clearExitTimer();
    closingRef.current = false;
    setClosing(false);
    return clearExitTimer;
  }, [open, clearExitTimer]);

  // Capture focus on open, focus primary CTA, and restore focus on close.
  useEffect(() => {
    if (!open) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const focusTimer = window.setTimeout(() => {
      const primaryBtn = dialogRef.current?.querySelector<HTMLButtonElement>(
        '[data-welcome-primary]',
      );
      if (primaryBtn) {
        primaryBtn.focus({ preventScroll: true });
      } else {
        dialogRef.current?.focus({ preventScroll: true });
      }
    }, 0);

    return () => {
      window.clearTimeout(focusTimer);
      const prev = previousFocusRef.current;
      if (prev?.isConnected) {
        prev.focus({ preventScroll: true });
      }
    };
  }, [open]);

  // Accessible keyboard handling: Tab/Shift+Tab focus trap + Escape triggers exit -> onSecondary.
  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === 'Esc' || event.code === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        triggerClose('secondary');
        return;
      }

      if (event.key !== 'Tab') return;
      const dialog = dialogRef.current;
      if (!dialog) return;

      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.getClientRects().length > 0);

      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus({ preventScroll: true });
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (event.shiftKey) {
        if (!active || active === first || !dialog.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !dialog.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    return () => document.removeEventListener('keydown', handleKeyDown, true);
  }, [open, triggerClose]);

  if (!open || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div
      data-print-hide="true"
      data-closing={closing ? 'true' : undefined}
      className={styles.root}
    >
      {/* Frosted monochrome veil over the live app */}
      <div
        aria-hidden="true"
        onClick={() => triggerClose('secondary')}
        className={styles.veil}
      />

      {/* Planetary horizon arc & atmospheric accent bloom */}
      <div aria-hidden="true" className={styles.horizonLayer}>
        <div className={styles.horizonGlow} />
        <div className={styles.horizonDisc} />
      </div>

      {/* Borderless centered editorial stage */}
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitle ? subtitleId : undefined}
        className={cn(styles.stage, 'focus:outline-none')}
      >
        <div className={cn(styles.reveal, styles.delayLogo, 'flex flex-col items-center gap-3')}>
          {logo && <span className="inline-flex shrink-0 items-center">{logo}</span>}
          {eyebrow && (
            <span className="font-mono text-[10.5px] font-medium tracking-[0.14em] text-text-muted uppercase">
              {eyebrow}
            </span>
          )}
        </div>

        <div className={cn(styles.reveal, styles.delayCopy, 'mt-5 flex flex-col items-center gap-3')}>
          <h2
            id={titleId}
            className="m-0 font-sans text-[clamp(1.65rem,3.2vw,2.35rem)] leading-[1.14] font-semibold tracking-[-0.025em] text-text-main"
          >
            {title}
          </h2>
          {subtitle && (
            <p
              id={subtitleId}
              className="m-0 max-w-[44ch] font-sans text-[0.95rem] leading-relaxed text-text-muted"
            >
              {subtitle}
            </p>
          )}
        </div>

        <div
          className={cn(
            styles.reveal,
            styles.delayActions,
            'mt-6 flex flex-col items-center gap-2.5 sm:mt-8 sm:flex-row sm:gap-3',
          )}
        >
          <button
            type="button"
            data-welcome-primary="true"
            onClick={() => triggerClose('primary')}
            className="group inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-[8px] border border-border-glass-hover bg-bg-panel-solid/95 px-5 font-sans text-[13.5px] font-medium text-text-main transition-colors hover:border-accent-border hover:bg-accent-soft hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-border"
          >
            <span>{primaryLabel}</span>
            <ArrowRight
              size={14}
              strokeWidth={1.75}
              aria-hidden="true"
              className="transition-transform duration-200 group-hover:translate-x-0.5"
            />
          </button>

          <button
            type="button"
            onClick={() => triggerClose('secondary')}
            className="inline-flex h-10 cursor-pointer items-center justify-center rounded-[8px] border-0 bg-transparent px-4 font-sans text-[13.5px] font-medium text-text-muted transition-colors hover:text-text-main focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-border"
          >
            {secondaryLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
