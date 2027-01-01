import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { lazy, type ReactNode, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from '@/features/auth';
import { HomePage } from '@/pages/HomePage';
import { MoodleTokenProvider } from '@/shared/moodle';
import { GlassPanel } from '@/shared/ui';
import { AppShell } from './AppShell';
import { ThemeProvider } from './ThemeContext';

const AboutPage = lazy(() => import('@/pages/AboutPage').then((m) => ({ default: m.AboutPage })));
const AdminPage = lazy(() => import('@/pages/AdminPage').then((m) => ({ default: m.AdminPage })));
const CoursePage = lazy(() =>
  import('@/pages/CoursePage').then((m) => ({ default: m.CoursePage })),
);
const DefensesPage = lazy(() =>
  import('@/pages/DefensesPage').then((m) => ({ default: m.DefensesPage })),
);
const ProfilePage = lazy(() =>
  import('@/pages/ProfilePage').then((m) => ({ default: m.ProfilePage })),
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function RouteFallback() {
  return (
    <GlassPanel
      padding="md"
      radius="lg"
      className="flex min-h-[calc(100vh-116px)] items-center justify-center rounded-[12px]"
    >
      <div className="flex items-center gap-2 font-mono text-xs text-text-muted">
        <Loader2 size={14} strokeWidth={2} className="animate-spin text-accent" />
        <span>Завантаження...</span>
      </div>
    </GlassPanel>
  );
}

function MoodleAuthBridge({ children }: { children: ReactNode }) {
  const { session, user } = useAuth();
  const isStaff = Boolean(
    session && user && (user.role === 'teacher' || user.role === 'superadmin'),
  );
  return (
    <MoodleTokenProvider userId={user?.id ?? null} isStaff={isStaff}>
      {children}
    </MoodleTokenProvider>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <MoodleAuthBridge>
            <BrowserRouter basename={import.meta.env.BASE_URL}>
              <Routes>
                <Route element={<AppShell />}>
                  <Route path="/" element={<HomePage />} />
                  <Route
                    path="/courses/:slug"
                    element={
                      <Suspense fallback={<RouteFallback />}>
                        <CoursePage />
                      </Suspense>
                    }
                  />
                  <Route
                    path="/courses/:slug/*"
                    element={
                      <Suspense fallback={<RouteFallback />}>
                        <CoursePage />
                      </Suspense>
                    }
                  />
                  <Route
                    path="/defenses"
                    element={
                      <Suspense fallback={<RouteFallback />}>
                        <DefensesPage />
                      </Suspense>
                    }
                  />
                  <Route
                    path="/profile"
                    element={
                      <Suspense fallback={<RouteFallback />}>
                        <ProfilePage />
                      </Suspense>
                    }
                  />
                  <Route
                    path="/admin"
                    element={
                      <Suspense fallback={<RouteFallback />}>
                        <AdminPage />
                      </Suspense>
                    }
                  />
                  <Route
                    path="/admin/*"
                    element={
                      <Suspense fallback={<RouteFallback />}>
                        <AdminPage />
                      </Suspense>
                    }
                  />
                  <Route
                    path="/about"
                    element={
                      <Suspense fallback={<RouteFallback />}>
                        <AboutPage />
                      </Suspense>
                    }
                  />
                  <Route path="/authors" element={<Navigate to="/about" replace />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Route>
              </Routes>
            </BrowserRouter>
          </MoodleAuthBridge>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
