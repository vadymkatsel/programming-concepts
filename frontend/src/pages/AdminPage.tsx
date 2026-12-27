import { ArrowLeft, ShieldAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AdminWorkspace } from '@/features/admin';
import { LoginCard, useAuth } from '@/features/auth';
import { Button, GlassPanel } from '@/shared/ui';

export function AdminPage() {
  const { session, user, loading } = useAuth();

  if (loading) {
    return (
      <GlassPanel
        padding="lg"
        radius="lg"
        className="flex min-h-[calc(100vh-116px)] w-full items-center justify-center rounded-[12px]"
      >
        <span className="font-mono text-xs text-text-dim">Завантаження панелі керування...</span>
      </GlassPanel>
    );
  }

  if (!session || !user) {
    return (
      <GlassPanel
        padding="lg"
        radius="lg"
        className="flex min-h-[calc(100vh-116px)] w-full items-center justify-center rounded-[12px]"
      >
        <LoginCard showCoursesLink={false} />
      </GlassPanel>
    );
  }

  if (user.role === 'student') {
    return (
      <GlassPanel
        padding="lg"
        radius="lg"
        className="flex min-h-[calc(100vh-116px)] w-full flex-col items-center justify-center gap-4 rounded-[12px] text-center"
      >
        <div className="flex h-11 w-11 items-center justify-center rounded-[10px] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]">
          <ShieldAlert size={20} strokeWidth={1.75} />
        </div>
        <div className="flex max-w-sm flex-col gap-1">
          <h1 className="m-0 font-mono text-sm font-bold text-text-main">Доступ обмежено (403)</h1>
          <p className="m-0 font-sans text-xs leading-relaxed text-text-muted">
            Панель керування доступна лише викладачам та адміністраторам курсу.
          </p>
        </div>
        <Link to="/" className="no-underline">
          <Button variant="secondary" size="md">
            <ArrowLeft size={14} strokeWidth={1.75} />
            <span>На головну</span>
          </Button>
        </Link>
      </GlassPanel>
    );
  }

  return <AdminWorkspace user={user} />;
}
