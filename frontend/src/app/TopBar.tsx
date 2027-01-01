import { LogIn, Menu, Moon, Search, Sun } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { type AuthMe, LoginModal, useAuth } from '@/features/auth';
import { SearchModal } from '@/features/search';
import { cn } from '@/shared/lib/cn';
import { ALLOWED_DOMAIN_AT } from '@/shared/lib/config';
import { useCourseDrawer } from '@/shared/lib/course-drawer';
import { Badge, BrandLogo, Button } from '@/shared/ui';
import { useTheme } from './ThemeContext';

function getUserInitials(user: AuthMe): string {
  const parts = user.full_name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  if (parts.length === 1 && parts[0].length > 0) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return (user.email[0] ?? 'U').toUpperCase();
}

function getCompactProfileLabel(user: AuthMe): string {
  const trimmed = user.full_name.trim();
  if (trimmed) {
    const firstName = trimmed.split(/\s+/)[0];
    return firstName || trimmed;
  }
  const emailHandle = user.email.split('@')[0]?.trim();
  return emailHandle || 'Профіль';
}

function getProfileRoleHint(user: AuthMe): string {
  if (user.role === 'superadmin') return 'Адмін';
  if (user.role === 'teacher') return 'Викладач';
  if (user.group?.name) {
    return user.group.is_archived ? `${user.group.name} · Архів` : user.group.name;
  }
  return 'Слухач';
}

function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent);
}

export function TopBar() {
  const { theme, toggleTheme } = useTheme();
  const { openDrawer } = useCourseDrawer();
  const { session, user } = useAuth();
  const location = useLocation();
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const shortcutLabel = isMacPlatform() ? '⌘K' : 'Ctrl+K';

  const isHomeRoute = location.pathname === '/' || location.pathname === '';
  const isCourseRoute = location.pathname.startsWith('/courses/');
  const isAdminRoute = location.pathname.startsWith('/admin');
  const isProfileRoute = location.pathname.startsWith('/profile');

  const isSignedIn = Boolean(session && user);
  const compactLabel = user ? getCompactProfileLabel(user) : null;
  const roleHint = user ? getProfileRoleHint(user) : null;

  return (
    <header
      data-print-hide="true"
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
            <span className="font-mono text-[11px] font-bold tracking-wider text-accent uppercase [text-shadow:0_0_10px_var(--accent-glow)]">
              ADMIN
            </span>
          </div>
        )}
      </div>

      {/* Right: Search pill + Theme toggle + Version badge + Profile */}
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          data-tour="home.search"
          onClick={() => setSearchOpen(true)}
          aria-label={`Пошук по курсах (${shortcutLabel})`}
          title={`Пошук по курсах (${shortcutLabel})`}
          className="hidden h-8.5 cursor-pointer items-center gap-2.5 rounded-[6px] border border-border-glass bg-bg-surface px-3 text-text-dim transition-colors hover:border-border-glass-hover hover:bg-bg-surface-hover hover:text-text-main sm:inline-flex"
        >
          <Search size={13} strokeWidth={1.75} />
          <span className="pr-3 font-sans text-xs text-text-muted">Шукати...</span>
          <kbd className="rounded-[4px] border border-border-glass bg-bg-panel-solid px-1.5 py-0.5 font-mono text-[10px] leading-none text-text-dim">
            {shortcutLabel}
          </kbd>
        </button>

        <Button
          variant="secondary"
          size="icon"
          onClick={() => setSearchOpen(true)}
          aria-label="Пошук по курсах"
          title="Пошук по курсах"
          className="h-8.5 w-8.5 sm:hidden"
        >
          <Search size={15} strokeWidth={1.75} />
        </Button>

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

        {isSignedIn && user ? (
          <Link to="/profile" className="no-underline">
            <Button
              variant="secondary"
              size="md"
              aria-label={`Профіль: ${user.full_name || user.email} (${roleHint})`}
              title={`${user.full_name || user.email} · ${roleHint}`}
              className={cn(
                'h-8.5 w-8.5 gap-0 px-0 md:w-auto md:gap-2 md:px-2.5',
                isProfileRoute && 'border-accent-border bg-accent-soft text-accent',
              )}
            >
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] border border-border-glass bg-bg-panel-solid font-mono text-[10px] font-bold leading-none text-text-main">
                {getUserInitials(user)}
              </span>
              <span className="hidden max-w-[110px] truncate font-mono text-[11px] font-medium md:inline">
                {compactLabel}
              </span>
            </Button>
          </Link>
        ) : (
          <Button
            variant="secondary"
            size="md"
            onClick={() => setLoginModalOpen(true)}
            aria-label="Увійти до кабінету"
            title={`Увійти через ${ALLOWED_DOMAIN_AT}`}
            className="h-8.5 gap-1.5 px-2.5 font-mono text-[11px] font-semibold"
          >
            <LogIn size={14} strokeWidth={1.85} />
            <span className="hidden sm:inline">Увійти</span>
          </Button>
        )}
      </div>

      <SearchModal open={searchOpen} onOpenChange={setSearchOpen} />
      <LoginModal open={loginModalOpen} onOpenChange={setLoginModalOpen} />
    </header>
  );
}
