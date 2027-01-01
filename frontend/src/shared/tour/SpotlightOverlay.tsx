import { X } from 'lucide-react';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import {
  computePopoverPosition,
  findTourTargetElement,
  type PopoverPosition,
  type RectLike,
} from './engine';
import styles from './SpotlightOverlay.module.css';
import type { TourStep } from './types';

export type SpotlightStep = Pick<
  TourStep<never>,
  'id' | 'target' | 'title' | 'body' | 'placement' | 'padding'
>;

export interface SpotlightOverlayProps {
  tourLabel: string;
  steps: readonly SpotlightStep[];
  activeIndex: number;
  onStepChange: (nextIndex: number) => void;
  onClose: (markSeen?: boolean) => void;
}

const DEFAULT_PADDING = 6;
const HIGHLIGHT_RADIUS = 10;

interface CutoutState extends RectLike {
  radius: number;
}

function formatStepNumber(value: number): string {
  return String(value).padStart(2, '0');
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

function getPrefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function SpotlightOverlay({
  tourLabel,
  steps,
  activeIndex,
  onStepChange,
  onClose,
}: SpotlightOverlayProps) {
  const maskId = useId();
  const titleId = useId();
  const bodyId = useId();

  const overlayRootRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const targetElRef = useRef<HTMLElement | null>(null);
  const rafRef = useRef<number | null>(null);

  const [reducedMotion, setReducedMotion] = useState(getPrefersReducedMotion);
  const [cutout, setCutout] = useState<CutoutState | null>(null);
  const [popoverPos, setPopoverPos] = useState<PopoverPosition | null>(null);
  const [canGlide, setCanGlide] = useState(false);
  const [viewport, setViewport] = useState({
    width: typeof document !== 'undefined' ? document.documentElement.clientWidth : 1280,
    height: typeof document !== 'undefined' ? document.documentElement.clientHeight : 720,
  });

  const step = steps[activeIndex] ?? null;
  const totalSteps = steps.length;
  const isFirst = activeIndex <= 0;
  const isLast = activeIndex >= totalSteps - 1;

  // Keep reduced motion flag synchronized with OS preference.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handleChange = (event: MediaQueryListEvent) => setReducedMotion(event.matches);
    setReducedMotion(mql.matches);
    mql.addEventListener('change', handleChange);
    return () => mql.removeEventListener('change', handleChange);
  }, []);

  // Capture focus on open and restore cleanly on unmount.
  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusTimer = window.setTimeout(() => {
      const primaryBtn = popoverRef.current?.querySelector<HTMLButtonElement>('[data-tour-primary]');
      primaryBtn?.focus({ preventScroll: true });
    }, 0);
    return () => {
      window.clearTimeout(focusTimer);
      const prev = previousFocusRef.current;
      if (prev?.isConnected) {
        prev.focus({ preventScroll: true });
      }
    };
  }, []);

  // Fallback to next available step or close cleanly if active target vanishes.
  const handleMissingTarget = useCallback(() => {
    for (let i = activeIndex + 1; i < steps.length; i++) {
      if (findTourTargetElement(steps[i].target)) {
        onStepChange(i);
        return;
      }
    }
    for (let i = activeIndex - 1; i >= 0; i--) {
      if (findTourTargetElement(steps[i].target)) {
        onStepChange(i);
        return;
      }
    }
    onClose(false);
  }, [activeIndex, steps, onStepChange, onClose]);

  const measure = useCallback(() => {
    if (!step) return;
    const targetEl = findTourTargetElement(step.target);
    if (!targetEl) {
      targetElRef.current = null;
      handleMissingTarget();
      return;
    }
    targetElRef.current = targetEl;

    const rawRect = targetEl.getBoundingClientRect();
    const pad = step.padding ?? DEFAULT_PADDING;
    const vpWidth = document.documentElement.clientWidth;
    const vpHeight = document.documentElement.clientHeight;

    let radiusEl: HTMLElement = targetEl;
    let radiusStr = window.getComputedStyle(targetEl).borderTopLeftRadius;
    let rawRadius = Number.parseFloat(radiusStr) || 0;
    if (
      rawRadius === 0 &&
      targetEl.children.length === 1 &&
      targetEl.firstElementChild instanceof HTMLElement
    ) {
      radiusEl = targetEl.firstElementChild;
      radiusStr = window.getComputedStyle(radiusEl).borderTopLeftRadius;
      rawRadius = Number.parseFloat(radiusStr) || 0;
    }
    const maxHalf = Math.min(rawRect.width, rawRect.height) / 2 + pad;
    const elMinHalf = Math.min(rawRect.width, rawRect.height) / 2;
    const isCircularOrPill = radiusStr.trim().endsWith('%') || rawRadius >= elMinHalf - 0.5;
    const highlightRadius =
      rawRadius > 0
        ? isCircularOrPill
          ? Math.round(maxHalf)
          : Math.min(Math.round(rawRadius + pad), Math.round(maxHalf), 22)
        : Math.min(HIGHLIGHT_RADIUS + pad, Math.round(maxHalf), 16);

    const nextCutout: CutoutState = {
      top: rawRect.top - pad,
      left: rawRect.left - pad,
      right: rawRect.right + pad,
      bottom: rawRect.bottom + pad,
      width: rawRect.width + pad * 2,
      height: rawRect.height + pad * 2,
      radius: highlightRadius,
    };

    setViewport((prev) =>
      prev.width === vpWidth && prev.height === vpHeight
        ? prev
        : { width: vpWidth, height: vpHeight },
    );
    setCutout((prev) =>
      prev &&
      Math.abs(prev.top - nextCutout.top) < 0.5 &&
      Math.abs(prev.left - nextCutout.left) < 0.5 &&
      Math.abs(prev.width - nextCutout.width) < 0.5 &&
      Math.abs(prev.height - nextCutout.height) < 0.5 &&
      prev.radius === nextCutout.radius
        ? prev
        : nextCutout,
    );

    const popoverEl = popoverRef.current;
    const popoverSize = popoverEl
      ? { width: popoverEl.offsetWidth || 340, height: popoverEl.offsetHeight || 190 }
      : { width: Math.min(360, vpWidth - 24), height: 190 };

    const nextPos = computePopoverPosition(
      nextCutout,
      popoverSize,
      { width: vpWidth, height: vpHeight },
      step.placement ?? 'auto',
    );
    setPopoverPos((prev) =>
      prev &&
      prev.top === nextPos.top &&
      prev.left === nextPos.left &&
      prev.placement === nextPos.placement
        ? prev
        : nextPos,
    );
  }, [step, handleMissingTarget]);

  const scheduleMeasure = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      measure();
    });
  }, [measure]);

  // Scroll the newly active target into view ONCE per step change (never inside scroll listeners).
  useEffect(() => {
    if (!step) return;
    const targetEl = findTourTargetElement(step.target);
    if (!targetEl) {
      handleMissingTarget();
      return;
    }
    targetElRef.current = targetEl;
    targetEl.scrollIntoView({
      behavior: reducedMotion ? 'auto' : 'smooth',
      block: 'center',
      inline: 'nearest',
    });
    scheduleMeasure();
  }, [step, reducedMotion, handleMissingTarget, scheduleMeasure]);

  // Immediate layout measurement when step changes or mounts.
  useLayoutEffect(() => {
    measure();
  }, [measure]);

  // Track geometry changes via ResizeObserver, rAF-throttled scroll/resize, and MutationObserver.
  useEffect(() => {
    if (!step) return;

    const handleScroll = () => scheduleMeasure();
    const handleResize = () => scheduleMeasure();

    window.addEventListener('scroll', handleScroll, { capture: true, passive: true });
    window.addEventListener('resize', handleResize, { passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => scheduleMeasure());
      resizeObserver.observe(document.body);
      if (targetElRef.current) {
        resizeObserver.observe(targetElRef.current);
      }
      if (popoverRef.current) {
        resizeObserver.observe(popoverRef.current);
      }
    }

    let mutationObserver: MutationObserver | null = null;
    if (typeof MutationObserver !== 'undefined') {
      mutationObserver = new MutationObserver((records) => {
        const root = overlayRootRef.current;
        const externalChange = records.some((record) => {
          if (!root) return true;
          return !root.contains(record.target);
        });
        if (externalChange) {
          scheduleMeasure();
        }
      });
      mutationObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['hidden', 'data-tour'],
      });
    }

    return () => {
      window.removeEventListener('scroll', handleScroll, { capture: true });
      window.removeEventListener('resize', handleResize);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [step, scheduleMeasure]);

  // Enable smooth step-to-step gliding only after initial measurement has painted.
  const hasPositions = cutout !== null && popoverPos !== null;
  useEffect(() => {
    if (!hasPositions || reducedMotion) {
      setCanGlide(false);
      return;
    }
    const id = window.requestAnimationFrame(() => setCanGlide(true));
    return () => window.cancelAnimationFrame(id);
  }, [hasPositions, reducedMotion]);

  // Keyboard navigation & focus trap: Escape (always, even inside editables), Tab/Shift+Tab, ArrowRight, ArrowLeft.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === 'Esc' || event.code === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose(true);
        return;
      }

      if (event.metaKey || event.ctrlKey || event.altKey) return;

      if (event.key === 'Tab') {
        const popover = popoverRef.current;
        if (!popover) return;
        const focusable = Array.from(
          popover.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((el) => el.getClientRects().length > 0);
        if (focusable.length === 0) {
          event.preventDefault();
          popover.focus();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (event.shiftKey) {
          if (!active || active === first || !popover.contains(active)) {
            event.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !popover.contains(active)) {
          event.preventDefault();
          first.focus();
        }
        return;
      }

      if (isEditableElement(event.target)) return;

      if (event.key === 'ArrowRight') {
        event.preventDefault();
        if (isLast) {
          onClose(true);
        } else {
          onStepChange(activeIndex + 1);
        }
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        if (!isFirst) {
          onStepChange(activeIndex - 1);
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    return () => document.removeEventListener('keydown', handleKeyDown, true);
  }, [activeIndex, isFirst, isLast, onClose, onStepChange]);

  if (!step || typeof document === 'undefined') {
    return null;
  }

  const animateGlide = canGlide && !reducedMotion;

  const cutoutX = cutout ? cutout.left : viewport.width / 2;
  const cutoutY = cutout ? cutout.top : viewport.height / 2;
  const cutoutW = cutout ? Math.max(0, cutout.width) : 0;
  const cutoutH = cutout ? Math.max(0, cutout.height) : 0;
  const cutoutRadius = cutout ? cutout.radius : HIGHLIGHT_RADIUS;

  return createPortal(
    <div
      ref={overlayRootRef}
      data-print-hide="true"
      className={cn(styles.root, 'fixed inset-0 z-[70]')}
    >
      {/* Dimmed Backdrop with SVG Rounded Cutout */}
      <div
        aria-hidden="true"
        onClick={() => onClose(true)}
        className={styles.backdrop}
      >
        <svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${viewport.width} ${viewport.height}`}
          aria-hidden="true"
          className="block h-full w-full"
        >
          <defs>
            <mask id={maskId}>
              <rect width={viewport.width} height={viewport.height} fill="#ffffff" />
              {cutout && (
                <rect
                  x={cutoutX}
                  y={cutoutY}
                  width={cutoutW}
                  height={cutoutH}
                  rx={cutoutRadius}
                  ry={cutoutRadius}
                  fill="#000000"
                  className={animateGlide ? styles.cutoutRect : undefined}
                />
              )}
            </mask>
          </defs>
          <rect
            width={viewport.width}
            height={viewport.height}
            fill="var(--so-veil-color)"
            mask={`url(#${maskId})`}
          />
        </svg>
      </div>

      {/* Soft warm element illumination halo */}
      {cutout && (
        <div
          aria-hidden="true"
          data-animated={animateGlide ? 'true' : undefined}
          className={styles.halo}
          style={{
            left: cutoutX,
            top: cutoutY,
            width: cutoutW,
            height: cutoutH,
            borderRadius: cutoutRadius,
          }}
        />
      )}

      {/* Spotlight Popover Card */}
      <div
        ref={popoverRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        data-animated={animateGlide ? 'true' : undefined}
        style={
          popoverPos
            ? {
                top: popoverPos.top,
                left: popoverPos.left,
              }
            : { top: 12, left: 12, visibility: 'hidden' }
        }
        className={cn(
          styles.popover,
          'w-[calc(100vw-24px)] max-w-[360px] overflow-hidden rounded-[12px] border border-border-glass shadow-lg',
        )}
      >
        {/* Slim Header */}
        <div className="flex h-8 items-center justify-between gap-2 border-b border-border-subtle bg-bg-surface px-3.5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate font-mono text-[10.5px] font-medium tracking-[0.06em] text-text-dim uppercase">
              {tourLabel}
            </span>
            <span className="shrink-0 font-mono text-[10.5px] text-text-muted tabular-nums">
              {formatStepNumber(activeIndex + 1)} / {formatStepNumber(totalSteps)}
            </span>
          </div>
          <button
            type="button"
            aria-label="Закрити тур"
            onClick={() => onClose(true)}
            className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent text-text-muted transition-colors hover:bg-bg-surface-hover hover:text-text-main focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
          >
            <X size={13} strokeWidth={1.75} />
          </button>
        </div>

        {/* Body */}
        <div key={step.id} className={cn(styles.stepBody, 'flex flex-col gap-1.5 px-4 py-3.5')}>
          <h3
            id={titleId}
            className="m-0 font-sans text-[14px] font-semibold tracking-[-0.01em] text-text-main"
          >
            {step.title}
          </h3>
          <p
            id={bodyId}
            className="m-0 font-sans text-[12.5px] leading-relaxed text-text-muted"
          >
            {step.body}
          </p>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle px-3.5 py-2.5">
          {/* Progress Dots */}
          <fieldset aria-label="Кроки туру" className="m-0 flex items-center gap-1.5 border-0 p-0">
            {steps.map((s, idx) => {
              const active = idx === activeIndex;
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-label={`Крок ${idx + 1} з ${totalSteps}: ${s.title}`}
                  aria-current={active ? 'step' : undefined}
                  onClick={() => onStepChange(idx)}
                  className={cn(
                    'h-1.5 cursor-pointer rounded-full border-0 p-0 transition-all focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent',
                    active ? 'w-3.5 bg-accent' : 'w-1.5 bg-border-glass-hover hover:bg-text-dim',
                  )}
                />
              );
            })}
          </fieldset>

          {/* Actions */}
          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              className="h-7 px-2.5 text-[11px]"
              disabled={isFirst}
              onClick={() => onStepChange(activeIndex - 1)}
            >
              Назад
            </Button>
            <Button
              data-tour-primary="true"
              variant="primary"
              size="sm"
              className="h-7 px-2.5 text-[11px]"
              onClick={() => {
                if (isLast) {
                  onClose(true);
                } else {
                  onStepChange(activeIndex + 1);
                }
              }}
            >
              {isLast ? 'Готово' : 'Далі'}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
