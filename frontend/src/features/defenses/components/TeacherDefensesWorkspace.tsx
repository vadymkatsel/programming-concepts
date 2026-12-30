import { AlertTriangle, CalendarClock, Compass, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/features/auth';
import { cn } from '@/shared/lib/cn';
import { useAutoTour, useTour } from '@/shared/tour';
import { Badge, Button, ConfirmModal, GlassPanel, Input } from '@/shared/ui';
import { formatDefenseError } from '../api';
import { useDefenseSessions, useDeleteDefenseSession, useUpdateDefenseSession } from '../hooks';
import type { DefenseSession } from '../types';
import {
  formatDateShort,
  formatTimeRange,
  isSessionExpired,
  SESSION_STATUS_META,
  toLocalDateInput,
} from '../utils';
import { SessionFormModal } from './SessionFormModal';
import { TeacherQueueTable } from './TeacherQueueTable';

type SessionBucketTab = 'active' | 'archive';

export function TeacherDefensesWorkspace() {
  const { user } = useAuth();
  const { startTour } = useTour();
  const isSuperadmin = user?.role === 'superadmin';

  const [mineOnly, setMineOnly] = useState(true);
  const [sidebarTab, setSidebarTab] = useState<SessionBucketTab>('active');
  const [archiveFrom, setArchiveFrom] = useState('');
  const [archiveTo, setArchiveTo] = useState('');
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingSession, setEditingSession] = useState<DefenseSession | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DefenseSession | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const notify = useCallback((type: 'success' | 'error', message: string) => {
    setNotice({ type, message });
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const sessionsQuery = useDefenseSessions({
    mine: isSuperadmin ? mineOnly : true,
  });
  useAutoTour('teacher_defenses', !sessionsQuery.isLoading && !sessionsQuery.isError);
  const allSessions = sessionsQuery.data ?? [];

  const { activeSessions, archivedSessions } = useMemo(() => {
    const active: DefenseSession[] = [];
    const archived: DefenseSession[] = [];
    for (const s of allSessions) {
      if (s.status === 'closed') archived.push(s);
      else active.push(s);
    }
    active.sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime());
    archived.sort((a, b) => new Date(b.starts_at).getTime() - new Date(a.starts_at).getTime());
    return { activeSessions: active, archivedSessions: archived };
  }, [allSessions]);

  const hasArchiveDateFilter = Boolean(archiveFrom || archiveTo);

  const filteredSessions = useMemo(() => {
    if (sidebarTab === 'active') return activeSessions;
    if (!hasArchiveDateFilter) return archivedSessions;
    return archivedSessions.filter((s) => {
      const localDate = toLocalDateInput(s.starts_at);
      if (archiveFrom && localDate < archiveFrom) return false;
      if (archiveTo && localDate > archiveTo) return false;
      return true;
    });
  }, [sidebarTab, activeSessions, archivedSessions, archiveFrom, archiveTo, hasArchiveDateFilter]);

  const activeSession =
    filteredSessions.find((s) => s.id === selectedSessionId) ?? filteredSessions[0] ?? null;

  useEffect(() => {
    if (activeSession && activeSession.id !== selectedSessionId) {
      setSelectedSessionId(activeSession.id);
    } else if (!activeSession && selectedSessionId !== null) {
      setSelectedSessionId(null);
    }
  }, [activeSession, selectedSessionId]);

  const deleteMut = useDeleteDefenseSession();
  const updateMut = useUpdateDefenseSession();

  const handleOpenCreate = () => {
    setEditingSession(null);
    setFormOpen(true);
  };

  const handleOpenEdit = (session: DefenseSession) => {
    setEditingSession(session);
    setFormOpen(true);
  };

  const revealSessionInSidebar = (session: DefenseSession) => {
    setSelectedSessionId(session.id);
    if (session.status === 'closed') {
      const localDate = toLocalDateInput(session.starts_at);
      if ((archiveFrom && localDate < archiveFrom) || (archiveTo && localDate > archiveTo)) {
        setArchiveFrom('');
        setArchiveTo('');
      }
      setSidebarTab('archive');
    } else {
      setSidebarTab('active');
    }
  };

  const handleSessionSaved = (saved: DefenseSession, mode: 'create' | 'edit') => {
    revealSessionInSidebar(saved);
    notify(
      'success',
      mode === 'create' ? `Сесію «${saved.title}» створено.` : `Сесію «${saved.title}» оновлено.`,
    );
  };

  const handleQuickClose = async (session: DefenseSession) => {
    try {
      const updated = await updateMut.mutateAsync({
        sessionId: session.id,
        body: { status: 'closed' },
      });
      revealSessionInSidebar(updated);
      notify('success', `Сесію «${session.title}» закрито.`);
    } catch (err) {
      notify('error', formatDefenseError(err));
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteMut.mutateAsync(deleteTarget.id);
      if (selectedSessionId === deleteTarget.id) {
        setSelectedSessionId(null);
      }
      notify('success', `Сесію «${deleteTarget.title}» видалено.`);
      setDeleteTarget(null);
    } catch (err) {
      notify('error', formatDefenseError(err));
    }
  };

  return (
    <GlassPanel
      padding="none"
      radius="lg"
      className="flex min-h-[calc(100vh-116px)] w-full min-w-0 flex-col overflow-hidden rounded-[12px]"
    >
      {/* Generous Header */}
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border-glass p-4 sm:p-5 md:px-6 md:py-5">
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="accent">{isSuperadmin ? 'СУПЕРАДМІН' : 'ВИКЛАДАЧ'}</Badge>
          </div>
          <h1 className="m-0 font-sans text-lg font-semibold tracking-[-0.015em] text-text-main sm:text-xl">
            Керування захистами
          </h1>
          <p className="m-0 font-sans text-xs text-text-muted sm:text-sm">
            Створюй сесії, керуй чергою та виставляй оцінки в одному вікні.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => startTour('teacher_defenses', { force: true })}
          >
            <Compass size={14} strokeWidth={1.75} />
            <span>Гайд</span>
          </Button>
          <Button
            data-tour="defenses.teacher.create-btn"
            variant="primary"
            size="sm"
            onClick={handleOpenCreate}
          >
            <Plus size={14} strokeWidth={2} />
            <span>Нова сесія</span>
          </Button>
        </div>
      </header>

      {/* Notice Banner */}
      {notice && (
        <div
          className={cn(
            'flex items-center justify-between gap-3 border-b px-4 py-2 font-sans text-xs sm:px-6',
            notice.type === 'success'
              ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-fg)]'
              : 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]',
          )}
        >
          <span className="min-w-0">{notice.message}</span>
          <button
            type="button"
            aria-label="Закрити сповіщення"
            onClick={() => setNotice(null)}
            className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-current opacity-75 hover:opacity-100"
          >
            <X size={13} strokeWidth={1.75} />
          </button>
        </div>
      )}

      {/* Responsive Master-Detail Body */}
      <div className="grid min-h-0 min-w-0 flex-1 grid-cols-1 lg:grid-cols-[264px_minmax(0,1fr)] xl:grid-cols-[276px_minmax(0,1fr)]">
        {/* Left / Top Sessions Sidebar */}
        <aside
          data-tour="defenses.teacher.sidebar"
          className="flex min-w-0 flex-col border-b border-border-glass bg-bg-surface/40 lg:border-r lg:border-b-0"
        >
          {/* Filter Bar */}
          <div className="flex flex-col gap-2.5 border-b border-border-subtle p-3">
            <div className="flex items-center justify-between gap-2">
              <div
                role="tablist"
                aria-label="Категорія сесій"
                className="inline-flex min-w-0 flex-1 items-center rounded-[7px] border border-border-glass bg-bg-panel-solid p-0.5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={sidebarTab === 'active'}
                  onClick={() => setSidebarTab('active')}
                  className={cn(
                    'inline-flex min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[5px] border-0 px-2 py-1 font-sans text-xs font-medium transition-colors',
                    sidebarTab === 'active'
                      ? 'bg-accent-soft text-accent'
                      : 'bg-transparent text-text-muted hover:text-text-main',
                  )}
                >
                  <span className="truncate">Активні</span>
                  <span
                    className={cn(
                      'font-mono text-[10px] tabular-nums',
                      sidebarTab === 'active' ? 'text-accent/80' : 'text-text-dim',
                    )}
                  >
                    {activeSessions.length}
                  </span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={sidebarTab === 'archive'}
                  onClick={() => setSidebarTab('archive')}
                  className={cn(
                    'inline-flex min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[5px] border-0 px-2 py-1 font-sans text-xs font-medium transition-colors',
                    sidebarTab === 'archive'
                      ? 'bg-accent-soft text-accent'
                      : 'bg-transparent text-text-muted hover:text-text-main',
                  )}
                >
                  <span className="truncate">Архів</span>
                  <span
                    className={cn(
                      'font-mono text-[10px] tabular-nums',
                      sidebarTab === 'archive' ? 'text-accent/80' : 'text-text-dim',
                    )}
                  >
                    {archivedSessions.length}
                  </span>
                </button>
              </div>

              {isSuperadmin && (
                <div className="inline-flex shrink-0 items-center rounded-[7px] border border-border-glass bg-bg-panel-solid p-0.5">
                  <button
                    type="button"
                    onClick={() => setMineOnly(true)}
                    className={cn(
                      'cursor-pointer rounded-[5px] border-0 px-2 py-1 font-mono text-[11px] font-medium transition-colors',
                      mineOnly
                        ? 'bg-accent-soft text-accent'
                        : 'bg-transparent text-text-muted hover:text-text-main',
                    )}
                  >
                    Мої
                  </button>
                  <button
                    type="button"
                    onClick={() => setMineOnly(false)}
                    className={cn(
                      'cursor-pointer rounded-[5px] border-0 px-2 py-1 font-mono text-[11px] font-medium transition-colors',
                      !mineOnly
                        ? 'bg-accent-soft text-accent'
                        : 'bg-transparent text-text-muted hover:text-text-main',
                    )}
                  >
                    Усі
                  </button>
                </div>
              )}
            </div>

            {sidebarTab === 'archive' && (
              <div className="flex flex-col gap-1.5">
                <div className="grid grid-cols-2 gap-1.5">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <label
                      htmlFor="archive-date-from"
                      className="font-sans text-[10px] font-medium text-text-dim"
                    >
                      Від
                    </label>
                    <Input
                      id="archive-date-from"
                      type="date"
                      mono
                      aria-label="Дата від"
                      value={archiveFrom}
                      onChange={(e) => setArchiveFrom(e.target.value)}
                      className="h-7 px-2 text-[11px]"
                    />
                  </div>
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <label
                      htmlFor="archive-date-to"
                      className="font-sans text-[10px] font-medium text-text-dim"
                    >
                      До
                    </label>
                    <Input
                      id="archive-date-to"
                      type="date"
                      mono
                      aria-label="Дата до"
                      value={archiveTo}
                      onChange={(e) => setArchiveTo(e.target.value)}
                      className="h-7 px-2 text-[11px]"
                    />
                  </div>
                </div>
                {hasArchiveDateFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      setArchiveFrom('');
                      setArchiveTo('');
                    }}
                    className="inline-flex w-fit cursor-pointer items-center gap-1 border-0 bg-transparent p-0 font-sans text-[11px] text-text-muted transition-colors hover:text-accent"
                  >
                    <X size={11} strokeWidth={2} />
                    <span>Скинути дати</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Session List */}
          <div className="flex max-h-[320px] flex-col gap-2 overflow-y-auto p-2.5 lg:max-h-[calc(100vh-280px)] lg:flex-1">
            {sessionsQuery.isLoading ? (
              <div className="px-3 py-8 text-center font-sans text-xs text-text-dim">
                Завантаження сесій...
              </div>
            ) : sessionsQuery.isError ? (
              <div className="flex flex-col items-center gap-2 px-3 py-8 text-center font-sans text-xs text-[var(--status-danger-fg)]">
                <span>{formatDefenseError(sessionsQuery.error)}</span>
                <Button variant="outline" size="sm" onClick={() => void sessionsQuery.refetch()}>
                  Спробувати ще раз
                </Button>
              </div>
            ) : filteredSessions.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-3 py-8 text-center font-sans text-xs text-text-muted">
                <span>
                  {allSessions.length === 0
                    ? 'Сесій захисту поки немає.'
                    : sidebarTab === 'archive'
                      ? hasArchiveDateFilter
                        ? 'За обраним діапазоном дат сесій не знайдено.'
                        : 'Архів порожній — закриті сесії зʼявляться тут.'
                      : 'Активних сесій немає.'}
                </span>
                {allSessions.length === 0 && (
                  <Button variant="secondary" size="sm" onClick={handleOpenCreate}>
                    <Plus size={13} strokeWidth={2} />
                    <span>Створити першу</span>
                  </Button>
                )}
                {sidebarTab === 'active' && allSessions.length > 0 && (
                  <Button variant="secondary" size="sm" onClick={handleOpenCreate}>
                    <Plus size={13} strokeWidth={2} />
                    <span>Нова сесія</span>
                  </Button>
                )}
                {sidebarTab === 'archive' && hasArchiveDateFilter && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setArchiveFrom('');
                      setArchiveTo('');
                    }}
                  >
                    Скинути дати
                  </Button>
                )}
              </div>
            ) : (
              filteredSessions.map((session) => {
                const selected = activeSession?.id === session.id;
                const statusMeta = SESSION_STATUS_META[session.status];
                const expired = session.status === 'open' && isSessionExpired(session);
                const hasBookings = session.occupied_tickets_count > 0;

                return (
                  <div
                    key={session.id}
                    className={cn(
                      'flex min-w-0 flex-col gap-2 rounded-[10px] border p-3 transition-colors',
                      selected
                        ? 'border-accent-border bg-accent-soft'
                        : 'border-border-glass bg-bg-panel-solid hover:border-border-glass-hover',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedSessionId(session.id)}
                      className="flex min-w-0 cursor-pointer flex-col gap-2 border-0 bg-transparent p-0 text-left outline-none focus-visible:ring-1 focus-visible:ring-accent"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="min-w-0 truncate font-sans text-xs font-semibold text-text-main">
                          {session.title}
                        </span>
                        <Badge variant={statusMeta.variant} className="shrink-0">
                          {statusMeta.label}
                        </Badge>
                      </div>

                      <div className="font-mono text-[11px] text-text-muted tabular-nums">
                        {formatDateShort(session.starts_at)} ·{' '}
                        {formatTimeRange(session.starts_at, session.ends_at)}
                      </div>

                      <div className="flex flex-wrap items-center gap-1">
                        <span className="rounded-[5px] border border-border-subtle bg-bg-surface px-1.5 py-0.5 font-mono text-[10px] font-semibold text-text-muted">
                          {session.stream_code}
                        </span>
                        {session.groups.map((g) => (
                          <span
                            key={g.id}
                            className="rounded-[5px] border border-border-subtle bg-bg-surface px-1.5 py-0.5 font-mono text-[10px] text-text-dim"
                          >
                            {g.name}
                          </span>
                        ))}
                      </div>

                      {isSuperadmin && !mineOnly && (
                        <div className="truncate font-sans text-[11px] text-text-dim">
                          Викладач: {session.teacher.full_name}
                        </div>
                      )}
                    </button>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-2">
                      <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                        <span className="font-semibold text-text-main">
                          {session.occupied_tickets_count} / {session.max_tickets}
                        </span>
                        {expired && (
                          <span
                            className="inline-flex items-center gap-1 text-[10px] font-medium text-[var(--status-warn-fg)]"
                            title="Час сесії вже минув"
                          >
                            <AlertTriangle size={11} strokeWidth={2} />
                            <span>Минула</span>
                          </span>
                        )}
                      </div>

                      <div className="inline-flex items-center gap-1">
                        {expired && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-6 px-2 text-[10px]"
                            disabled={updateMut.isPending}
                            onClick={() => void handleQuickClose(session)}
                          >
                            Закрити сесію
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6"
                          title="Редагувати сесію"
                          aria-label="Редагувати сесію"
                          onClick={() => handleOpenEdit(session)}
                        >
                          <Pencil size={12} strokeWidth={1.75} />
                        </Button>
                        <span
                          className="inline-flex"
                          title={
                            hasBookings
                              ? 'Не можна видалити сесію з записами — краще закрий її'
                              : 'Видалити порожню сесію'
                          }
                        >
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 hover:text-[var(--status-danger-fg)]"
                            disabled={hasBookings}
                            aria-label="Видалити сесію"
                            onClick={() => setDeleteTarget(session)}
                          >
                            <Trash2 size={12} strokeWidth={1.75} />
                          </Button>
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Right / Main Queue Area */}
        <main data-tour="defenses.teacher.queue" className="flex min-w-0 flex-col p-3.5 sm:p-4">
          {activeSession ? (
            <TeacherQueueTable
              session={activeSession}
              allSessions={allSessions}
              onNotify={notify}
              onEditSession={() => handleOpenEdit(activeSession)}
            />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-[10px] border border-dashed border-border-glass bg-bg-surface/40 p-8 text-center">
              <CalendarClock size={28} strokeWidth={1.5} className="text-text-dim" />
              <div className="flex flex-col gap-1">
                <h2 className="m-0 font-sans text-sm font-semibold text-text-main">
                  {allSessions.length === 0
                    ? 'Створи свою першу сесію захисту'
                    : 'Обери сесію зі списку'}
                </h2>
                <p className="m-0 max-w-[42ch] font-sans text-xs text-text-muted">
                  {allSessions.length === 0
                    ? 'Задай дату, вікно часу, групи та місткість — студенти побачать відкриту сесію і зможуть зайняти слот.'
                    : 'Натисни на будь-яку сесію ліворуч, щоб переглянути чергу, змінити статуси та виставити оцінки.'}
                </p>
              </div>
              {allSessions.length === 0 && (
                <Button variant="primary" size="sm" onClick={handleOpenCreate}>
                  <Plus size={14} strokeWidth={2} />
                  <span>Нова сесія</span>
                </Button>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Create / Edit Session Modal */}
      <SessionFormModal
        open={formOpen}
        onOpenChange={setFormOpen}
        session={editingSession}
        onSaved={handleSessionSaved}
      />

      {/* Delete Empty Session Confirm */}
      <ConfirmModal
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Видалити сесію захисту?"
        description={
          deleteTarget
            ? `Порожню сесію «${deleteTarget.title}» (${deleteTarget.stream_code}) буде видалено безповоротно.`
            : ''
        }
        confirmLabel="Видалити"
        pending={deleteMut.isPending}
        onConfirm={handleConfirmDelete}
      />
    </GlassPanel>
  );
}
