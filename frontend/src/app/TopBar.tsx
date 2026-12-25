import { Link, useLocation } from 'react-router-dom';
import {
  ArrowLeft,
  Menu,
  Moon,
  Search,
  Sun,
  User,
} from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { useCourseDrawer } from '@/shared/lib/course-drawer';
import { Badge, BrandLogo, Button } from '@/shared/ui';
import { useTheme } from './ThemeContext';

export function TopBar() {
  const { theme, toggleTheme } = useTheme();
  const { openDrawer } = useCourseDrawer();
  const location = useLocation();

  const isHomeRoute = location.pathname === '/' || location.pathname === '';
  const isCourseRoute = location.pathname.startsWith('/courses/');
  const isAdminRoute = location.pathname.startsWith('/admin');
  const isProfileRoute = location.pathname.startsWith('/profile');

  return (
    <header
      className={cn(
        'liquid-glass-bar z-40 flex h-13 w-full shrink-0 items-center justify-between gap-2 rounded-[14px] border px-2.5 transition-colors duration-150 sm:h-14 sm:gap-4 sm:px-4',
        isHomeRoute ? 'relative' : 'sticky top-2.5 sm:top-4 md:top-5',
        isAdminRoute && '!border-accent-border',
      )}
    >
      {/* Left: Mobile course drawer trigger + BrandLogo + Admin context bridge */}
      <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-2.5">
        {isCourseRoute && (
          <Button
            variant="secondary"
            size="icon"
            onClick={openDrawer}
            aria-label="Відкрити модулі курсу"
            className="h-7.5 w-7.5 shrink-0 min-[861px]:hidden"
          >
            <Menu size={15} strokeWidth={1.75} />
          </Button>
        )}

        <Link
          to="/"
          className="group flex min-w-0 items-center gap-2 text-text-main no-underline sm:gap-2.5"
        >
          <BrandLogo
            size="sm"
            className="h-[22px] w-[34px] shrink-0 drop-shadow-[0_0_10px_var(--accent-glow)] transition-transform duration-200 group-hover:scale-[1.04] sm:h-[24px] sm:w-[38px]"
          />
          <span className="truncate font-mono text-[13.5px] font-bold tracking-tight text-text-main sm:text-[15px]">
            Programming Concepts
          </span>
        </Link>

        {isAdminRoute && (
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs text-text-dim" aria-hidden="true">
              /
            </span>
            <Badge variant="accent" className="py-0.5 text-[10px]">
              ADMIN
            </Badge>
            <Link to="/" className="no-underline">
              <Button variant="secondary" size="sm" className="h-7">
                <ArrowLeft size={12} strokeWidth={1.75} />
                <span className="hidden sm:inline">До сайту</span>
              </Button>
            </Link>
          </div>
        )}
      </div>

      {/* Right: Search pill + Theme toggle + Version badge + Profile */}
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          disabled
          aria-label="Пошук по курсах (буде доступний у P1)"
          title="Повнотекстовий пошук буде доступний у P1"
          className="hidden h-8.5 cursor-not-allowed items-center gap-2.5 rounded-[6px] border border-border-glass bg-bg-surface px-3 text-text-dim opacity-75 sm:inline-flex"
        >
          <Search size={13} strokeWidth={1.75} />
          <span className="pr-3 font-sans text-xs text-text-muted">Шукати...</span>
          <kbd className="rounded-[4px] border border-border-glass bg-bg-panel-solid px-1.5 py-0.5 font-mono text-[10px] leading-none text-text-dim">
            Ctrl+K
          </kbd>
        </button>

        <Button
          variant="secondary"
          size="icon"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Увімкнути світлу тему' : 'Увімкнути темну тему'}
          title={theme === 'dark' ? 'Світла тема' : 'Темна тема'}
          className="h-8.5 w-8.5"
        >
          {theme === 'dark' ? (
            <Sun size={15} strokeWidth={1.75} />
          ) : (
            <Moon size={15} strokeWidth={1.75} />
          )}
        </Button>

        <Badge
          variant="default"
          className="hidden h-8.5 items-center px-2.5 font-mono text-[11px] tabular-nums md:inline-flex"
        >
          <span className="text-text-dim">V:</span>
          <span className="text-accent">3.0.0</span>
        </Badge>

        <Link to="/profile" className="no-underline">
          <Button
            variant={isProfileRoute ? 'primary' : 'secondary'}
            size="icon"
            aria-label="Профіль користувача"
            title="Профіль"
            className="h-8.5 w-8.5"
          >
            <User size={15} strokeWidth={1.75} />
          </Button>
        </Link>
      </div>
    </header>
  );
}
