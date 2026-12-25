import { Link } from 'react-router-dom';
import { ArrowLeft, CalendarClock, Lock, TableProperties } from 'lucide-react';
import { Badge, Button, GlassPanel } from '@/shared/ui';

export function DefensesPlaceholderPage() {
  return (
    <GlassPanel
      padding="lg"
      radius="lg"
      className="flex min-h-[calc(100vh-116px)] w-full flex-col justify-between gap-6 rounded-[12px]"
    >
      <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border-glass pb-4">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2">
            <Badge variant="warn">WAVE 1</Badge>
            <Badge variant="default">STATUS: SCHEDULED</Badge>
          </div>
          <h1 className="m-0 pt-1 font-mono text-lg font-bold tracking-tight text-text-main">
            ~/programming-concepts/defenses/
          </h1>
          <p className="m-0 font-sans text-sm text-text-muted">
            Електронна черга на захист практичних робіт та єдина таблиця оцінювання для
            викладачів з&apos;являться у Wave 1 після підключення бекенду FastAPI + Supabase.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
        <GlassPanel variant="subtle" padding="md" radius="md" className="flex flex-col gap-2">
          <div className="flex items-center gap-2 font-mono text-xs font-semibold text-accent">
            <CalendarClock size={15} strokeWidth={1.75} />
            <span>ATOMIC QUEUE (1 WORK = 1 TICKET)</span>
          </div>
          <p className="m-0 font-sans text-xs leading-relaxed text-text-muted">
            Транзакційне бронювання позицій у черзі з лінійним розрахунком орієнтовного
            часу захисту та експортом у Google Calendar / .ics.
          </p>
        </GlassPanel>

        <GlassPanel variant="subtle" padding="md" radius="md" className="flex flex-col gap-2">
          <div className="flex items-center gap-2 font-mono text-xs font-semibold text-accent">
            <Lock size={15} strokeWidth={1.75} />
            <span>KSE GOOGLE OAUTH</span>
          </div>
          <p className="m-0 font-sans text-xs leading-relaxed text-text-muted">
            Вхід виключно через університетські акаунти <code className="font-mono">@kse.org.ua</code>{' '}
            із прив&apos;язкою студентів до академічних груп та захистом приватності черги.
          </p>
        </GlassPanel>

        <GlassPanel variant="subtle" padding="md" radius="md" className="flex flex-col gap-2">
          <div className="flex items-center gap-2 font-mono text-xs font-semibold text-accent">
            <TableProperties size={15} strokeWidth={1.75} />
            <span>TEACHER GRADING TABLE</span>
          </div>
          <p className="m-0 font-sans text-xs leading-relaxed text-text-muted">
            Компактна таблиця проведення захисту з миттєвим перемиканням статусів і
            опційною інтеграцією Moodle API (in-memory токен).
          </p>
        </GlassPanel>
      </div>

      </div>

      <div className="flex items-center justify-between gap-3 border-t border-border-subtle pt-4">
        <span className="font-mono text-xs text-text-dim">
          [INFO] Навчальні курси вже доступні у відкритому режимі без авторизації.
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
