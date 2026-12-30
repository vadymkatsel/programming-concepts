import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { flushSync } from 'react-dom';

export type Theme = 'dark' | 'light';

interface ThemeContextValue {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
}

interface ViewTransitionLike {
  finished: Promise<void>;
}

type DocumentWithViewTransition = Document & {
  startViewTransition?: (callback: () => void) => ViewTransitionLike;
};

const STORAGE_KEY = 'pc_theme';

const ThemeContext = createContext<ThemeContextValue | null>(null);

function getInitialTheme(): Theme {
  if (typeof window === 'undefined') return 'dark';
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
  } catch {
    // Ignore storage access errors
  }
  return 'dark';
}

function applyDomTheme(next: Theme): void {
  const root = document.documentElement;
  root.classList.remove('dark', 'light');
  root.classList.add(next);
  try {
    window.localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Ignore storage access errors
  }
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function clearSwitchingClassNextFrames(): void {
  const root = document.documentElement;
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      root.classList.remove('pc-theme-switching');
    });
  });
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(getInitialTheme);

  useEffect(() => {
    applyDomTheme(theme);
  }, [theme]);

  const setTheme = useCallback((next: Theme) => {
    if (typeof document === 'undefined') {
      setThemeState(next);
      return;
    }

    const root = document.documentElement;
    if (root.classList.contains(next)) {
      setThemeState(next);
      return;
    }

    root.classList.add('pc-theme-switching');

    const doc = document as DocumentWithViewTransition;
    if (typeof doc.startViewTransition === 'function' && !prefersReducedMotion()) {
      try {
        const transition = doc.startViewTransition(() => {
          flushSync(() => setThemeState(next));
          applyDomTheme(next);
        });
        transition.finished.finally(() => {
          root.classList.remove('pc-theme-switching');
        });
        return;
      } catch {
        // Fall through to instant single-frame switch
      }
    }

    setThemeState(next);
    applyDomTheme(next);
    clearSwitchingClassNextFrames();
  }, []);

  const toggleTheme = useCallback(() => {
    const current = document.documentElement.classList.contains('light') ? 'light' : 'dark';
    setTheme(current === 'dark' ? 'light' : 'dark');
  }, [setTheme]);

  const value = useMemo(
    () => ({ theme, setTheme, toggleTheme }),
    [theme, setTheme, toggleTheme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return ctx;
}
