import { useState } from 'react';
import { BookOpen, Code2, Zap } from 'lucide-react';
import { Badge, GlassPanel } from '@/shared/ui';

function LeadAvatar() {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-accent-border bg-accent-soft font-mono text-lg font-bold text-accent">
        В
      </div>
    );
  }

  return (
    <img
      src="https://github.com/vkatsel.png"
      alt="Вадим Кацель"
      width={56}
      height={56}
      onError={() => setFailed(true)}
      className="h-14 w-14 shrink-0 rounded-full border border-accent-border object-cover"
    />
  );
}

export function AuthorsPage() {
  return (
    <GlassPanel
      padding="lg"
      radius="lg"
      className="flex min-h-[calc(100vh-116px)] w-full flex-col gap-5 rounded-[12px]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-glass pb-4">
        <div className="flex flex-col gap-1">
          <h1 className="m-0 break-all font-mono text-base font-bold tracking-tight text-text-main sm:break-normal sm:text-lg">
            ~/programming-concepts/authors.md
          </h1>
          <p className="m-0 font-sans text-sm text-text-muted">
            Команда розробників, авторів контенту та контриб&apos;юторів курсу.
          </p>
        </div>

        <Badge variant="warn">
          <span className="text-text-dim">TEAM:</span>
          <span>3 Members</span>
        </Badge>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.15fr_1fr]">
        {/* Lead Architect */}
        <GlassPanel
          variant="interactive"
          padding="md"
          radius="lg"
          className="flex flex-col justify-between gap-5 border-accent-border"
        >
          <div className="flex flex-col gap-4">
            <div className="flex items-start gap-3.5">
              <LeadAvatar />
              <div className="flex min-w-0 flex-col items-start gap-1.5">
                <h2 className="m-0 font-sans text-lg font-bold leading-tight text-text-main">
                  Вадим Кацель
                </h2>
                <Badge variant="warn" className="max-w-full whitespace-normal text-left leading-snug">
                  <Zap size={12} strokeWidth={2.2} className="shrink-0" />
                  <span>Project Creator &amp; Lead Architect</span>
                </Badge>
              </div>
            </div>

            <ul className="m-0 flex list-none flex-col gap-3 border-t border-border-glass pt-4 pl-0 font-sans text-sm leading-relaxed text-text-muted">
              <li className="flex items-start gap-2.5">
                <span className="font-mono text-accent">&gt;</span>
                <span>
                  <strong className="font-semibold text-text-main">
                    Платформа &amp; Інфраструктура:
                  </strong>{' '}
                  архітектура порталу, налаштування пайплайнів рендеру, дизайн-системи та
                  CI/CD автоматизація.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="font-mono text-accent">&gt;</span>
                <span>
                  <strong className="font-semibold text-text-main">
                    Практичні заняття:
                  </strong>{' '}
                  розробка семінарських матеріалів, інтерактивних завдань і практичних
                  зошитів (BE, EBD, Math).
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="font-mono text-accent">&gt;</span>
                <span>
                  <strong className="font-semibold text-text-main">
                    Супровід &amp; Контроль:
                  </strong>{' '}
                  асистентська підтримка, технічна валідація коду та актуалізація
                  навчального контенту.
                </span>
              </li>
            </ul>
          </div>

          <div className="flex flex-wrap gap-2 border-t border-border-subtle pt-3.5">
            <Badge variant="accent">Platform Architecture</Badge>
            <Badge variant="warn">Teaching Assistant</Badge>
            <Badge variant="info">Automation &amp; Tooling</Badge>
          </div>
        </GlassPanel>

        {/* Contributors column */}
        <div className="flex flex-col gap-4">
          <GlassPanel
            variant="interactive"
            padding="md"
            radius="lg"
            className="flex items-start gap-3.5"
          >
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-border-glass bg-bg-surface font-mono text-base font-bold text-text-main">
              Є
            </div>
            <div className="flex min-w-0 flex-col items-start gap-1.5">
              <h2 className="m-0 font-sans text-base font-bold leading-tight text-text-main">
                Євгеній Козолуп
              </h2>
              <Badge variant="info" className="max-w-full whitespace-normal text-left leading-snug">
                <BookOpen size={12} strokeWidth={2} className="shrink-0" />
                <span>Course Lecturer &amp; Academic Advisor</span>
              </Badge>
              <p className="m-0 pt-1 font-sans text-sm leading-relaxed text-text-muted">
                Академічне керівництво курсом, лекційна програма та експертна валідація
                контенту.
              </p>
            </div>
          </GlassPanel>

          <GlassPanel
            variant="interactive"
            padding="md"
            radius="lg"
            className="flex items-start gap-3.5"
          >
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-border-glass bg-bg-surface font-mono text-base font-bold text-text-main">
              А
            </div>
            <div className="flex min-w-0 flex-col items-start gap-1.5">
              <h2 className="m-0 font-sans text-base font-bold leading-tight text-text-main">
                Адріана Григоришина
              </h2>
              <Badge variant="success" className="max-w-full whitespace-normal text-left leading-snug">
                <Code2 size={12} strokeWidth={2} className="shrink-0" />
                <span>Practice Contributor</span>
              </Badge>
              <p className="m-0 pt-1 font-sans text-sm leading-relaxed text-text-muted">
                Підготовка навчальних матеріалів до практичного заняття курсу.
              </p>
            </div>
          </GlassPanel>
        </div>
      </div>
    </GlassPanel>
  );
}
