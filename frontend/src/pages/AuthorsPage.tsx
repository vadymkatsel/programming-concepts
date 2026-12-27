import { ArrowUpRight } from 'lucide-react';
import { useState } from 'react';
import { GlassPanel } from '@/shared/ui';

const REPO_URL = 'https://github.com/vadymkatsel/programming-concepts';
const ISSUES_URL = `${REPO_URL}/issues`;

interface Contributor {
  initials: string;
  name: string;
  role: string;
  description: string;
}

const CONTRIBUTORS: readonly Contributor[] = [
  {
    initials: 'ЄК',
    name: 'Євгеній Козолуп',
    role: 'Лектор курсу · Погодження програми',
    description:
      'Читає лекції, погоджує програму та переглядає матеріали перед публікацією на платформі.',
  },
  {
    initials: 'АГ',
    name: 'Адріана Григоришина',
    role: 'Контрибʼюторка практик',
    description: 'Долучилася до підготовки окремих практичних матеріалів курсу.',
  },
];

const LEAD_RESPONSIBILITIES = [
  {
    title: 'Платформа',
    description: 'Архітектура порталу, дизайн-система, CI/CD та пайплайни рендеру з Pyodide.',
  },
  {
    title: 'Практикум',
    description: 'Семінарські матеріали, приклади коду та інтерактивні зошити для BE, EBD і Math.',
  },
  {
    title: 'Супровід',
    description: 'Асистентська підтримка студентів, оновлення контенту й технічна валідація.',
  },
] as const;

function LeadAvatar() {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[12px] border border-border-glass bg-bg-surface font-mono text-sm font-semibold text-text-main">
        ВК
      </div>
    );
  }

  return (
    <img
      src="https://github.com/vkatsel.png"
      alt="Вадим Кацель"
      width={48}
      height={48}
      onError={() => setFailed(true)}
      className="h-12 w-12 shrink-0 rounded-[12px] border border-border-glass object-cover"
    />
  );
}

export function AuthorsPage() {
  return (
    <GlassPanel
      padding="none"
      radius="lg"
      className="flex min-h-[calc(100vh-116px)] w-full min-w-0 flex-col rounded-[12px]"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border-glass px-5 py-5 sm:px-7">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="m-0 font-sans text-lg font-semibold tracking-[-0.015em] text-text-main sm:text-xl">
            Автори та команда
          </h1>
          <p className="m-0 font-sans text-sm text-text-muted">
            Хто створює, погоджує й підтримує матеріали Programming Concepts.
          </p>
        </div>

        <a
          href={REPO_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex shrink-0 items-center gap-1.5 font-mono text-xs text-text-muted no-underline transition-colors hover:text-accent"
        >
          <span>GitHub</span>
          <ArrowUpRight size={13} strokeWidth={1.75} />
        </a>
      </div>

      <div className="flex flex-1 flex-col gap-6 px-5 py-6 sm:px-7">
        {/* Lead Author (subtle left accent bar, no heavy boxed hero) */}
        <section className="flex min-w-0 flex-col gap-5 border-l-2 border-l-accent pl-4 sm:pl-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3.5">
              <LeadAvatar />
              <div className="flex min-w-0 flex-col gap-0.5">
                <h2 className="m-0 truncate font-sans text-base font-semibold tracking-[-0.01em] text-text-main sm:text-[17px]">
                  Вадим Кацель
                </h2>
                <span className="font-sans text-xs text-text-muted">
                  Автор платформи та практичних матеріалів
                </span>
              </div>
            </div>

            <a
              href="https://github.com/vkatsel"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex shrink-0 items-center gap-1 font-mono text-xs text-text-dim no-underline transition-colors hover:text-accent"
            >
              <span>@vkatsel</span>
              <ArrowUpRight size={12} strokeWidth={1.75} />
            </a>
          </div>

          <div className="grid grid-cols-1 gap-4 border-t border-border-subtle pt-4 sm:grid-cols-3 sm:gap-5">
            {LEAD_RESPONSIBILITIES.map((item) => (
              <div key={item.title} className="flex min-w-0 flex-col gap-1">
                <span className="font-sans text-xs font-semibold text-text-main">{item.title}</span>
                <p className="m-0 font-sans text-[13px] leading-relaxed text-text-muted">
                  {item.description}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Contributors */}
        <section className="flex min-w-0 flex-col gap-3.5 border-t border-border-subtle pt-6">
          <h2 className="m-0 font-sans text-xs font-semibold tracking-[0.02em] text-text-dim uppercase">
            Також долучилися
          </h2>

          <div className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2">
            {CONTRIBUTORS.map((person) => (
              <div
                key={person.name}
                className="flex min-w-0 items-start gap-3.5 rounded-[10px] border border-border-glass bg-bg-surface p-4"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-border-glass bg-bg-panel-solid font-mono text-xs font-semibold text-text-main">
                  {person.initials}
                </div>
                <div className="flex min-w-0 flex-col gap-1">
                  <div className="flex flex-col gap-0.5">
                    <h3 className="m-0 truncate font-sans text-sm font-semibold text-text-main">
                      {person.name}
                    </h3>
                    <span className="font-sans text-xs text-text-dim">{person.role}</span>
                  </div>
                  <p className="m-0 pt-1 font-sans text-[13px] leading-relaxed text-text-muted">
                    {person.description}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Quiet project footer anchored to bottom */}
        <footer className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-4 font-sans text-xs text-text-dim">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-mono text-[11px] text-text-muted">BE · EBD · Math</span>
            <span aria-hidden="true">·</span>
            <span>Python у браузері</span>
            <span aria-hidden="true">·</span>
            <span>Відкритий контент</span>
          </div>

          <a
            href={ISSUES_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center gap-1 font-sans text-xs text-text-muted no-underline transition-colors hover:text-accent"
          >
            <span>Знайшов помилку? Написати в Issues</span>
            <ArrowUpRight size={12} strokeWidth={1.75} />
          </a>
        </footer>
      </div>
    </GlassPanel>
  );
}
