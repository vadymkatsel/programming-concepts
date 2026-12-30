import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CalendarClock,
  Code2,
  ExternalLink,
  GraduationCap,
} from 'lucide-react';
import { CourseCards } from '@/features/home/CourseCards';
import { TerminalFacts } from '@/features/home/TerminalFacts';
import { UpdateLog } from '@/features/home/UpdateLog';
import { GlassPanel } from '@/shared/ui';

interface LastModuleRecord {
  courseSlug: string;
  courseCode: string;
  moduleSlug: string;
  title: string;
}

const DEFAULT_LAST_MODULE: LastModuleRecord = {
  courseSlug: 'be',
  courseCode: 'BE',
  moduleSlug: 'index',
  title: 'Бізнес Економіка — Огляд курсу',
};

function readLastModule(): LastModuleRecord {
  try {
    const raw = localStorage.getItem('pc_last_module');
    if (!raw) return DEFAULT_LAST_MODULE;
    const parsed = JSON.parse(raw) as Partial<LastModuleRecord>;
    if (parsed.courseSlug && parsed.moduleSlug && parsed.title) {
      return {
        courseSlug: parsed.courseSlug,
        courseCode: parsed.courseCode ?? parsed.courseSlug.toUpperCase(),
        moduleSlug: parsed.moduleSlug,
        title: parsed.title,
      };
    }
  } catch {
    // Fallback to default
  }
  return DEFAULT_LAST_MODULE;
}

const EXTERNAL_QUICK_LINKS = [
  {
    label: 'KSE Moodle',
    sub: 'teaching.kse.org.ua',
    href: 'https://teaching.kse.org.ua',
    icon: GraduationCap,
  },
  {
    label: 'Eolymp',
    sub: 'Алгоритмічні задачі',
    href: 'https://www.eolymp.com',
    icon: Code2,
  },
] as const;

function QuickAccessPanel() {
  const lastModule = readLastModule();

  return (
    <GlassPanel
      padding="md"
      radius="lg"
      className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden"
    >
      <div className="flex shrink-0 items-baseline justify-between gap-2 border-b border-border-glass pb-2.5">
        <div className="flex items-baseline gap-2.5">
          <h2 className="m-0 font-sans text-[1rem] font-semibold tracking-tight text-text-main">
            Швидкий доступ
          </h2>
          <span className="font-mono text-xs text-text-dim">~/workspace</span>
        </div>
      </div>

      {/* Equal-height 3-row grid on desktop; clean natural stack on mobile */}
      <div className="flex min-w-0 flex-col gap-2.5 md:grid md:min-h-0 md:flex-1 md:grid-rows-3">
        {/* Row 1 (Primary subtle accent): Continue last module */}
        <Link
          to={`/courses/${lastModule.courseSlug}/${lastModule.moduleSlug}`}
          className="group flex h-full w-full min-w-0 items-center justify-between gap-3 rounded-[10px] border border-accent-border bg-accent-soft px-3.5 py-2.5 text-inherit no-underline transition-all duration-150 hover:border-accent hover:bg-accent-soft sm:px-4"
        >
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <BookOpen
              size={18}
              strokeWidth={1.8}
              className="shrink-0 text-accent drop-shadow-[0_0_8px_var(--accent-glow)]"
            />
            <div className="min-w-0 flex-1">
              <div className="font-mono text-[10.5px] uppercase tracking-wider text-text-muted">
                Продовжити · {lastModule.courseCode}
              </div>
              <div className="truncate font-sans text-[0.93rem] font-semibold text-text-main transition-colors group-hover:text-accent sm:text-[0.95rem]">
                {lastModule.title}
              </div>
            </div>
          </div>

          <ArrowRight
            size={16}
            strokeWidth={2}
            className="shrink-0 text-accent transition-transform duration-150 group-hover:translate-x-0.5"
          />
        </Link>

        {/* Row 2: Defenses */}
        <Link
          to="/defenses"
          className="group flex h-full w-full min-w-0 items-center justify-between gap-3 rounded-[10px] border border-border-glass bg-bg-surface px-3.5 py-2.5 text-inherit no-underline transition-colors duration-150 hover:border-border-glass-hover hover:bg-bg-surface-hover sm:px-4"
        >
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <CalendarClock
              size={17}
              strokeWidth={1.75}
              className="shrink-0 text-text-muted transition-colors group-hover:text-accent"
            />
            <div className="min-w-0 flex-1">
              <div className="truncate font-sans text-[0.92rem] font-semibold text-text-main transition-colors group-hover:text-accent">
                Запис на захист робіт
              </div>
              <div className="truncate font-mono text-[11px] text-text-dim">
                Черга тікетів · ~Час · Google Calendar
              </div>
            </div>
          </div>

          <ArrowUpRight
            size={15}
            strokeWidth={2}
            className="shrink-0 text-text-muted transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-accent"
          />
        </Link>

        {/* Row 3: 50/50 External Links (Moodle + Eolymp) */}
        <div className="grid h-full min-w-0 grid-cols-1 gap-2.5 sm:grid-cols-2">
          {EXTERNAL_QUICK_LINKS.map((item) => {
            const Icon = item.icon;
            return (
              <a
                key={item.label}
                href={item.href}
                target="_blank"
                rel="noreferrer"
                className="group flex h-full w-full min-w-0 items-center justify-between gap-2.5 rounded-[10px] border border-border-glass bg-bg-surface px-3.5 py-2.5 text-inherit no-underline transition-colors duration-150 hover:border-border-glass-hover hover:bg-bg-surface-hover"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <Icon
                    size={15}
                    strokeWidth={1.75}
                    className="shrink-0 text-text-muted transition-colors group-hover:text-text-main"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-sans text-[0.88rem] font-semibold text-text-main">
                      {item.label}
                    </div>
                    <div className="truncate font-mono text-[11px] text-text-dim">
                      {item.sub}
                    </div>
                  </div>
                </div>
                <ExternalLink
                  size={13}
                  strokeWidth={1.75}
                  className="shrink-0 text-text-dim transition-colors group-hover:text-text-main"
                />
              </a>
            );
          })}
        </div>
      </div>
    </GlassPanel>
  );
}

export function HomePage() {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5 md:h-full">
      {/* Extra top room so hover translateY(-4px) never clips */}
      <div data-tour="home.courses" className="shrink-0 pt-1 -mt-1">
        <CourseCards />
      </div>

      {/* 50/50 middle row: Update Log (calm, scrollable) + Quick Access */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 md:grid-cols-2">
        <UpdateLog />
        <QuickAccessPanel />
      </div>

      {/* Separate bottom Terminal Island inside Home */}
      <div className="shrink-0">
        <TerminalFacts />
      </div>
    </div>
  );
}
