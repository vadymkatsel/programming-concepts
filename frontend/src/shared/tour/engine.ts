import type { TourPlacement, TourStep } from './types';

export type ResolvedTourPlacement = Exclude<TourPlacement, 'auto'>;

export interface RectLike {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface SizeLike {
  width: number;
  height: number;
}

export interface PopoverPosition {
  top: number;
  left: number;
  placement: ResolvedTourPlacement;
}

const VIEWPORT_MARGIN = 12;
const POPOVER_GAP = 14;

function escapeAttributeValue(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(value);
  }
  return value.replace(/["\\]/g, '\\$&');
}

function isElementVisible(el: HTMLElement): boolean {
  if (el.getClientRects().length === 0) {
    return false;
  }
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return false;
  }
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
  }
  return true;
}

export function findTourTargetElement(target: string): HTMLElement | null {
  if (typeof document === 'undefined' || !target) {
    return null;
  }
  const selector = `[data-tour="${escapeAttributeValue(target)}"]`;
  const candidates = document.querySelectorAll<HTMLElement>(selector);
  for (const el of candidates) {
    if (isElementVisible(el)) {
      return el;
    }
  }
  return null;
}

export function resolveAvailableSteps<TCtx>(
  steps: readonly TourStep<TCtx>[],
  ctx: TCtx,
): TourStep<TCtx>[] {
  return steps.filter((step) => {
    const allowed = step.when ? step.when(ctx) : true;
    return allowed && findTourTargetElement(step.target) !== null;
  });
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

export function computePopoverPosition(
  targetRect: RectLike,
  popoverSize: SizeLike,
  viewport: SizeLike,
  preferredPlacement: TourPlacement = 'auto',
): PopoverPosition {
  const spaceBottom = viewport.height - targetRect.bottom - POPOVER_GAP - VIEWPORT_MARGIN;
  const spaceTop = targetRect.top - POPOVER_GAP - VIEWPORT_MARGIN;
  const spaceRight = viewport.width - targetRect.right - POPOVER_GAP - VIEWPORT_MARGIN;
  const spaceLeft = targetRect.left - POPOVER_GAP - VIEWPORT_MARGIN;

  const fits = (side: ResolvedTourPlacement): boolean => {
    switch (side) {
      case 'bottom':
        return spaceBottom >= popoverSize.height;
      case 'top':
        return spaceTop >= popoverSize.height;
      case 'right':
        return spaceRight >= popoverSize.width;
      case 'left':
        return spaceLeft >= popoverSize.width;
    }
  };

  const spaceFor = (side: ResolvedTourPlacement): number => {
    switch (side) {
      case 'bottom':
        return spaceBottom;
      case 'top':
        return spaceTop;
      case 'right':
        return spaceRight;
      case 'left':
        return spaceLeft;
    }
  };

  const opposite: Record<ResolvedTourPlacement, ResolvedTourPlacement> = {
    bottom: 'top',
    top: 'bottom',
    right: 'left',
    left: 'right',
  };

  const order: ResolvedTourPlacement[] =
    preferredPlacement === 'auto'
      ? ['bottom', 'top', 'right', 'left']
      : [
          preferredPlacement,
          opposite[preferredPlacement],
          ...(['bottom', 'top', 'right', 'left'] as const).filter(
            (side) => side !== preferredPlacement && side !== opposite[preferredPlacement],
          ),
        ];

  let chosen: ResolvedTourPlacement = order[0];
  const firstFitting = order.find((side) => fits(side));
  if (firstFitting) {
    chosen = firstFitting;
  } else {
    // Pick the side with the largest relative clearance when viewport is tight.
    let bestScore = -Infinity;
    for (const side of order) {
      const needed = side === 'top' || side === 'bottom' ? popoverSize.height : popoverSize.width;
      const score = spaceFor(side) - needed;
      if (score > bestScore) {
        bestScore = score;
        chosen = side;
      }
    }
  }

  let rawTop = 0;
  let rawLeft = 0;

  if (chosen === 'bottom') {
    rawTop = targetRect.bottom + POPOVER_GAP;
    rawLeft = targetRect.left + targetRect.width / 2 - popoverSize.width / 2;
  } else if (chosen === 'top') {
    rawTop = targetRect.top - POPOVER_GAP - popoverSize.height;
    rawLeft = targetRect.left + targetRect.width / 2 - popoverSize.width / 2;
  } else if (chosen === 'right') {
    rawTop = targetRect.top + targetRect.height / 2 - popoverSize.height / 2;
    rawLeft = targetRect.right + POPOVER_GAP;
  } else {
    rawTop = targetRect.top + targetRect.height / 2 - popoverSize.height / 2;
    rawLeft = targetRect.left - POPOVER_GAP - popoverSize.width;
  }

  const maxLeft = Math.max(VIEWPORT_MARGIN, viewport.width - popoverSize.width - VIEWPORT_MARGIN);
  const maxTop = Math.max(VIEWPORT_MARGIN, viewport.height - popoverSize.height - VIEWPORT_MARGIN);

  return {
    top: Math.round(clamp(rawTop, VIEWPORT_MARGIN, maxTop)),
    left: Math.round(clamp(rawLeft, VIEWPORT_MARGIN, maxLeft)),
    placement: chosen,
  };
}
