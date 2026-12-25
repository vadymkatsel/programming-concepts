import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarRange,
  Layers,
  Shield,
  Users,
} from 'lucide-react';
import { Badge, Button, GlassPanel } from '@/shared/ui';

const ADMIN_SECTIONS = [
  {
    slug: 'sessions',
    title: 'Сесії захистів',
    badge: 'TEACHER / SUPERADMIN',
    icon: CalendarRange,
    description:
      'Створення та відкриття сесій захисту, компактна таблиця черги в реальному часі, перемикання статусів (active / completed / failed) і опційна інтеграція Moodle API.',
  },
  {
    slug: 'courses',
    title: 'Курси та модулі',
    badge: 'TEACHER / SUPERADMIN',
    icon: Layers,
    description:
      'Керування порядком модулів у силабусі, перемикання видимості (is_visible) для студентів і прив’язка практичних завдань до Moodle Assignment ID.',
  },
  {
    slug: 'groups',
    title: 'Групи й ролі',
    badge: 'SUPERADMIN',
    icon: Users,
    description:
      'CRUD академічних груп, імпорт списків студентів із Moodle CSV, керування ролями (student / teacher / superadmin) та whitelist зовнішніх email.',
  },
] as const;

export function AdminPlaceholderPage() {
  return (
    <GlassPanel
      padding="lg"
      radius="lg"
      className="flex min-h-[calc(100vh-116px)] w-full flex-col justify-between gap-6 rounded-[12px] border-accent-border"
    >
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border-glass pb-5">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] border border-accent-border bg-accent-soft text-accent">
              <Shield size={20} strokeWidth={1.75} />
            </div>
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="accent">ENGINE ROOM</Badge>
                <Badge variant="warn">PREVIEW // WAVE 1 RBAC</Badge>
              </div>
              <h1 className="m-0 pt-0.5 font-mono text-lg font-bold tracking-tight text-text-main">
                ~/programming-concepts/admin/
              </h1>
              <p className="m-0 font-sans text-sm text-text-muted">
                Машинне відділення платформи для викладачів та адміністраторів. У Wave 1 доступ
                буде обмежений ролями <code className="font-mono">teacher</code> та{' '}
                <code className="font-mono">superadmin</code>.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {ADMIN_SECTIONS.map((section) => {
            const Icon = section.icon;
            return (
              <GlassPanel
                key={section.slug}
                variant="subtle"
                padding="md"
                radius="md"
                className="flex flex-col justify-between gap-3"
              >
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 font-mono text-xs font-semibold text-accent">
                      <Icon size={15} strokeWidth={1.75} />
                      <span>/{section.slug}</span>
                    </span>
                    <Badge variant="default" className="text-[10px]">
                      {section.badge}
                    </Badge>
                  </div>
                  <h2 className="m-0 font-sans text-base font-bold tracking-tight text-text-main">
                    {section.title}
                  </h2>
                  <p className="m-0 font-sans text-xs leading-relaxed text-text-muted">
                    {section.description}
                  </p>
                </div>

                <div className="border-t border-border-subtle pt-2.5 font-mono text-[11px] text-text-dim">
                  [PENDING BACKEND API]
                </div>
              </GlassPanel>
            );
          })}
        </div>

      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-4">
        <span className="font-mono text-xs text-text-dim">
          [SCOPE] Окремий контекст із поверненням на сайт через TopBar.
        </span>
        <Link to="/" className="no-underline">
          <Button variant="secondary" size="md">
            <ArrowLeft size={14} strokeWidth={1.75} />
            <span>Повернутися до сайту</span>
          </Button>
        </Link>
      </div>
    </GlassPanel>
  );
}
