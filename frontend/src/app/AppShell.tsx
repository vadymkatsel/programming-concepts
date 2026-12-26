import { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@/features/auth';
import { cn } from '@/shared/lib/cn';
import { CourseDrawerProvider, useCourseDrawer } from '@/shared/lib/course-drawer';
import { ToolRail } from './ToolRail';
import { TopBar } from './TopBar';

function AppShellInner() {
  const location = useLocation();
  const { user } = useAuth();
  const { closeDrawer, setActiveCourseSlug, setPreferredCourseSlug } = useCourseDrawer();
  const isHome = location.pathname === '/' || location.pathname === '';

  useEffect(() => {
    closeDrawer();

    const courseMatch = location.pathname.match(/^\/courses\/([^/]+)/);
    if (courseMatch?.[1]) {
      setActiveCourseSlug(courseMatch[1]);
    }
  }, [location.pathname, closeDrawer, setActiveCourseSlug]);

  useEffect(() => {
    const slug = user?.group?.content_slug;
    if (slug) {
      setPreferredCourseSlug(slug);
    }
  }, [user?.group?.content_slug, setPreferredCourseSlug]);

  return (
    <div
      className={cn(
        'mx-auto flex w-full max-w-[1680px] flex-col gap-3.5 overflow-x-clip p-2.5 pb-[84px] sm:gap-4 sm:p-4 sm:pb-[84px] md:gap-5 md:p-5 md:pb-5',
        isHome ? 'min-h-screen md:h-screen md:overflow-hidden' : 'min-h-screen',
      )}
    >
      <TopBar />

      <div
        className={cn(
          'flex min-w-0 flex-1 gap-3.5 sm:gap-4 md:gap-5',
          isHome ? 'items-stretch md:min-h-0' : 'items-start',
        )}
      >
        <ToolRail />

        <main className={cn('min-w-0 flex-1', isHome && 'flex min-h-0 flex-col')}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export function AppShell() {
  return (
    <CourseDrawerProvider>
      <AppShellInner />
    </CourseDrawerProvider>
  );
}
