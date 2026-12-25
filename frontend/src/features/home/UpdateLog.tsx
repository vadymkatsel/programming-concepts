import { useEffect, useState } from 'react';
import { ChevronDown, ExternalLink } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { Badge, GlassPanel } from '@/shared/ui';

interface GitHubCommitApiItem {
  sha: string;
  html_url: string;
  author: { login: string } | null;
  commit: {
    message: string;
    author: {
      name: string;
      date: string;
    };
  };
}

interface ParsedCommit {
  sha: string;
  shortSha: string;
  url: string;
  author: string;
  scope: string;
  message: string;
  dateLabel: string;
  relativeLabel: string;
}

const COMMITS_ENDPOINT =
  'https://api.github.com/repos/vadymkatsel/programming-concepts/commits?per_page=30';
const COURSE_COMMIT_REGEX = /^(feat|fix|docs)\((ebd-course|be-course|math-course)\):/;
const EXCLUDED_REGEX = /\bagent\b|\bai\b|агент/;

function formatRelativeDays(date: Date): string {
  const diffDays = Math.round(
    (date.getTime() - Date.now()) / (1000 * 60 * 60 * 24),
  );
  if (diffDays === 0) return 'today';
  try {
    return new Intl.RelativeTimeFormat('en', { numeric: 'auto' }).format(
      diffDays,
      'day',
    );
  } catch {
    return `${Math.abs(diffDays)}d ago`;
  }
}

