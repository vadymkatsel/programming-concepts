import { AlertTriangle, ArrowUpRight, BookOpen, Loader2, LogOut, Users } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { type AuthMe, LoginCard, type UserRole, useAuth } from '@/features/auth';
import { Badge, Button, GlassPanel } from '@/shared/ui';

const ROLE_LABELS: Record<UserRole, string> = {
  student: 'Студент',
  teacher: 'Викладач',
  superadmin: 'Суперадмін',
};

interface LastModuleRecord {
  courseSlug: string;
  courseCode: string;
  moduleSlug: string;
  title: string;
}

function readLastModule(): LastModuleRecord | null {
  try {
    const raw = localStorage.getItem('pc_last_module');
    if (!raw) return null;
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
    // Ignore storage errors
  }
  return null;
}

interface CoverTheme {
  blob1: string;
  blob2: string;
  blob3: string;
  accent: string;
}

// Curated, restrained aurora palettes (work smoothly in both dark obsidian & warm light themes)
const CURATED_COVERS: readonly CoverTheme[] = [
  {
    blob1: 'rgba(255, 101, 0, 0.34)',
    blob2: 'rgba(234, 179, 8, 0.24)',
    blob3: 'rgba(249, 115, 22, 0.16)',
    accent: '#ff8a3d',
  },
  {
    blob1: 'rgba(16, 185, 129, 0.32)',
    blob2: 'rgba(56, 189, 248, 0.24)',
    blob3: 'rgba(20, 184, 166, 0.18)',
    accent: '#34d399',
  },
  {
    blob1: 'rgba(59, 130, 246, 0.3)',
    blob2: 'rgba(99, 102, 241, 0.24)',
    blob3: 'rgba(14, 165, 233, 0.18)',
    accent: '#60a5fa',
  },
  {
    blob1: 'rgba(244, 114, 182, 0.26)',
    blob2: 'rgba(251, 146, 60, 0.26)',
    blob3: 'rgba(234, 179, 8, 0.16)',
    accent: '#fb923c',
  },
  {
    blob1: 'rgba(20, 184, 166, 0.3)',
    blob2: 'rgba(234, 179, 8, 0.22)',
    blob3: 'rgba(16, 185, 129, 0.16)',
    accent: '#2dd4bf',
  },
  {
    blob1: 'rgba(148, 163, 184, 0.28)',
    blob2: 'rgba(255, 101, 0, 0.24)',
    blob3: 'rgba(100, 116, 139, 0.2)',
    accent: '#f59e0b',
  },
];

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function getUserCover(seed: string): {
  theme: CoverTheme;
  pos1: string;
  pos2: string;
  pos3: string;
} {
  const h = hashString(seed.trim().toLowerCase());
  const theme = CURATED_COVERS[h % CURATED_COVERS.length];
  const x1 = 12 + (h % 28);
  const x2 = 55 + ((h >> 4) % 35);
  const x3 = 30 + ((h >> 8) % 45);
  return {
    theme,
    pos1: `${x1}% 20%`,
    pos2: `${x2}% 85%`,
    pos3: `${x3}% 10%`,
  };
}

function getInitials(user: AuthMe): string {
  const parts = user.full_name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  if (parts.length === 1 && parts[0].length > 0) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return (user.email[0] ?? 'U').toUpperCase();
}

