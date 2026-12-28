import {
  ArrowLeft,
  CalendarClock,
  Compass,
  Loader2,
  Lock,
  Shield,
  TableProperties,
  User,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { LoginCard, useAuth, useOnboarding } from '@/features/auth';
import { ALLOWED_DOMAIN_AT } from '@/shared/lib/config';
import { Badge, Button, GlassPanel } from '@/shared/ui';

export function DefensesPage() {
  const { session, user, loading } = useAuth();
  const { openOnboarding } = useOnboarding();

  if (loading && !user) {
    return (
      <GlassPanel
        padding="lg"
        radius="lg"
        className="flex min-h-[calc(100vh-116px)] w-full items-center justify-center rounded-[12px]"
      >
        <div className="flex items-center gap-2.5 font-mono text-xs text-text-muted">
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

  // 2a. Signed-in graduate from an archived stream (read-only history, no new bookings)
  if (user.role === 'student' && user.group?.is_archived) {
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
                <Badge variant="success">КУРС ЗАВЕРШЕНО</Badge>
                <Badge variant="default">ГРУПА: {user.group.name}</Badge>
              </div>
              <h1 className="m-0 truncate pt-1 font-mono text-base font-bold tracking-tight text-text-main sm:text-lg">
                ~/programming-concepts/defenses/
              </h1>
              <p className="m-0 font-sans text-sm text-text-muted">
                Потік твоєї групи вже архівовано — запис на нові захисти закритий, але матеріали
                курсу та твоя історія результатів лишаються доступними для перегляду.
              </p>
            </div>
          </div>

          <div className="flex max-w-[680px] flex-col gap-3 rounded-[10px] border border-border-glass border-l-[3px] border-l-[var(--status-success-fg)] bg-bg-panel-solid p-5">
            <div className="font-mono text-xs font-semibold text-text-main">
              Режим перегляду історії ({user.group.name})
            </div>
            <p className="m-0 font-sans text-sm leading-relaxed text-text-muted">
              У Wave 2 / P1 тут відображатиметься твоя read-only історія захищених практичних робіт
              та оцінок. Якщо ти переслуховуєш курс у новому семестрі — викладач переведе тебе в
              активну групу.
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
            [ARCHIVE] Доступ до всіх навчальних матеріалів збережено без обмежень.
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

  // 2b. Signed-in student WITHOUT assigned group ("Слухач без групи")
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
            <div className="font-mono text-xs font-semibold text-text-main">
              Тебе ще не прив&apos;язано до активної групи потоку
            </div>
            <p className="m-0 font-sans text-sm leading-relaxed text-text-muted">
              Ти увійшов як <span className="font-medium text-text-main">Слухач</span> (
              <code className="font-mono text-xs">{user.email}</code>). Ти можеш вільно читати всі
              матеріали курсів і запускати Python у браузері, але електронна черга на захисти
              доступна лише студентам активних груп.
            </p>
            <p className="m-0 font-sans text-sm leading-relaxed text-text-muted">
              Якщо ти проходиш курс цього семестру — звернись до свого викладача, щоб додати тебе
              до групи.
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

  // 3. Signed-in student WITH group OR teacher / superadmin: Wave 2 preview with live context
  const isStaff = user.role === 'teacher' || user.role === 'superadmin';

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
              <Badge variant="warn">WAVE 2</Badge>
              {isStaff ? (
                <Badge variant="accent">
                  {user.role === 'superadmin' ? 'СУПЕРАДМІН' : 'ВИКЛАДАЧ'}
                </Badge>
              ) : (
                user.group && <Badge variant="success">ГРУПА: {user.group.name}</Badge>
              )}
            </div>
            <h1 className="m-0 truncate pt-1 font-mono text-base font-bold tracking-tight text-text-main sm:text-lg">
              ~/programming-concepts/defenses/
            </h1>
            <p className="m-0 max-w-[74ch] font-sans text-sm text-text-muted">
              {isStaff
                ? `Профіль викладача підтверджено (${user.full_name}). Створення сесій захисту та компактна таблиця оцінювання стануть доступними у Wave 2.`
                : `Тебе розпізнано у групі ${user.group?.name ?? ''}${user.group?.teachers.length ? ` (викладач: ${user.group.teachers.map((t) => t.full_name).join(', ')})` : ''}. Запис на відкриті сесії захисту запрацює у Wave 2.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" size="sm" onClick={openOnboarding}>
              <Compass size={13} strokeWidth={1.75} />
              <span>Гайд по захистах</span>
            </Button>
            {isStaff && (
              <Link to="/admin" className="no-underline">
                <Button variant="secondary" size="sm">
                  <Shield size={13} strokeWidth={1.75} />
                  <span>Адмін-панель</span>
                </Button>
              </Link>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
          <GlassPanel variant="subtle" padding="md" radius="md" className="flex flex-col gap-2">
            <div className="flex items-center gap-2 font-mono text-xs font-semibold text-accent">
              <CalendarClock size={15} strokeWidth={1.75} />
              <span>ATOMIC QUEUE (1 WORK = 1 TICKET)</span>
            </div>
            <p className="m-0 font-sans text-xs leading-relaxed text-text-muted">
              Транзакційне бронювання позицій у черзі з лінійним розрахунком орієнтовного часу
              захисту та експортом у Google Calendar / .ics.
            </p>
          </GlassPanel>

          <GlassPanel variant="subtle" padding="md" radius="md" className="flex flex-col gap-2">
            <div className="flex items-center gap-2 font-mono text-xs font-semibold text-accent">
              <Lock size={15} strokeWidth={1.75} />
              <span>GROUP-SCOPED ACCESS</span>
            </div>
            <p className="m-0 font-sans text-xs leading-relaxed text-text-muted">
              {isStaff
                ? `Доступ до сесій закріплених груп (${user.teacher_groups.length > 0 ? user.teacher_groups.map((g) => g.name).join(', ') : 'усі групи потоку'}).`
                : `Тобі відображатимуться лише відкриті сесії для групи ${user.group?.name ?? ''} із захистом приватності черги.`}
            </p>
          </GlassPanel>

          <GlassPanel variant="subtle" padding="md" radius="md" className="flex flex-col gap-2">
            <div className="flex items-center gap-2 font-mono text-xs font-semibold text-accent">
              <TableProperties size={15} strokeWidth={1.75} />
              <span>TEACHER GRADING TABLE</span>
            </div>
            <p className="m-0 font-sans text-xs leading-relaxed text-text-muted">
              Компактна таблиця проведення захисту з миттєвим перемиканням статусів і опційною
              інтеграцією Moodle API (in-memory токен).
            </p>
          </GlassPanel>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-4">
        <span className="font-mono text-xs text-text-dim">
          [READY] Авторизація активна · очікуємо запуск сесій у Wave 2.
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
