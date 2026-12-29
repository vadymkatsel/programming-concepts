import { ArrowUpRight } from 'lucide-react';
import { useState } from 'react';
import { VersionMuseum } from '@/features/about';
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
    role: 'Лектор курсу',
    description:
      'Читає лекції, формує та погоджує програму курсу, а також рецензує навчальні матеріали.',
  },
  {
    initials: 'АГ',
    name: 'Адріана Григоришина',
    role: 'Контрибʼюторка практик',
    description:
      'Долучилася до підготовки окремих практичних модулів, прикладів і завдань для курсу.',
  },
];

const LEAD_RESPONSIBILITIES = [
  {
    title: 'Розробка',
    description:
      'Архітектура платформи, дизайн інтерфейсу, запуск Python у браузері та технічна інфраструктура.',
  },
  {
    title: 'Практики',
    description:
      'Укладання практичних занять, добірок задач і конспектів для курсів BE, EBD та Math.',
  },
  {
    title: 'Супровід і розвиток',
    description: 'Проведення занять, перевірка робіт і розвиток платформи за відгуками студентів.',
  },
] as const;

function LeadAvatar() {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[12px] border border-border-glass bg-bg-panel-solid font-mono text-sm font-semibold text-text-main">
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

export function AboutPage() {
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
            Про сайт
          </h1>
          <p className="m-0 font-sans text-sm text-text-muted">
            Навіщо створено платформу, як вона розвивалась і хто її підтримує.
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
        {/* Section 1: Asymmetric editorial spread (Dia-inspired, IDE typography) */}
        <section className="grid min-w-0 grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-10">
          <div className="flex min-w-0 flex-col gap-2.5">
            <h2 className="m-0 font-sans text-xs font-semibold tracking-[0.02em] text-text-dim uppercase">
              Коротко про проєкт
            </h2>
            <p className="m-0 font-sans text-[19px] leading-[1.38] font-medium tracking-[-0.02em] text-text-main sm:text-[21px]">
              Платформа виросла зі звичайної задачі — зібрати практики з кодом в одному місці{' '}
              <span className="text-accent">замість десятка різних сервісів.</span>
            </p>
          </div>

          <div className="flex min-w-0 flex-col gap-3">
            <p className="m-0 font-sans text-[14px] leading-[1.72] text-text-muted">
              На старті викладання стандартні інструменти швидко показали свої обмеження: Google
              Docs не підходить для роботи з кодом, Notion незручно інтегрувати в навчальний процес,
              а публікація в Moodle окремими PDF і посиланнями потребувала постійного ручного
              супроводу. Перший час виручали окремі документи на Quarto Pub, але стало зрозуміло, що
              такий підхід не масштабується.
            </p>
            <p className="m-0 font-sans text-[14px] leading-[1.72] text-text-muted">
              Так один курс виріс у власний сайт, згодом обʼєднав BE, EBD і Math, отримав темну
              тему, стрічку оновлень і можливість запускати Python прямо в браузері. Утім, із появою
              нових ідей дедалі частіше доводилося впиратися в архітектурні обмеження Quarto.
            </p>
            <p className="m-0 font-sans text-[14px] leading-[1.72] text-text-muted">
              Коли виникла потреба перенести запис на захисти з Google-таблиць у повноцінний
              вебінтерфейс, платформа перейшла на React, FastAPI та Supabase. Це дозволило поєднати
              навчальні матеріали з інтерактивними сервісами в одній системі.
            </p>
          </div>
        </section>

        {/* Section 2: Team & Authors */}
        <section className="flex min-w-0 flex-col gap-4 border-t border-border-subtle pt-6">
          <h2 className="m-0 font-sans text-xs font-semibold tracking-[0.02em] text-text-dim uppercase">
            Автори та команда
          </h2>

          {/* Lead Author (crisp matte card — top section owns the brand accent bar) */}
          <div className="flex min-w-0 flex-col gap-4 rounded-[10px] border border-border-glass bg-bg-surface p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3.5">
                <LeadAvatar />
                <div className="flex min-w-0 flex-col gap-0.5">
                  <h3 className="m-0 truncate font-sans text-base font-semibold tracking-[-0.01em] text-text-main sm:text-[17px]">
                    Вадим Кацель
                  </h3>
                  <span className="font-sans text-xs text-text-muted">
                    Автор платформи та практик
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

            <div className="grid grid-cols-1 gap-3.5 border-t border-border-subtle pt-3.5 sm:grid-cols-3 sm:gap-5">
              {LEAD_RESPONSIBILITIES.map((item) => (
                <div key={item.title} className="flex min-w-0 flex-col gap-0.5">
                  <span className="font-sans text-xs font-semibold text-text-main">
                    {item.title}
                  </span>
                  <p className="m-0 font-sans text-[13px] leading-relaxed text-text-muted">
                    {item.description}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Contributors */}
          <div className="flex min-w-0 flex-col gap-2.5">
            <h3 className="m-0 font-sans text-xs font-medium text-text-dim">Також долучилися</h3>

            <div className="grid grid-cols-1 items-stretch gap-3.5 sm:grid-cols-2">
              {CONTRIBUTORS.map((person) => (
                <div
                  key={person.name}
                  className="flex min-w-0 items-start gap-3 rounded-[10px] border border-border-glass bg-bg-surface p-3.5"
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] border border-border-glass bg-bg-panel-solid font-mono text-xs font-semibold text-text-main">
                    {person.initials}
                  </div>
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <h4 className="m-0 truncate font-sans text-sm font-semibold text-text-main">
                      {person.name}
                    </h4>
                    <span className="font-sans text-xs text-text-dim">{person.role}</span>
                    <p className="m-0 pt-1 font-sans text-[13px] leading-relaxed text-text-muted">
                      {person.description}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Section 3: Interactive Version Museum */}
        <section className="flex min-w-0 flex-col gap-4 border-t border-border-subtle pt-6">
          <div className="flex min-w-0 flex-col gap-1">
            <h2 className="m-0 font-sans text-xs font-semibold tracking-[0.02em] text-text-dim uppercase">
              Музей версій
            </h2>
            <p className="m-0 font-sans text-[13px] text-text-muted">
              Перемикай або тягни шкалу часу, порівнюй будь-яку версію з v3 або відкривай знімок на
              весь екран.
            </p>
          </div>

          <VersionMuseum />
        </section>

        {/* Minimal footer anchored to bottom */}
        <footer className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-4 font-sans text-xs text-text-dim">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[11px] text-text-dim">
            <span className="text-text-muted">Programming Concepts</span>
            <span className="h-3 w-px bg-border-glass" aria-hidden="true" />
            <span>Open-Source Pet Project</span>
          </div>
          <a
            href={ISSUES_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center gap-1 font-sans text-xs text-text-muted no-underline transition-colors hover:text-accent"
          >
            <span>Знайшов помилку або маєш ідею? Написати в Issues</span>
            <ArrowUpRight size={12} strokeWidth={1.75} />
          </a>
        </footer>
      </div>
    </GlassPanel>
  );
}
