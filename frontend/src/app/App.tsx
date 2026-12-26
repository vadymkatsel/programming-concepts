import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '@/features/auth';
import { AdminPlaceholderPage } from '@/pages/AdminPlaceholderPage';
import { AuthorsPage } from '@/pages/AuthorsPage';
import { CoursePage } from '@/pages/CoursePage';
import { DefensesPlaceholderPage } from '@/pages/DefensesPlaceholderPage';
import { HomePage } from '@/pages/HomePage';
import { ProfilePlaceholderPage } from '@/pages/ProfilePlaceholderPage';
import { AppShell } from './AppShell';
import { ThemeProvider } from './ThemeContext';

export function App() {
  return (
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
              <Route path="/admin" element={<AdminPlaceholderPage />} />
              <Route path="/admin/*" element={<AdminPlaceholderPage />} />
              <Route path="/authors" element={<AuthorsPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}
