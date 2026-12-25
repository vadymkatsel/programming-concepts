import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  BookOpenCheck,
  CalendarClock,
  SlidersHorizontal,
  User,
} from 'lucide-react';
import { Badge, Button, GlassPanel } from '@/shared/ui';

export function ProfilePlaceholderPage() {
  return (
    <GlassPanel
      padding="lg"
      radius="lg"
      className="flex min-h-[calc(100vh-116px)] w-full flex-col justify-between gap-6 rounded-[12px]"
    >
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border-glass pb-5">
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[10px] border border-border-glass bg-bg-surface text-text-muted">
              <User size={22} strokeWidth={1.75} />
            </div>
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="warn">WAVE 1 / P2</Badge>
                <Badge variant="default">GUEST MODE</Badge>
              </div>
              <h1 className="m-0 pt-0.5 font-mono text-lg font-bold tracking-tight text-text-main">
                ~/programming-concepts/profile
              </h1>
              <p className="m-0 font-sans text-sm text-text-muted">
                Персональний кабінет студента й викладача з авторизацією через Google OAuth (
                <code className="font-mono">@kse.org.ua</code>).
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
          <GlassPanel variant="subtle" padding="md" radius="md" className="flex flex-col gap-2">
            <div className="flex items-center gap-2 font-mono text-xs font-semibold text-accent">
              <CalendarClock size={15} strokeWidth={1.75} />
              <span>МОЇ ЗАХИСТИ</span>
            </div>
            <p className="m-0 font-sans text-xs leading-relaxed text-text-muted">
              Активні тікети в чергах, позиція, орієнтовний час старту, історія зданих робіт та
              кнопка експорту у Google Calendar.
            </p>
          </GlassPanel>

          <GlassPanel variant="subtle" padding="md" radius="md" className="flex flex-col gap-2">
            <div className="flex items-center gap-2 font-mono text-xs font-semibold text-accent">
              <BookOpenCheck size={15} strokeWidth={1.75} />
              <span>ПРОГРЕС ПО КУРСАХ</span>
            </div>
            <p className="m-0 font-sans text-xs leading-relaxed text-text-muted">
              Синхронізований трекінг пройдених модулів (BE, EBD, Math) та виконаних
              інтерактивних завдань (P2).
            </p>
          </GlassPanel>

          <GlassPanel variant="subtle" padding="md" radius="md" className="flex flex-col gap-2">
            <div className="flex items-center gap-2 font-mono text-xs font-semibold text-accent">
              <SlidersHorizontal size={15} strokeWidth={1.75} />
              <span>НАЛАШТУВАННЯ АКАУНТА</span>
            </div>
            <p className="m-0 font-sans text-xs leading-relaxed text-text-muted">
              Академічна група, роль доступу, параметри сесії та керування інтеграціями.
            </p>
          </GlassPanel>
        </div>

      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-4">
        <span className="font-mono text-xs text-text-dim">
          [INFO] Авторизація Google OAuth буде активована у Wave 1.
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
