import {
  Check,
  Compass,
  Home,
  RotateCcw,
  Shield,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/features/auth';
import { cn } from '@/shared/lib/cn';
import { findTourTargetElement, resetTourSeen, useTour } from '@/shared/tour';

interface PendingAction {
  kind: 'welcome' | 'tour';
  path: string;
  originPath: string;
  tourId?: string;
  targets?: readonly string[];
}

export interface TourDevControlsProps {
  onOpenWelcome: () => void;
}

const HOME_TARGETS = ['home.courses', 'home.search', 'home.rail'] as const;
const TEACHER_DEFENSES_TARGETS = [
  'defenses.teacher.create-btn',
  'defenses.teacher.sidebar',
  'defenses.teacher.queue',
  'defenses.teacher.moodle',
] as const;
const STUDENT_DEFENSES_TARGETS = [
  'defenses.student.tickets',
  'defenses.student.sessions',
  'defenses.student.progress',
  'defenses.student.guide-btn',
] as const;
const ADMIN_TARGETS = ['admin.tabs', 'admin.moodle', 'admin.import', 'admin.streams'] as const;

const MAX_RETRIES = 24;
const RETRY_INTERVAL_MS = 150;

function matchesPath(current: string, target: string): boolean {
  if (target === '/') {
    return current === '/' || current === '';
  }
  return current === target || current.startsWith(`${target}/`);
}

export function TourDevControls({ onOpenWelcome }: TourDevControlsProps) {
  if (!import.meta.env.DEV) {
    return null;
  }

  return <TourDevControlsInner onOpenWelcome={onOpenWelcome} />;
}

function TourDevControlsInner({ onOpenWelcome }: TourDevControlsProps) {
  const { user } = useAuth();
  const { startTour, stopTour } = useTour();
  const location = useLocation();
  const navigate = useNavigate();

  const [open, setOpen] = useState(false);
  const [resetDone, setResetDone] = useState(false);
  const [pending, setPending] = useState<PendingAction | null>(null);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const resetTimerRef = useRef<number | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const enteredTargetRef = useRef(false);

  const isStaff = user?.role === 'teacher' || user?.role === 'superadmin';
  const isArchivedStudent = user?.role === 'student' && Boolean(user.group?.is_archived);
  const canLaunchStudentDefenses =
    user?.role === 'student' && Boolean(user.has_group && user.group) && !user.group?.is_archived;
  const canLaunchDefenses = isStaff || canLaunchStudentDefenses;

  const defensesHint = isStaff
    ? 'викладач'
    : canLaunchStudentDefenses
      ? 'студент'
      : isArchivedStudent
        ? 'архів'
        : user
          ? 'потрібна група'
          : 'потрібен вхід';

  // Close menu on outside click or Escape.
  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  // Clear timers on unmount.
  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
      }
    };
  }, []);

  // Cancel any pending cross-route tour if user or role changes.
  const identityKey = `${user?.id ?? 'guest'}:${user?.role ?? 'none'}`;
  const prevIdentityRef = useRef(identityKey);
  useEffect(() => {
    if (prevIdentityRef.current !== identityKey) {
      prevIdentityRef.current = identityKey;
      enteredTargetRef.current = false;
      setPending(null);
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    }
  }, [identityKey]);

  // Execute pending cross-route action once target route settles and anchors appear.
  useEffect(() => {
    if (!pending) {
      enteredTargetRef.current = false;
      return;
    }

    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }

    const onTarget = matchesPath(location.pathname, pending.path);
    if (!onTarget) {
      // Cancel stale pending action if user redirected elsewhere or left target route.
      if (enteredTargetRef.current || location.pathname !== pending.originPath) {
        enteredTargetRef.current = false;
        setPending(null);
      }
      return;
    }

    enteredTargetRef.current = true;

    if (pending.kind === 'welcome') {
      retryTimerRef.current = window.setTimeout(() => {
        retryTimerRef.current = null;
        stopTour(false);
        onOpenWelcome();
        setPending(null);
      }, 120);
      return;
    }

    let attempts = 0;
    const { tourId, targets = [] } = pending;

    const tryStart = () => {
      const hasAnchor = targets.some((t) => findTourTargetElement(t) !== null);
      if (hasAnchor && tourId) {
        startTour(tourId, { force: true });
        setPending(null);
        retryTimerRef.current = null;
        return;
      }
      attempts += 1;
      if (attempts >= MAX_RETRIES) {
        setPending(null);
        retryTimerRef.current = null;
        return;
      }
      retryTimerRef.current = window.setTimeout(tryStart, RETRY_INTERVAL_MS);
    };

    retryTimerRef.current = window.setTimeout(tryStart, 100);

    return () => {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, [pending, location.pathname, onOpenWelcome, startTour, stopTour]);

  const queueAction = useCallback(
    (action: Omit<PendingAction, 'originPath'>, navTo: string) => {
      setOpen(false);
      stopTour(false);
      enteredTargetRef.current = matchesPath(location.pathname, action.path);
      if (!enteredTargetRef.current) {
        navigate(navTo);
      }
      setPending({ ...action, originPath: location.pathname });
    },
    [location.pathname, navigate, stopTour],
  );

  const handleReset = useCallback(() => {
    resetTourSeen();
    setResetDone(true);
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
    }
    resetTimerRef.current = window.setTimeout(() => {
      setResetDone(false);
      resetTimerRef.current = null;
    }, 2000);
  }, []);

  const itemClass =
    'flex w-full cursor-pointer items-center justify-between gap-2 rounded-[7px] border-0 bg-transparent px-2.5 py-2 text-left font-mono text-[11px] text-text-main transition-colors hover:bg-bg-surface-hover disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent';

  return (
    <div
      ref={rootRef}
      data-print-hide="true"
      className="fixed right-4 bottom-[76px] z-[65] flex flex-col items-end gap-2 md:bottom-4"
    >
      {open && (
        <div
          role="menu"
          aria-label="DEV · Перемикач турів"
          className="pc-popover-content w-[238px] overflow-hidden rounded-[12px] border border-border-glass bg-bg-panel-solid shadow-lg"
        >
          <div className="flex h-8 items-center justify-between border-b border-border-subtle bg-bg-surface px-3">
            <span className="font-mono text-[10px] font-medium tracking-[0.06em] text-text-dim uppercase">
              DEV · Онбординг
            </span>
            <button
              type="button"
              aria-label="Закрити меню"
              onClick={() => setOpen(false)}
              className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-[5px] border-0 bg-transparent text-text-muted transition-colors hover:bg-bg-surface-hover hover:text-text-main"
            >
              <X size={12} strokeWidth={1.75} />
            </button>
          </div>

          <div className="flex flex-col gap-0.5 p-1.5">
            <button
              type="button"
              role="menuitem"
              className={itemClass}
              onClick={() => queueAction({ kind: 'welcome', path: '/' }, '/')}
            >
              <span className="flex items-center gap-2">
                <Sparkles size={13} strokeWidth={1.75} className="text-accent" />
                <span>Dia Welcome</span>
              </span>
              <span className="text-[10px] text-text-dim">/</span>
            </button>

            <button
              type="button"
              role="menuitem"
              className={itemClass}
              onClick={() =>
                queueAction(
                  { kind: 'tour', path: '/', tourId: 'site_home', targets: HOME_TARGETS },
                  '/',
                )
              }
            >
              <span className="flex items-center gap-2">
                <Home size={13} strokeWidth={1.75} className="text-text-muted" />
                <span>Хаб (site_home)</span>
              </span>
              <span className="text-[10px] text-text-dim">/</span>
            </button>

            <button
              type="button"
              role="menuitem"
              disabled={!canLaunchDefenses}
              className={itemClass}
              onClick={() =>
                queueAction(
                  {
                    kind: 'tour',
                    path: '/defenses',
                    tourId: isStaff ? 'teacher_defenses' : 'student_defenses',
                    targets: isStaff ? TEACHER_DEFENSES_TARGETS : STUDENT_DEFENSES_TARGETS,
                  },
                  '/defenses',
                )
              }
            >
              <span className="flex min-w-0 items-center gap-2">
                <Users size={13} strokeWidth={1.75} className="shrink-0 text-text-muted" />
                <span className="truncate">Захисти · роль</span>
              </span>
              <span className="shrink-0 text-[10px] text-text-dim">{defensesHint}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              disabled={!isStaff}
              className={itemClass}
              onClick={() =>
                queueAction(
                  {
                    kind: 'tour',
                    path: '/admin',
                    tourId: 'teacher_admin',
                    targets: ADMIN_TARGETS,
                  },
                  '/admin?tab=streams',
                )
              }
            >
              <span className="flex min-w-0 items-center gap-2">
                <Shield size={13} strokeWidth={1.75} className="shrink-0 text-text-muted" />
                <span className="truncate">Адмін-панель</span>
              </span>
              <span className="shrink-0 text-[10px] text-text-dim">
                {isStaff ? '/admin' : 'staff'}
              </span>
            </button>

            <div className="my-1 border-t border-border-subtle" />

            <button type="button" role="menuitem" className={itemClass} onClick={handleReset}>
              <span className="flex items-center gap-2">
                {resetDone ? (
                  <Check size={13} strokeWidth={2} className="text-[var(--status-success-fg)]" />
                ) : (
                  <RotateCcw size={13} strokeWidth={1.75} className="text-text-muted" />
                )}
                <span
                  className={cn(resetDone && 'text-[var(--status-success-fg)]')}
                >
                  {resetDone ? 'Скинуто' : 'Скинути localStorage'}
                </span>
              </span>
            </button>
          </div>
        </div>
      )}

      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-border-glass bg-bg-panel-solid px-2.5 font-mono text-[11px] font-medium text-text-muted shadow-md transition-colors hover:border-border-glass-hover hover:text-text-main',
          open && 'border-accent-border text-text-main',
        )}
      >
        <Compass size={13} strokeWidth={1.75} className="text-accent" />
        <span>DEV · Тури</span>
      </button>
    </div>
  );
}