export function UpdateLog() {
  const [commits, setCommits] = useState<ParsedCommit[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [mobileExpanded, setMobileExpanded] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    async function loadCommits() {
      try {
        const res = await fetch(COMMITS_ENDPOINT, { signal: controller.signal });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data: unknown = await res.json();
        if (!Array.isArray(data)) {
          throw new Error('Unexpected GitHub response');
        }

        const filtered = (data as GitHubCommitApiItem[])
          .filter((item) => {
            const raw = (item.commit?.message ?? '').trim().toLowerCase();
            if (
              EXCLUDED_REGEX.test(raw) ||
              raw.includes('landing') ||
              raw.includes('chore')
            ) {
              return false;
            }
            return COURSE_COMMIT_REGEX.test(raw);
          })
          .slice(0, 5)
          .map((item) => {
            const firstLine = (item.commit.message ?? '').split('\n')[0] ?? '';
            const match = firstLine.match(COURSE_COMMIT_REGEX);
            const date = new Date(item.commit.author.date);
            return {
              sha: item.sha,
              shortSha: item.sha.slice(0, 7),
              url: item.html_url,
              author: item.author?.login ?? item.commit.author.name,
              scope: match?.[2] ?? 'course',
              message: firstLine,
              dateLabel: date.toLocaleDateString('uk-UA'),
              relativeLabel: formatRelativeDays(date),
            };
          });

        setCommits(filtered);
        setStatus('ready');
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setStatus('error');
      }
    }

    void loadCommits();
    return () => controller.abort();
  }, []);

  return (
    <GlassPanel
      padding="md"
      radius="lg"
      className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden rounded-[12px]"
    >
      <div
        className={cn(
          'flex shrink-0 flex-wrap items-center justify-between gap-2 md:border-b md:border-border-glass md:pb-3',
          mobileExpanded && 'border-b border-border-glass pb-3',
        )}
      >
        <button
          type="button"
          onClick={() => setMobileExpanded((prev) => !prev)}
          aria-expanded={mobileExpanded}
          className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 border-0 bg-transparent p-0 text-left md:pointer-events-none md:cursor-default md:justify-start"
        >
          <div className="flex min-w-0 flex-wrap items-baseline gap-2">
            <h2 className="m-0 font-sans text-[1.02rem] font-semibold tracking-tight text-text-main sm:text-[1.05rem]">
              Update log
            </h2>
            <span className="hidden font-mono text-[12px] text-text-dim sm:inline">
              ~/programming-concepts/git log
            </span>
          </div>

          <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[11px] text-text-muted md:hidden">
            {status === 'ready' && commits.length > 0 && (
              <span className="rounded bg-bg-surface px-1.5 py-0.5 text-[10px] tabular-nums text-text-dim">
                {commits.length}
              </span>
            )}
            <span>{mobileExpanded ? 'Згорнути' : 'Показати'}</span>
            <ChevronDown
              size={14}
              strokeWidth={2}
              className={cn(
                'transition-transform duration-150',
                mobileExpanded && 'rotate-180',
              )}
            />
          </span>
        </button>

        <a
          href="https://github.com/vadymkatsel/programming-concepts/commits/main"
          target="_blank"
          rel="noreferrer"
          className="hidden items-center gap-1.5 font-mono text-[11px] text-text-muted transition-colors duration-150 hover:text-accent md:inline-flex"
        >
          <span>origin/main</span>
          <ExternalLink size={12} strokeWidth={1.75} />
        </a>
      </div>

      <div
        className={cn(
          'min-h-0 flex-1 flex-col',
          mobileExpanded ? 'flex' : 'hidden md:flex',
        )}
      >
      {status === 'loading' && (
        <div className="flex flex-col gap-2.5 py-2">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-12 animate-pulse rounded-[6px] border border-border-subtle bg-bg-surface"
            />
          ))}
        </div>
      )}

      {status === 'error' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-border-glass bg-bg-surface px-4 py-3 font-mono text-xs text-text-muted">
          <span>
            [OFFLINE] Не вдалося завантажити історію комітів GitHub API (ліміт запитів або
            відсутнє з&apos;єднання).
          </span>
          <a
            href="https://github.com/vadymkatsel/programming-concepts/commits/main"
            target="_blank"
            rel="noreferrer"
            className="text-accent underline-offset-2 hover:underline"
          >
            Відкрити на GitHub
          </a>
        </div>
      )}

      {status === 'ready' && commits.length === 0 && (
        <div className="rounded-[10px] border border-border-glass bg-bg-surface px-4 py-3 font-mono text-xs text-text-muted">
          Останнім часом оновлень курсів не було.
        </div>
      )}

      {status === 'ready' && commits.length > 0 && (
        <div className="max-h-[300px] min-h-0 flex-1 overflow-y-auto pr-2 md:max-h-none">
          <ol className="relative m-0 flex list-none flex-col gap-3.5 pl-6 before:absolute before:top-2 before:bottom-2 before:left-[9px] before:w-px before:bg-border-subtle">
          {commits.map((commit) => (
            <li key={commit.sha} className="relative flex flex-col gap-1.5">
              <span
                aria-hidden="true"
                className="absolute top-1 -left-6 flex h-5 w-5 items-center justify-center rounded-full border border-sky-400/25 bg-bg-deep text-sky-400/75"
              >
                <span className="h-1.5 w-1.5 rounded-full border border-current" />
              </span>

              <div className="flex flex-wrap items-center gap-2 text-xs text-text-dim">
                <span className="font-sans font-medium text-text-muted">
                  {commit.author}
                </span>
                <span>pushed to</span>
                <Badge variant="default" className="px-1.5 py-0.5 text-[10px] opacity-80">
                  main
                </Badge>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 rounded-[8px] border border-border-subtle bg-code-bg/80 px-3 py-2 font-mono text-xs">
                <a
                  href={commit.url}
                  target="_blank"
                  rel="noreferrer"
                  className="shrink-0 font-semibold tabular-nums text-accent/90 no-underline transition-opacity hover:opacity-80"
                >
                  {commit.shortSha}
                </a>
                <span className="min-w-0 flex-1 break-words text-text-muted">
                  {commit.message}
                </span>
              </div>

              <div className="font-mono text-[11px] tabular-nums text-text-dim/80">
                {commit.dateLabel} ({commit.relativeLabel})
              </div>
            </li>
          ))}
          </ol>
        </div>
      )}
      </div>
    </GlassPanel>
  );
}
