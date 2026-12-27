import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '@/features/auth';
import { AdminPage } from '@/pages/AdminPage';
import { AuthorsPage } from '@/pages/AuthorsPage';
import { CoursePage } from '@/pages/CoursePage';
import { DefensesPlaceholderPage } from '@/pages/DefensesPlaceholderPage';
import { HomePage } from '@/pages/HomePage';
import { ProfilePlaceholderPage } from '@/pages/ProfilePlaceholderPage';
import { AppShell } from './AppShell';
import { ThemeProvider } from './ThemeContext';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <BrowserRouter basename={import.meta.env.BASE_URL}>
            <Routes>
              <Route element={<AppShell />}>
                <Route path="/" element={<HomePage />} />
                <Route path="/courses/:slug" element={<CoursePage />} />
                <Route path="/courses/:slug/*" element={<CoursePage />} />
                <Route path="/defenses" element={<DefensesPlaceholderPage />} />
                <Route path="/profile" element={<ProfilePlaceholderPage />} />
                <Route path="/admin" element={<AdminPage />} />
                <Route path="/admin/*" element={<AdminPage />} />
                <Route path="/authors" element={<AuthorsPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
