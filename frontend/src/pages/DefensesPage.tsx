import { BookOpen, Loader2, User } from 'lucide-react';
import { Link } from 'react-router-dom';
import { LoginCard, useAuth } from '@/features/auth';
import { StudentDefensesWorkspace, TeacherDefensesWorkspace } from '@/features/defenses';
import { ALLOWED_DOMAIN_AT } from '@/shared/lib/config';
import { Button, GlassPanel } from '@/shared/ui';

function DefensesQueueBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 flex select-none flex-col gap-5 p-5 opacity-25 blur-[2.5px] sm:p-6"
    >
      {/* Header matching logged-in /defenses */}
      <div className="flex items-start justify-between gap-4 border-b border-border-glass pb-4">
        <div className="flex flex-col gap-2">
          <div className="h-3 w-20 rounded bg-accent/40" />
          <div className="h-5 w-44 rounded bg-bg-surface-hover" />
          <div className="h-3 w-72 max-w-[60vw] rounded bg-bg-surface" />
        </div>
        <div className="h-8 w-28 shrink-0 rounded-[7px] border border-border-glass bg-bg-surface" />
      </div>

      {/* 2-column student defenses workspace silhouette */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(280px,0.75fr)]">
        {/* Left column: My tickets + Open sessions */}
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2.5">
            <div className="h-3 w-28 rounded bg-bg-surface-hover" />
            {[
              { pos: '#1', time: '~15:00', title: 'Assignment 1' },
              { pos: '#2', time: '~15:10', title: 'Assignment 2' },
            ].map((ticket) => (
              <div
                key={ticket.pos}
                className="flex items-center justify-between gap-3 rounded-[10px] border border-border-glass bg-bg-panel-solid px-4 py-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="inline-flex h-6 items-center rounded-[6px] border border-accent-border bg-accent-soft px-2 font-mono text-[11px] font-bold text-accent">
                    {ticket.pos}
                  </span>
                  <div className="flex flex-col gap-1">
                    <span className="font-sans text-xs font-semibold text-text-main">
                      {ticket.title}
                    </span>
                    <span className="font-mono text-[10.5px] text-text-dim">{ticket.time}</span>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <div className="h-6 w-20 rounded-[6px] border border-border-glass bg-bg-surface" />
                  <div className="h-6 w-12 rounded-[6px] border border-border-glass bg-bg-surface" />
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-col gap-2.5">
            <div className="h-3 w-32 rounded bg-bg-surface-hover" />
            {[
              { title: 'Захист · 30 груд.', free: 'Вільно 4 / 12' },
              { title: 'Захист · 06 січ.', free: 'Вільно 10 / 12' },
            ].map((sess) => (
              <div
                key={sess.title}
                className="flex flex-col gap-2.5 rounded-[10px] border border-border-glass bg-bg-surface p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-sans text-sm font-semibold text-text-main">
                    {sess.title}
                  </span>
                  <span className="rounded-[6px] border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-2 py-0.5 font-mono text-[10px] text-[var(--status-success-fg)]">
                    {sess.free}
                  </span>
                </div>
                <div className="h-2.5 w-2/3 rounded bg-bg-surface-hover" />
                <div className="h-7 w-28 rounded-[6px] bg-accent/35" />
              </div>
            ))}
          </div>
        </div>

        {/* Right column: Assignments progress card */}
        <div className="flex flex-col gap-3 rounded-[10px] border border-border-glass bg-bg-surface p-4">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[11px] font-semibold tracking-wider text-text-dim uppercase">
              Прогрес робіт
            </span>
            <span className="font-mono text-xs text-text-muted tabular-nums">3 / 5</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-bg-panel-solid">
            <div className="h-full w-3/5 rounded-full bg-accent/60" />
          </div>
          <div className="flex flex-col divide-y divide-border-subtle pt-1">
            {[
              { title: 'Assignment 1', grade: '10 / 10' },
              { title: 'Assignment 2', grade: '9 / 10' },
              { title: 'Assignment 3', grade: 'У черзі' },
              { title: 'Assignment 4', grade: '—' },
              { title: 'Assignment 5', grade: '—' },
            ].map((item) => (
              <div key={item.title} className="flex items-center justify-between gap-2 py-2.5">
                <span className="font-sans text-xs text-text-main">{item.title}</span>
                <span className="font-mono text-[11px] text-text-muted tabular-nums">
                  {item.grade}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function DefensesPage() {
  const { session, user, loading } = useAuth();

  if (loading && !user) {
    return (
      <GlassPanel
        padding="lg"
        radius="lg"
        className="flex min-h-[calc(100vh-116px)] w-full items-center justify-center rounded-[12px]"
      >
        <div className="flex items-center gap-2.5 font-sans text-xs text-text-muted">
          <Loader2 size={15} strokeWidth={1.75} className="animate-spin text-accent" />
          <span>Завантаження розділу захистів...</span>
        </div>
      </GlassPanel>
    );
  }

  // 1. Guest state: blurred queue skeleton backdrop + clean centered LoginCard
  if (!session || !user) {
    return (
      <GlassPanel
        padding="lg"
        radius="lg"
        className="relative flex min-h-[calc(100vh-116px)] w-full flex-col items-center justify-center overflow-hidden rounded-[12px] p-4 sm:p-6"
      >
        <DefensesQueueBackdrop />

        {/* Crisp centered LoginCard */}
        <LoginCard
          title="Запис на захисти"
          description={`Увійди через корпоративну пошту ${ALLOWED_DOMAIN_AT}, щоб бачити відкриті сесії своєї групи та займати місце в черзі.`}
          className="relative z-10 shadow-[0_18px_48px_rgba(0,0,0,0.35)]"
        />
      </GlassPanel>
    );
  }

  // 2. Signed-in student WITHOUT assigned group ("Слухач без групи")
  if (user.role === 'student' && !user.has_group) {
    return (
      <GlassPanel
        padding="lg"
        radius="lg"
        className="relative flex min-h-[calc(100vh-116px)] w-full flex-col items-center justify-center overflow-hidden rounded-[12px] p-4 sm:p-6"
      >
        <DefensesQueueBackdrop />

        <div className="relative z-10 flex w-full max-w-[440px] flex-col gap-4 rounded-[12px] border border-border-glass bg-bg-panel-solid p-5 shadow-[0_18px_48px_rgba(0,0,0,0.35)] sm:p-6">
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2 font-mono text-[11px] font-semibold tracking-wide text-accent uppercase">
              <span
                aria-hidden="true"
                className="inline-block h-1.5 w-1.5 rounded-full bg-accent"
              />
              <span>РЕЖИМ СЛУХАЧА</span>
            </div>
            <h1 className="m-0 font-sans text-base font-semibold tracking-tight text-text-main">
              Черга захистів поки недоступна
            </h1>
            <p className="m-0 font-sans text-xs leading-relaxed text-text-muted sm:text-[13px]">
              Усі матеріали курсів та запуск Python у браузері вже відкриті для тебе. Запис у чергу
              зʼявиться автоматично, щойно викладач додасть тебе до активної групи курсу.
            </p>
          </div>

          <div className="flex min-w-0 items-center justify-between gap-2 rounded-[8px] border border-border-subtle bg-bg-surface px-3 py-2">
            <div className="flex min-w-0 items-center gap-2">
              <User size={14} strokeWidth={1.75} className="shrink-0 text-text-dim" />
              <span className="min-w-0 truncate font-mono text-xs text-text-main">
                {user.email}
              </span>
            </div>
            <span className="shrink-0 font-mono text-[11px] text-text-dim">Без групи</span>
          </div>

          <div className="flex flex-col gap-2 pt-1 sm:flex-row">
            <Link to="/" className="w-full no-underline sm:flex-1">
              <Button variant="primary" size="md" className="w-full justify-center">
                <BookOpen size={14} strokeWidth={1.75} />
                <span>До курсів</span>
              </Button>
            </Link>
            <Link to="/profile" className="w-full no-underline sm:flex-1">
              <Button variant="secondary" size="md" className="w-full justify-center">
                <User size={14} strokeWidth={1.75} />
                <span>Відкрити профіль</span>
              </Button>
            </Link>
          </div>
        </div>
      </GlassPanel>
    );
  }

  // 3. Teacher / Superadmin workspace (P0-07)
  if (user.role === 'teacher' || user.role === 'superadmin') {
    return <TeacherDefensesWorkspace />;
  }

  // 4. Student workspace — active group or archived graduate history (P0-08)
  return <StudentDefensesWorkspace />;
}
