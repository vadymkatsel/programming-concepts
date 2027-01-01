import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { resolveAvailableSteps } from './engine';
import { SpotlightOverlay, type SpotlightStep } from './SpotlightOverlay';
import { isTourSeen, markTourSeen } from './storage';
import type { TourContextValue, TourDefinition, TourStartOptions } from './types';

interface InternalTourContextValue extends TourContextValue {
  canAutoStart: (tourId: string) => boolean;
}

const TourContext = createContext<InternalTourContextValue | null>(null);

interface ActiveTourState {
  id: string;
  version: number;
  label: string;
  steps: readonly SpotlightStep[];
  index: number;
}

export interface TourProviderProps<TCtx> {
  tours: readonly TourDefinition<TCtx>[];
  context: TCtx;
  resetKey?: string;
  onEmptyOrMobileFallback?: (tourId: string) => boolean;
  children: ReactNode;
}

const DESKTOP_BREAKPOINT = 768;
const AUTO_TOUR_DELAY_MS = 350;

export function TourProvider<TCtx>({
  tours,
  context,
  resetKey,
  onEmptyOrMobileFallback,
  children,
}: TourProviderProps<TCtx>) {
  const toursRef = useRef(tours);
  const contextRef = useRef(context);
  const fallbackRef = useRef(onEmptyOrMobileFallback);
  const activeRef = useRef<ActiveTourState | null>(null);
  const prevResetKeyRef = useRef(resetKey);

  toursRef.current = tours;
  contextRef.current = context;
  fallbackRef.current = onEmptyOrMobileFallback;

  const [active, setActive] = useState<ActiveTourState | null>(null);
  activeRef.current = active;

  // Close active tour without marking seen when route or user changes.
  useEffect(() => {
    if (prevResetKeyRef.current !== resetKey) {
      prevResetKeyRef.current = resetKey;
      setActive(null);
    }
  }, [resetKey]);

  const stopTour = useCallback((markSeen = true) => {
    const current = activeRef.current;
    if (markSeen && current) {
      markTourSeen(current.id, current.version);
    }
    setActive(null);
  }, []);

  const canAutoStart = useCallback((tourId: string): boolean => {
    if (activeRef.current !== null) return false;
    const tour = toursRef.current.find((t) => t.id === tourId);
    if (!tour) return false;
    if (isTourSeen(tour.id, tour.version)) return false;
    if (tour.when && !tour.when(contextRef.current)) return false;
    return true;
  }, []);

  const startTour = useCallback((tourId: string, options?: TourStartOptions) => {
    const tour = toursRef.current.find((t) => t.id === tourId);
    if (!tour) return;

    const force = options?.force ?? false;
    const allowMobileFallback = options?.allowMobileFallback ?? false;

    if (!force && isTourSeen(tour.id, tour.version)) {
      return;
    }

    if (tour.when && !tour.when(contextRef.current)) {
      return;
    }

    if (allowMobileFallback && typeof window !== 'undefined' && window.innerWidth < DESKTOP_BREAKPOINT) {
      if (fallbackRef.current?.(tourId)) {
        return;
      }
    }

    const available = resolveAvailableSteps(tour.steps, contextRef.current);
    if (available.length === 0) {
      if (allowMobileFallback) {
        fallbackRef.current?.(tourId);
      }
      return;
    }

    setActive({
      id: tour.id,
      version: tour.version,
      label: tour.label,
      steps: available,
      index: 0,
    });
  }, []);

  const handleStepChange = useCallback((nextIndex: number) => {
    setActive((prev) => {
      if (!prev) return null;
      const clamped = Math.min(Math.max(nextIndex, 0), prev.steps.length - 1);
      return clamped === prev.index ? prev : { ...prev, index: clamped };
    });
  }, []);

  const contextValue = useMemo<InternalTourContextValue>(
    () => ({
      activeTourId: active?.id ?? null,
      startTour,
      stopTour,
      canAutoStart,
    }),
    [active?.id, startTour, stopTour, canAutoStart],
  );

  return (
    <TourContext.Provider value={contextValue}>
      {children}
      {active && (
        <SpotlightOverlay
          tourLabel={active.label}
          steps={active.steps}
          activeIndex={active.index}
          onStepChange={handleStepChange}
          onClose={stopTour}
        />
      )}
    </TourContext.Provider>
  );
}

export function useTour(): TourContextValue {
  const ctx = useContext(TourContext);
  if (!ctx) {
    throw new Error('useTour must be used inside TourProvider');
  }
  return {
    activeTourId: ctx.activeTourId,
    startTour: ctx.startTour,
    stopTour: ctx.stopTour,
  };
}

export function useAutoTour(tourId: string, ready: boolean): void {
  const ctx = useContext(TourContext);
  if (!ctx) {
    throw new Error('useAutoTour must be used inside TourProvider');
  }
  const { activeTourId, canAutoStart, startTour } = ctx;

  useEffect(() => {
    if (!ready) return;
    if (activeTourId !== null) return;
    if (typeof window === 'undefined' || window.innerWidth < DESKTOP_BREAKPOINT) return;
    if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
    if (!canAutoStart(tourId)) return;

    const timer = window.setTimeout(() => {
      if (window.innerWidth < DESKTOP_BREAKPOINT) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      if (!canAutoStart(tourId)) return;
      startTour(tourId);
    }, AUTO_TOUR_DELAY_MS);

    return () => window.clearTimeout(timer);
  }, [tourId, ready, activeTourId, canAutoStart, startTour]);
}