export function ProfilePage() {
  const { session, user, loading, error, isFallbackProfile, signOut } = useAuth();
  const [signingOut, setSigningOut] = useState(false);

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  };

  if (loading && !user) {
    return (
      <div className="flex min-h-[calc(100vh-116px)] w-full items-center justify-center">
        <div className="flex items-center gap-2.5 font-mono text-xs text-text-muted">
          <Loader2 size={15} strokeWidth={1.75} className="animate-spin text-accent" />
          <span>Завантаження профілю...</span>
        </div>
      </div>
    );
  }

  // Guest view: clean centered login card
  if (!session || !user) {
    return (
      <GlassPanel
        padding="lg"
        radius="lg"
        className="flex min-h-[calc(100vh-116px)] w-full flex-col items-center justify-center rounded-[12px] p-4 sm:p-6"
      >
        <LoginCard />
      </GlassPanel>
    );
  }

  const isStaff = user.role === 'teacher' || user.role === 'superadmin';
  const isListener = user.role === 'student' && !user.has_group;
  const isArchived = user.role === 'student' && Boolean(user.group?.is_archived);
  const lastModule = readLastModule();

  const thirdStatLabel = isStaff ? 'Доступ' : 'Захисти';
  const thirdStatValue =
    user.role === 'superadmin'
      ? 'Повний'
      : user.role === 'teacher'
        ? 'Сесії та групи'
        : isArchived
          ? 'Архів (read-only)'
          : isListener
            ? 'Закрито'
            : 'Відкрито';

  const primaryGroupText = isStaff ? String(user.teacher_groups.length) : (user.group?.name ?? '—');

  const courseText = isStaff ? 'Усі' : (user.group?.content_slug?.toUpperCase() ?? 'Вільний');

  const userHandle = user.email.split('@')[0] || 'user';
  const cover = getUserCover(user.email || user.id);

  return (
    <div className="grid w-full grid-cols-1 items-stretch gap-5 lg:grid-cols-[minmax(380px,460px)_minmax(0,1fr)]">
      {/* Left column: Identity Passport Card */}
      <GlassPanel
        padding="none"
        radius="lg"
        className="flex flex-col overflow-hidden rounded-[14px] border-border-glass"
      >
        {/* Unique deterministic smooth mesh-gradient cover per user */}
        <div
          aria-hidden="true"
          className="relative flex h-24 w-full items-start justify-end overflow-hidden border-b border-border-glass px-4 pt-3"
          style={{
            backgroundColor: 'var(--bg-surface)',
            backgroundImage: [
              `radial-gradient(ellipse 58% 120% at ${cover.pos1}, ${cover.theme.blob1}, transparent 72%)`,
              `radial-gradient(ellipse 52% 120% at ${cover.pos2}, ${cover.theme.blob2}, transparent 72%)`,
              `radial-gradient(ellipse 44% 100% at ${cover.pos3}, ${cover.theme.blob3}, transparent 70%)`,
            ].join(', '),
          }}
        >
          <span className="font-mono text-[11px] text-text-muted/80">~/users/{userHandle}</span>
        </div>

        <div className="flex flex-1 flex-col gap-4 px-5 pb-5">
          <div className="relative z-10 flex items-end justify-between gap-3 -mt-10">
            <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-[14px] border-4 border-bg-panel-solid bg-bg-panel-solid font-mono text-2xl font-bold tracking-tight text-text-main ring-1 ring-border-glass-hover">
              {getInitials(user)}
            </div>

            <Button
              variant="ghost"
              size="sm"
              onClick={handleSignOut}
              disabled={signingOut}
              className="mb-1 border border-border-glass text-text-muted hover:border-border-glass-hover hover:text-text-main"
            >
              {signingOut ? (
                <Loader2 size={13} strokeWidth={1.75} className="animate-spin" />
              ) : (
                <LogOut size={13} strokeWidth={1.75} />
              )}
              <span>Вийти</span>
            </Button>
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="m-0 truncate font-sans text-xl font-bold leading-tight tracking-tight text-text-main">
                {user.full_name || user.email.split('@')[0]}
              </h1>
              <Badge variant={isStaff ? 'accent' : isArchived ? 'success' : 'default'}>
                {ROLE_LABELS[user.role]}
              </Badge>
            </div>
            <span className="truncate font-mono text-xs text-text-muted">{user.email}</span>
          </div>

          <div className="mt-auto grid grid-cols-3 gap-2 border-t border-border-subtle pt-3.5">
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="font-mono text-[10px] tracking-wider text-text-dim uppercase">
                {isStaff ? 'Групи' : 'Група'}
              </span>
              <span className="truncate font-mono text-sm font-bold text-text-main tabular-nums">
                {primaryGroupText}
              </span>
            </div>

            <div className="flex min-w-0 flex-col gap-0.5 border-l border-border-subtle pl-2.5">
              <span className="font-mono text-[10px] tracking-wider text-text-dim uppercase">
                Курс
              </span>
              <span className="truncate font-mono text-sm font-bold text-text-main">
                {courseText}
              </span>
            </div>

            <div className="flex min-w-0 flex-col gap-0.5 border-l border-border-subtle pl-2.5">
              <span className="font-mono text-[10px] tracking-wider text-text-dim uppercase">
                {thirdStatLabel}
              </span>
              <span className="truncate font-sans text-sm font-semibold text-text-main">
                {thirdStatValue}
              </span>
            </div>
          </div>

          {error && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-[8px] border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3 py-2 text-xs text-[var(--status-warn-fg)]"
            >
              <AlertTriangle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0" />
              <span className="font-sans leading-relaxed">
                {error}
                {isFallbackProfile && ' (базовий режим)'}
              </span>
            </div>
          )}
        </div>
      </GlassPanel>

      {/* Right column: Equal-height stacked blocks aligned to the passport card */}
      <div className="flex min-w-0 flex-col gap-5">
        {/* Top block: Group/Teachers OR Listener notice OR Staff groups */}
        {user.role === 'student' && user.group && (
          <GlassPanel
            padding="md"
            radius="lg"
            className="flex flex-1 flex-col gap-3 rounded-[12px]"
          >
            <div className="flex min-w-0 flex-col gap-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="flex min-w-0 items-center gap-2 font-mono text-[11px] font-semibold tracking-wider text-text-dim uppercase">
                    <Users size={13} strokeWidth={1.75} className="shrink-0" />
                    <span className="truncate">Моя група · {user.group.name}</span>
                  </span>
                  {user.group.content_slug && (
                    <Badge variant="default" className="shrink-0 px-1.5 py-0.5 text-[10px]">
                      {user.group.content_slug.toUpperCase()}
                    </Badge>
                  )}
                </div>
                {user.group.is_archived && <Badge variant="success">Завершено</Badge>}
              </div>
              {user.group.stream_name && (
                <span className="truncate font-sans text-xs text-text-muted">
                  {user.group.stream_name}
                </span>
              )}
            </div>

            {user.group.teachers.length > 0 ? (
              <p className="m-0 font-sans text-sm leading-relaxed text-text-muted">
                {user.group.teachers.length === 1 ? 'Викладач' : 'Викладачі'}:{' '}
                <span className="font-medium text-text-main">
                  {user.group.teachers.map((teacher) => teacher.full_name).join(', ')}
                </span>
              </p>
            ) : (
              <p className="m-0 font-sans text-xs text-text-muted">
                Викладачів для цієї групи ще не призначено.
              </p>
            )}

            <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
              <Link
                to="/defenses"
                className="group inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-border-glass bg-bg-surface px-3 font-sans text-xs font-medium text-text-main no-underline transition-colors hover:border-accent-border hover:bg-bg-surface-hover hover:text-accent"
              >
                <span>Захисти</span>
                <ArrowUpRight
                  size={13}
                  strokeWidth={1.75}
                  className="shrink-0 text-text-dim transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-accent"
                />
              </Link>

              {user.group.content_slug && (
                <Link
                  to={`/courses/${user.group.content_slug}`}
                  className="group inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-border-glass bg-bg-surface px-3 font-sans text-xs font-medium text-text-main no-underline transition-colors hover:border-accent-border hover:bg-bg-surface-hover hover:text-accent"
                >
                  <span>Матеріали курсу</span>
                  <ArrowUpRight
                    size={13}
                    strokeWidth={1.75}
                    className="shrink-0 text-text-dim transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-accent"
                  />
                </Link>
              )}
            </div>
          </GlassPanel>
        )}

        {isListener && (
          <GlassPanel
            padding="md"
            radius="lg"
            className="flex flex-1 flex-col gap-2 rounded-[12px] border-l-[3px] border-l-accent"
          >
            <span className="font-mono text-[11px] font-semibold tracking-wider text-text-dim uppercase">
              Режим слухача
            </span>
            <p className="m-0 font-sans text-sm leading-relaxed text-text-muted">
              Тебе ще не прив&apos;язано до активної групи потоку. Усі матеріали курсів доступні
              вільно; якщо проходиш курс цього семестру — звернись до викладача.
            </p>
          </GlassPanel>
        )}

        {isStaff && (
          <GlassPanel
            padding="md"
            radius="lg"
            className="flex flex-1 flex-col gap-3 rounded-[12px]"
          >
            <span className="flex items-center gap-2 font-mono text-[11px] font-semibold tracking-wider text-text-dim uppercase">
              <Users size={13} strokeWidth={1.75} />
              <span>Призначені групи</span>
            </span>

            {user.teacher_groups.length > 0 ? (
              <div className="grid max-h-[240px] grid-cols-1 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2">
                {user.teacher_groups.map((grp) => (
                  <Link
                    key={grp.id}
                    to={`/admin?tab=groups&group=${grp.id}`}
                    className="group flex min-w-0 items-center justify-between gap-2.5 rounded-[10px] border border-border-glass bg-bg-surface px-3.5 py-2.5 text-inherit no-underline transition-colors hover:border-accent-border hover:bg-bg-surface-hover"
                  >
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate font-mono text-sm font-semibold text-text-main group-hover:text-accent">
                          {grp.name}
                        </span>
                        {grp.content_slug && (
                          <span className="shrink-0 rounded-[5px] border border-border-subtle bg-bg-panel-solid px-1.5 py-0.5 font-mono text-[10px] text-text-dim">
                            {grp.content_slug.toUpperCase()}
                          </span>
                        )}
                      </div>
                      <span className="truncate font-sans text-xs text-text-muted">
                        {grp.stream_name}
                      </span>
                    </div>
                    <ArrowUpRight
                      size={15}
                      strokeWidth={1.75}
                      className="shrink-0 text-text-dim transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-accent"
                    />
                  </Link>
                ))}
              </div>
            ) : (
              <p className="m-0 font-sans text-sm leading-relaxed text-text-muted">
                Закріплених груп поки немає. Створити потоки й призначити групи можна у розділі
                «Адмін».
              </p>
            )}
          </GlassPanel>
        )}

        {/* Bottom block: Continue reading last module (useful for every role!) */}
        <GlassPanel
          padding="md"
          radius="lg"
          className="flex flex-1 flex-col justify-between gap-3 rounded-[12px]"
        >
          <span className="flex items-center gap-2 font-mono text-[11px] font-semibold tracking-wider text-text-dim uppercase">
            <BookOpen size={13} strokeWidth={1.75} />
            <span>Останній модуль</span>
          </span>

          {lastModule ? (
            <Link
              to={`/courses/${lastModule.courseSlug}/${lastModule.moduleSlug}`}
              className="group flex items-center justify-between gap-3 rounded-[8px] border border-border-glass bg-bg-surface px-3.5 py-2.5 text-inherit no-underline transition-colors hover:border-accent-border hover:bg-bg-surface-hover"
            >
              <div className="min-w-0">
                <div className="font-mono text-[10.5px] text-accent">{lastModule.courseCode}</div>
                <div className="truncate font-sans text-sm font-semibold text-text-main group-hover:text-accent">
                  {lastModule.title}
                </div>
              </div>
              <ArrowUpRight
                size={15}
                strokeWidth={2}
                className="shrink-0 text-text-muted transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-accent"
              />
            </Link>
          ) : (
            <p className="m-0 font-sans text-sm text-text-muted">
              Ти ще не відкривав модулі на цьому пристрої.
            </p>
          )}
        </GlassPanel>
      </div>
    </div>
  );
}
