import { CalendarClock, FolderCode, Github, Home, Info, Shield } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/features/auth';
import { cn } from '@/shared/lib/cn';
import { useCourseDrawer } from '@/shared/lib/course-drawer';

const GITHUB_URL = 'https://github.com/vadymkatsel/programming-concepts';

export function ToolRail() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { activeCourseSlug, projectOpen, toggleProjectOpen, toggleDrawer } = useCourseDrawer();

  const isHome = location.pathname === '/' || location.pathname === '';
  const isCourse = location.pathname.startsWith('/courses/');
  const isDefenses = location.pathname.startsWith('/defenses');
  const isAdmin = location.pathname.startsWith('/admin');
  const isAbout =
    location.pathname.startsWith('/about') || location.pathname.startsWith('/authors');
  const canAccessAdmin = user?.role === 'teacher' || user?.role === 'superadmin';

  const handleCourseClick = (isMobile: boolean) => {
    if (isCourse) {
      if (isMobile) {
        toggleDrawer();
      } else {
        toggleProjectOpen();
      }
      return;
    }
    navigate(`/courses/${activeCourseSlug}`);
  };

  const railItemClass = (active: boolean) =>
    cn(
      'relative flex w-14 cursor-pointer flex-col items-center justify-center gap-1 rounded-[8px] py-2 font-mono text-[10.5px] leading-none tracking-tight no-underline transition-all duration-150',
      active
        ? 'font-semibold text-accent [text-shadow:0_0_10px_var(--accent-glow)] [&>svg]:drop-shadow-[0_0_8px_var(--accent-glow)] before:absolute before:-left-[3px] before:top-2 before:bottom-2 before:w-[2px] before:rounded-full before:bg-accent before:shadow-[0_0_8px_var(--accent-glow)]'
        : 'text-text-muted hover:text-text-main',
    );

  const mobileTabClass = (active: boolean) =>
    cn(
      'flex min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-1 rounded-[8px] py-1.5 font-mono text-[10.5px] leading-none tracking-tight no-underline transition-all duration-150',
      active
        ? 'font-semibold text-accent [text-shadow:0_0_10px_var(--accent-glow)] [&>svg]:drop-shadow-[0_0_8px_var(--accent-glow)]'
        : 'text-text-muted hover:text-text-main',
    );

  return (
    <>
      {/* Desktop Left Tool Window Rail (>= 768px) */}
      <aside
        data-print-hide="true"
        data-tour="home.rail"
        aria-label="Панель інструментів"
        className={cn(
          'hidden w-16 shrink-0 flex-col items-center justify-between rounded-[12px] border border-border-glass bg-bg-panel py-2.5 backdrop-blur-[14px] md:flex',
          isHome ? 'md:static md:h-full' : 'sticky top-[96px] h-[calc(100vh-116px)]',
        )}
      >
        {/* Top group: Хаб, Курс, Захист */}
        <nav className="flex flex-col items-center gap-1" aria-label="Основні розділи">
          <Link to="/" className={railItemClass(isHome)} title="Головний хаб">
            <Home size={16} strokeWidth={1.75} />
            <span>Хаб</span>
          </Link>

          <button
            type="button"
            onClick={() => handleCourseClick(false)}
            className={railItemClass(isCourse)}
            title={
              isCourse
                ? projectOpen
                  ? 'Сховати дерево модулів курсу'
                  : 'Показати дерево модулів курсу'
                : `Перейти до курсу (${activeCourseSlug.toUpperCase()})`
            }
          >
            <FolderCode size={16} strokeWidth={1.75} />
            <span>Курс</span>
          </button>

          <Link
            to="/defenses"
            className={railItemClass(isDefenses)}
            title="Черга захистів практичних робіт"
          >
            <CalendarClock size={16} strokeWidth={1.75} />
            <span>Захист</span>
          </Link>
        </nav>

        {/* Bottom group: Адмін (teacher/superadmin only), Про сайт, GitHub */}
        <div className="flex flex-col items-center gap-1 border-t border-border-glass pt-2">
          {canAccessAdmin && (
            <Link
              to="/admin"
              className={railItemClass(isAdmin)}
              title="Панель викладача та адміністратора"
            >
              <Shield size={16} strokeWidth={1.75} />
              <span>Адмін</span>
            </Link>
          )}

          <Link
            to="/about"
            className={railItemClass(isAbout)}
            title="Про сайт, історія версій та команда"
          >
            <Info size={16} strokeWidth={1.75} />
            <span className="whitespace-nowrap text-[9.5px] tracking-[-0.02em]">Про сайт</span>
          </Link>

          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noreferrer"
            className={railItemClass(false)}
            title="Репозиторій GitHub"
          >
            <Github size={16} strokeWidth={1.75} />
            <span>GitHub</span>
          </a>
        </div>
      </aside>

      {/* Mobile Bottom Tab Bar (< 768px) */}
      <nav
        data-print-hide="true"
        aria-label="Мобільна навігація"
        className="liquid-glass-bar fixed inset-x-2.5 bottom-2.5 z-40 flex h-14 items-center gap-1 rounded-[14px] border px-1.5 md:hidden"
      >
        <Link to="/" className={mobileTabClass(isHome)}>
          <Home size={16} strokeWidth={1.75} />
          <span>Хаб</span>
        </Link>

        <button
          type="button"
          onClick={() => handleCourseClick(true)}
          className={mobileTabClass(isCourse)}
        >
          <FolderCode size={16} strokeWidth={1.75} />
          <span>Курс</span>
        </button>

        <Link to="/defenses" className={mobileTabClass(isDefenses)}>
          <CalendarClock size={16} strokeWidth={1.75} />
          <span>Захист</span>
        </Link>

        {canAccessAdmin && (
          <Link to="/admin" className={mobileTabClass(isAdmin)}>
            <Shield size={16} strokeWidth={1.75} />
            <span>Адмін</span>
          </Link>
        )}

        <Link
          to="/about"
          className={mobileTabClass(isAbout)}
          title="Про сайт, історія версій та команда"
        >
          <Info size={16} strokeWidth={1.75} />
          <span className="whitespace-nowrap text-[10px]">Про сайт</span>
        </Link>
      </nav>
    </>
  );
}
