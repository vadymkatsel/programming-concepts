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
import { useLocation } from 'react-router-dom';
import { useAuth, useOnboarding } from '@/features/auth';
import {
  isTourSeen,
  markTourSeen,
  TourProvider,
  useTour,
  WelcomeCurtain,
} from '@/shared/tour';
import { BrandLogo } from '@/shared/ui';
import { TourDevControls } from './TourDevControls';
import { APP_TOURS, type AppTourContext } from './tours';

const WELCOME_ID = 'site_welcome';
const WELCOME_VERSION = 1;
const HOME_TOUR_ID = 'site_home';
const HOME_TOUR_VERSION = 1;
const DESKTOP_BREAKPOINT = 768;
const WELCOME_OPEN_DELAY_MS = 300;
const TOUR_LAUNCH_DELAY_MS = 40;

export interface AppWelcomeContextValue {
  openWelcome: () => void;
}

const AppWelcomeContext = createContext<AppWelcomeContextValue | null>(null);

export function useAppWelcome(): AppWelcomeContextValue {
  const ctx = useContext(AppWelcomeContext);
  if (!ctx) {
    throw new Error('useAppWelcome must be used inside AppTourProvider');
  }
  return ctx;
}

export interface AppTourProviderProps {
  children: ReactNode;
}

function isHomePath(pathname: string): boolean {
  return pathname === '/' || pathname === '';
}

function AppTourInner({ children }: { children: ReactNode }) {
  const location = useLocation();
  const { activeTourId, startTour, stopTour } = useTour();
  const [welcomeOpen, setWelcomeOpen] = useState(false);

  const openTimerRef = useRef<number | null>(null);
  const launchTimerRef = useRef<number | null>(null);
  const onHome = isHomePath(location.pathname);

  const clearTimers = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (launchTimerRef.current !== null) {
      window.clearTimeout(launchTimerRef.current);
      launchTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  // Close welcome curtain without marking seen when navigating away from Home.
  useEffect(() => {
    if (!onHome) {
      clearTimers();
      setWelcomeOpen(false);
    }
  }, [onHome, clearTimers]);

  // Auto-open WelcomeCurtain once on Home when unseen and no dialog is active.
  useEffect(() => {
    if (!onHome) return;
    if (welcomeOpen || activeTourId !== null) return;
    if (isTourSeen(WELCOME_ID, WELCOME_VERSION)) return;
    if (typeof document !== 'undefined' && document.querySelector('[role="dialog"], [role="alertdialog"]')) {
      return;
    }

    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null;
      if (isTourSeen(WELCOME_ID, WELCOME_VERSION)) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      setWelcomeOpen(true);
    }, WELCOME_OPEN_DELAY_MS);

    return () => {
      if (openTimerRef.current !== null) {
        window.clearTimeout(openTimerRef.current);
        openTimerRef.current = null;
      }
    };
  }, [onHome, welcomeOpen, activeTourId]);

  const openWelcome = useCallback(() => {
    clearTimers();
    stopTour(false);
    setWelcomeOpen(true);
  }, [clearTimers, stopTour]);

  const handlePrimary = useCallback(() => {
    clearTimers();
    markTourSeen(WELCOME_ID, WELCOME_VERSION);
    setWelcomeOpen(false);

    if (typeof window !== 'undefined' && window.innerWidth >= DESKTOP_BREAKPOINT) {
      launchTimerRef.current = window.setTimeout(() => {
        launchTimerRef.current = null;
        startTour(HOME_TOUR_ID, { force: true });
      }, TOUR_LAUNCH_DELAY_MS);
    } else {
      markTourSeen(HOME_TOUR_ID, HOME_TOUR_VERSION);
    }
  }, [clearTimers, startTour]);

  const handleSecondary = useCallback(() => {
    clearTimers();
    markTourSeen(WELCOME_ID, WELCOME_VERSION);
    markTourSeen(HOME_TOUR_ID, HOME_TOUR_VERSION);
    setWelcomeOpen(false);
  }, [clearTimers]);

  const welcomeValue = useMemo<AppWelcomeContextValue>(
    () => ({ openWelcome }),
    [openWelcome],
  );

  return (
    <AppWelcomeContext.Provider value={welcomeValue}>
      {children}
      <WelcomeCurtain
        open={welcomeOpen}
        logo={<BrandLogo size="md" />}
        title="Programming Concepts Course"
        subtitle="Практичні матеріали, код у браузері та захисти робіт."
        primaryLabel="Показати, де що"
        secondaryLabel="Одразу до курсів"
        onPrimary={handlePrimary}
        onSecondary={handleSecondary}
      />
      {import.meta.env.DEV && <TourDevControls onOpenWelcome={openWelcome} />}
    </AppWelcomeContext.Provider>
  );
}

export function AppTourProvider({ children }: AppTourProviderProps) {
  const { user } = useAuth();
  const { openOnboarding } = useOnboarding();
  const location = useLocation();

  const context = useMemo<AppTourContext>(
    () => ({
      role: user?.role ?? null,
      hasGroup: Boolean(user?.has_group && user?.group),
      isArchived: Boolean(user?.group?.is_archived),
    }),
    [user?.role, user?.has_group, user?.group],
  );

  const resetKey = `${location.pathname}:${user?.id ?? 'guest'}:${user?.role ?? 'none'}:${context.hasGroup ? 'g1' : 'g0'}:${context.isArchived ? 'a1' : 'a0'}`;

  const handleEmptyOrMobileFallback = useCallback(
    (tourId: string): boolean => {
      if (
        tourId === 'student_defenses' &&
        context.role === 'student' &&
        context.hasGroup &&
        !context.isArchived
      ) {
        openOnboarding();
        return true;
      }
      return false;
    },
    [openOnboarding, context.role, context.hasGroup, context.isArchived],
  );

  return (
    <TourProvider
      tours={APP_TOURS}
      context={context}
      resetKey={resetKey}
      onEmptyOrMobileFallback={handleEmptyOrMobileFallback}
    >
      <AppTourInner>{children}</AppTourInner>
    </TourProvider>
  );
}
