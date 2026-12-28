import { ArrowLeft, Loader2, User } from 'lucide-react';
import { Link } from 'react-router-dom';
import { LoginCard, useAuth } from '@/features/auth';
import { StudentDefensesWorkspace, TeacherDefensesWorkspace } from '@/features/defenses';
import { ALLOWED_DOMAIN_AT } from '@/shared/lib/config';
import { Badge, Button, GlassPanel } from '@/shared/ui';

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
        {/* Subtle blurred queue preview backdrop */}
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
        className="flex min-h-[calc(100vh-116px)] w-full flex-col justify-between gap-6 rounded-[12px]"
      >
        <div className="flex flex-col gap-6">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border-glass pb-4">
            <div className="flex min-w-0 flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="default">СЛУХАЧ БЕЗ ГРУПИ</Badge>
              </div>
              <h1 className="m-0 truncate pt-1 font-mono text-base font-bold tracking-tight text-text-main sm:text-lg">
                ~/programming-concepts/defenses/
              </h1>
              <p className="m-0 font-sans text-sm text-text-muted">
                Запис на захисти відкривається після прив&apos;язки акаунта до активної групи
                потоку.
              </p>
            </div>
          </div>

          <div className="flex max-w-[680px] flex-col gap-3 rounded-[10px] border border-border-glass border-l-[3px] border-l-accent bg-bg-panel-solid p-5">
            <div className="font-sans text-xs font-semibold text-text-main">
              Тебе ще не прив&apos;язано до активної групи потоку
            </div>
            <p className="m-0 font-sans text-sm leading-relaxed text-text-muted">
              Ти увійшов як <span className="font-medium text-text-main">Слухач</span> (
              <code className="font-mono text-xs">{user.email}</code>). Ти можеш вільно читати всі
              матеріали курсів і запускати Python у браузері, але електронна черга на захисти
              доступна лише студентам активних груп.
            </p>
            <p className="m-0 font-sans text-sm leading-relaxed text-text-muted">
              Якщо ти проходиш курс цього семестру — звернись до свого викладача, щоб додати тебе до
              групи.
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-2">
              <Link to="/profile" className="no-underline">
                <Button variant="secondary" size="sm">
                  <User size={13} strokeWidth={1.75} />
                  <span>Відкрити профіль</span>
                </Button>
              </Link>
              <Link to="/" className="no-underline">
                <Button variant="ghost" size="sm">
                  <ArrowLeft size={13} strokeWidth={1.75} />
                  <span>Повернутися до курсів</span>
                </Button>
              </Link>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-4">
          <span className="font-mono text-xs text-text-dim">
            [INFO] Прив&apos;язка до груп виконується викладачем або адміністратором курсу.
          </span>
          <Link to="/" className="no-underline">
            <Button variant="secondary" size="md">
              <ArrowLeft size={14} strokeWidth={1.75} />
              <span>До курсів</span>
            </Button>
          </Link>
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
