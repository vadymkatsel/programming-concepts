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
      className="pointer-events-none absolute inset-0 flex select-none flex-col gap-5 p-6 opacity-25 blur-[2.5px]"
    >
      <div className="flex items-center justify-between border-b border-border-glass pb-4">
        <div className="flex flex-col gap-2">
          <div className="h-4 w-48 rounded bg-bg-surface-hover" />
          <div className="h-3 w-72 max-w-[60vw] rounded bg-bg-surface" />
        </div>
        <div className="h-7 w-24 rounded-[6px] border border-border-glass bg-bg-surface" />
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {[
          { pos: '#01', time: '14:00', label: 'Практична №4 · Цикли' },
          { pos: '#02', time: '14:15', label: 'Практична №5 · Списки' },
          { pos: '#03', time: '14:30', label: 'Практична №6 · Словники' },
        ].map((slot) => (
          <div
            key={slot.pos}
            className="flex flex-col gap-2.5 rounded-[10px] border border-border-glass bg-bg-surface p-4"
          >
            <div className="flex items-center justify-between font-mono text-xs">
              <span className="font-bold text-accent">{slot.pos}</span>
              <span className="text-text-dim tabular-nums">~{slot.time}</span>
            </div>
            <div className="font-sans text-sm font-semibold text-text-main">{slot.label}</div>
            <div className="h-2.5 w-2/3 rounded bg-bg-surface-hover" />
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-2 rounded-[10px] border border-border-glass bg-bg-surface p-4">
        <div className="grid grid-cols-4 gap-3 border-b border-border-glass pb-2 font-mono text-[11px] text-text-dim">
          <span>ПОЗИЦІЯ</span>
          <span>~ЧАС</span>
          <span>РОБОТА</span>
          <span>СТАТУС</span>
        </div>
        {['#01 · 14:00', '#02 · 14:15', '#03 · 14:30', '#04 · 14:45'].map((row) => (
          <div key={row} className="grid grid-cols-4 items-center gap-3 py-2 font-mono text-xs">
            <span className="text-text-muted">{row.split(' · ')[0]}</span>
            <span className="text-text-dim">{row.split(' · ')[1]}</span>
            <div className="h-3 w-3/4 rounded bg-bg-surface-hover" />
            <div className="h-5 w-16 rounded-[6px] border border-border-glass bg-bg-panel-solid" />
          </div>
        ))}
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
              зʼявиться автоматично, щойно викладач додасть тебе до активної групи потоку.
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
