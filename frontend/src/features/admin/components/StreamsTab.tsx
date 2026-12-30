import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  Download,
  Eye,
  EyeOff,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { coursesManifest } from '@/shared/courses/manifest';
import { ApiError } from '@/shared/lib/api';
import { cn } from '@/shared/lib/cn';
import {
  fetchMoodleCourses,
  formatMoodleError,
  type MoodleCourseItem,
  useMoodleToken,
} from '@/shared/moodle';
import { Badge, Button, Input, Modal, Select } from '@/shared/ui';
import { formatAdminError } from '../api';
import {
  useCreateStream,
  useCreateStreamAssignment,
  useDeleteStream,
  useDeleteStreamAssignment,
  useStreamAssignments,
  useStreams,
  useUpdateStream,
  useUpdateStreamAssignment,
} from '../hooks';
import type { Stream, StreamAssignment } from '../types';
import { CsvImportModal } from './CsvImportModal';
import { MoodleAssignmentsSyncModal } from './MoodleAssignmentsSyncModal';

type TermSeason = 'fall' | 'spring' | 'summer';

const TERM_SEASON_OPTIONS: { value: TermSeason; label: string; hint: string }[] = [
  { value: 'fall', label: 'Осінь', hint: '1-й терм' },
  { value: 'spring', label: 'Весна', hint: '2-й терм' },
  { value: 'summer', label: 'Літо', hint: '3-й терм' },
];

const TERM_LABELS: Record<TermSeason, string> = {
  fall: 'Осінь',
  spring: 'Весна',
  summer: 'Літо',
};

const CONTENT_SLUG_OPTIONS = [
  { value: '__none__', label: 'Без привʼязки' },
  ...coursesManifest.map((c) => ({
    value: c.slug,
    label: c.code,
    hint: `content/${c.slug}`,
  })),
];

const WORK_TYPE_PRESETS = ['Assignment', 'Проєкт'] as const;

const WORK_TYPE_OPTIONS = [
  { value: 'Assignment', label: 'Assignment' },
  { value: 'Проєкт', label: 'Проєкт' },
  { value: '__custom__', label: 'Інший...' },
];

function parseAcademicTerm(raw: string): { year: string; season: TermSeason } {
  const [rawYear, rawSeason] = raw.trim().toLowerCase().split('-');
  const currentYear = String(new Date().getFullYear());
  const year = /^\d{4}$/.test(rawYear ?? '') ? rawYear : currentYear;
  const season: TermSeason =
    rawSeason === 'spring' || rawSeason === 'summer' || rawSeason === 'fall' ? rawSeason : 'fall';
  return { year, season };
}

function formatAcademicTerm(raw: string): string {
  const parts = raw.trim().toLowerCase().split('-');
  if (parts.length !== 2) return raw;
  const [rawYear, rawSeason] = parts;
  if (
    /^\d{4}$/.test(rawYear ?? '') &&
    (rawSeason === 'fall' || rawSeason === 'spring' || rawSeason === 'summer')
  ) {
    return `${TERM_LABELS[rawSeason]} ${rawYear}`;
  }
  return raw;
}

function buildYearOptions(includeYear?: string) {
  const current = new Date().getFullYear();
  const years = new Set<string>();
  for (let y = current - 1; y <= current + 3; y++) {
    years.add(String(y));
  }
  if (includeYear && /^\d{4}$/.test(includeYear)) {
    years.add(includeYear);
  }
  return Array.from(years)
    .sort()
    .map((year) => ({ value: year, label: year }));
}

type ConfirmTarget =
  { kind: 'stream'; item: Stream } | { kind: 'assignment'; item: StreamAssignment };

export interface StreamsTabProps {
  isSuperadmin: boolean;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export function StreamsTab({ isSuperadmin, onNotify }: StreamsTabProps) {
  const [includeArchived, setIncludeArchived] = useState(false);
  const [includeInactiveAssignments, setIncludeInactiveAssignments] = useState(false);
  const [selectedStreamId, setSelectedStreamId] = useState<string | null>(null);

  const [streamModalOpen, setStreamModalOpen] = useState(false);
  const [editingStream, setEditingStream] = useState<Stream | null>(null);
  const [streamCode, setStreamCode] = useState('');
  const [streamName, setStreamName] = useState('');
  const { sessionToken, isConnected: moodleConnected, tokenVersion } = useMoodleToken();
  const [termYear, setTermYear] = useState(String(new Date().getFullYear()));
  const [termSeason, setTermSeason] = useState<TermSeason>('fall');
  const [streamSlug, setStreamSlug] = useState('__none__');
  const [streamMoodleCourseId, setStreamMoodleCourseId] = useState('');
  const [moodleCourses, setMoodleCourses] = useState<MoodleCourseItem[] | null>(null);
  const [moodleCoursesLoading, setMoodleCoursesLoading] = useState(false);
  const [moodleCoursesError, setMoodleCoursesError] = useState<string | null>(null);
  const [moodleSyncOpen, setMoodleSyncOpen] = useState(false);

  const [assignmentModalOpen, setAssignmentModalOpen] = useState(false);
  const [editingAssignment, setEditingAssignment] = useState<StreamAssignment | null>(null);
  const [workType, setWorkType] = useState('Assignment');
  const [customWorkType, setCustomWorkType] = useState('');
  const [assignmentTitle, setAssignmentTitle] = useState('');
  const [moodleId, setMoodleId] = useState('');
  const [maxGrade, setMaxGrade] = useState('100');
  const [sortOrder, setSortOrder] = useState('0');

  const [confirmTarget, setConfirmTarget] = useState<ConfirmTarget | null>(null);
  const [deleteConflictMsg, setDeleteConflictMsg] = useState<string | null>(null);
  const [csvModalOpen, setCsvModalOpen] = useState(false);

  const streamsQuery = useStreams(includeArchived);
  const streams = streamsQuery.data ?? [];
  const activeStream = streams.find((s) => s.id === selectedStreamId) ?? streams[0] ?? null;

  useEffect(() => {
    void moodleConnected;
    void tokenVersion;
    setMoodleCourses(null);
    setMoodleCoursesError(null);
  }, [moodleConnected, tokenVersion]);

  useEffect(() => {
    if (activeStream && activeStream.id !== selectedStreamId) {
      setSelectedStreamId(activeStream.id);
    }
  }, [activeStream, selectedStreamId]);

  const assignmentsQuery = useStreamAssignments(
    activeStream?.id ?? null,
    includeInactiveAssignments,
  );
  const assignments = assignmentsQuery.data ?? [];

  const createStreamMut = useCreateStream();
  const updateStreamMut = useUpdateStream();
  const deleteStreamMut = useDeleteStream();
  const createAssignmentMut = useCreateStreamAssignment(activeStream?.id ?? '');
  const updateAssignmentMut = useUpdateStreamAssignment(activeStream?.id ?? '');
  const deleteAssignmentMut = useDeleteStreamAssignment(activeStream?.id ?? '');

  const yearOptions = buildYearOptions(termYear);

  const openCreateStream = () => {
    setEditingStream(null);
    setStreamCode('');
    setStreamName('');
    setTermYear(String(new Date().getFullYear()));
    setTermSeason('fall');
    setStreamSlug(coursesManifest[0]?.slug ?? '__none__');
    setStreamMoodleCourseId('');
    setMoodleCoursesError(null);
    setStreamModalOpen(true);
  };

  const openEditStream = (s: Stream) => {
    const parsed = parseAcademicTerm(s.academic_term);
    setEditingStream(s);
    setStreamCode(s.code);
    setStreamName(s.name);
    setTermYear(parsed.year);
    setTermSeason(parsed.season);
    setStreamSlug(s.content_slug ?? '__none__');
    setStreamMoodleCourseId(s.moodle_course_id ? String(s.moodle_course_id) : '');
    setMoodleCoursesError(null);
    setStreamModalOpen(true);
  };

  const handleLoadMoodleCourses = async () => {
    setMoodleCoursesLoading(true);
    setMoodleCoursesError(null);
    try {
      const res = await fetchMoodleCourses(sessionToken);
      setMoodleCourses(res.courses);
    } catch (err) {
      setMoodleCoursesError(formatMoodleError(err));
    } finally {
      setMoodleCoursesLoading(false);
    }
  };

  const handleStreamSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const contentSlug = streamSlug === '__none__' ? null : streamSlug;
    const academicTerm = `${termYear}-${termSeason}`;
    const trimmedCourseId = streamMoodleCourseId.trim();
    const parsedCourseId = trimmedCourseId ? Number.parseInt(trimmedCourseId, 10) : null;
    if (trimmedCourseId && (!parsedCourseId || parsedCourseId <= 0)) {
      onNotify('error', 'Moodle Course ID має бути додатнім числом.');
      return;
    }
    try {
      if (editingStream) {
        await updateStreamMut.mutateAsync({
          id: editingStream.id,
          body: {
            code: streamCode,
            name: streamName,
            academic_term: academicTerm,
            content_slug: contentSlug,
            moodle_course_id: parsedCourseId,
          },
        });
        onNotify('success', `Потік «${streamCode}» оновлено.`);
      } else {
        const created = await createStreamMut.mutateAsync({
          code: streamCode,
          name: streamName,
          academic_term: academicTerm,
          content_slug: contentSlug,
          moodle_course_id: parsedCourseId,
        });
        setSelectedStreamId(created.id);
        onNotify('success', `Потік «${created.code}» створено.`);
      }
      setStreamModalOpen(false);
    } catch (err) {
      onNotify('error', formatAdminError(err));
    }
  };

  const handleToggleArchive = async (s: Stream) => {
    try {
      await updateStreamMut.mutateAsync({
        id: s.id,
        body: { is_archived: !s.is_archived },
      });
      onNotify(
        'success',
        s.is_archived ? `Потік «${s.code}» відновлено.` : `Потік «${s.code}» архівовано.`,
      );
    } catch (err) {
      onNotify('error', formatAdminError(err));
    }
  };

  const openCreateAssignment = () => {
    setEditingAssignment(null);
    setWorkType('Assignment');
    setCustomWorkType('');
    setAssignmentTitle('');
    setMoodleId('');
    setMaxGrade('100');
    setSortOrder(String(assignments.length + 1));
    setAssignmentModalOpen(true);
  };

  const openEditAssignment = (a: StreamAssignment) => {
    setEditingAssignment(a);
    if ((WORK_TYPE_PRESETS as readonly string[]).includes(a.work_type)) {
      setWorkType(a.work_type);
      setCustomWorkType('');
    } else {
      setWorkType('__custom__');
      setCustomWorkType(a.work_type);
    }
    setAssignmentTitle(a.title);
    setMoodleId(a.moodle_assignment_id ? String(a.moodle_assignment_id) : '');
    setMaxGrade(String(a.max_grade));
    setSortOrder(String(a.sort_order));
    setAssignmentModalOpen(true);
  };

  const handleAssignmentSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeStream) return;
    const resolvedWorkType = workType === '__custom__' ? customWorkType.trim() : workType;
    if (!resolvedWorkType) {
      onNotify('error', 'Вкажіть тип роботи.');
      return;
    }
    const parsedMoodle = moodleId.trim() ? Number.parseInt(moodleId.trim(), 10) : null;
    const parsedGrade = Number.parseFloat(maxGrade) || 100;
    const parsedOrder = Number.parseInt(sortOrder, 10) || 0;
    try {
      if (editingAssignment) {
        await updateAssignmentMut.mutateAsync({
          id: editingAssignment.id,
          body: {
            work_type: resolvedWorkType,
            title: assignmentTitle,
            moodle_assignment_id: parsedMoodle,
            max_grade: parsedGrade,
            sort_order: parsedOrder,
          },
        });
        onNotify('success', `Роботу «${assignmentTitle}» оновлено.`);
      } else {
        await createAssignmentMut.mutateAsync({
          work_type: resolvedWorkType,
          title: assignmentTitle,
          moodle_assignment_id: parsedMoodle,
          max_grade: parsedGrade,
          sort_order: parsedOrder,
          is_active: true,
        });
        onNotify('success', `Роботу «${assignmentTitle}» додано.`);
      }
      setAssignmentModalOpen(false);
    } catch (err) {
      onNotify('error', formatAdminError(err));
    }
  };

  const handleToggleAssignmentActive = async (a: StreamAssignment) => {
    try {
      await updateAssignmentMut.mutateAsync({
        id: a.id,
        body: { is_active: !a.is_active },
      });
      onNotify('success', a.is_active ? `«${a.title}» приховано.` : `«${a.title}» активовано.`);
    } catch (err) {
      onNotify('error', formatAdminError(err));
    }
  };

  useEffect(() => {
    if (confirmTarget !== null) {
      setDeleteConflictMsg(null);
    }
  }, [confirmTarget]);

  const handleConfirmDelete = async () => {
    if (!confirmTarget) return;
    setDeleteConflictMsg(null);
    try {
      if (confirmTarget.kind === 'stream') {
        await deleteStreamMut.mutateAsync(confirmTarget.item.id);
        if (selectedStreamId === confirmTarget.item.id) setSelectedStreamId(null);
        onNotify('success', `Потік «${confirmTarget.item.code}» видалено.`);
      } else {
        await deleteAssignmentMut.mutateAsync(confirmTarget.item.id);
        onNotify('success', `Роботу «${confirmTarget.item.title}» видалено.`);
      }
      setConfirmTarget(null);
    } catch (err) {
      const msg = formatAdminError(err);
      if (err instanceof ApiError && err.status === 409) {
        setDeleteConflictMsg(msg);
        return;
      }
      onNotify('error', msg);
      setConfirmTarget(null);
    }
  };

  const handleFallbackFromDelete = async () => {
    if (!confirmTarget) return;
    try {
      if (confirmTarget.kind === 'stream') {
        await updateStreamMut.mutateAsync({
          id: confirmTarget.item.id,
          body: { is_archived: true },
        });
        onNotify('success', `Потік «${confirmTarget.item.code}» архівовано.`);
      } else {
        await updateAssignmentMut.mutateAsync({
          id: confirmTarget.item.id,
          body: { is_active: false },
        });
        onNotify('success', `Роботу «${confirmTarget.item.title}» приховано.`);
      }
      setDeleteConflictMsg(null);
      setConfirmTarget(null);
    } catch (err) {
      onNotify('error', formatAdminError(err));
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-6">
      {/* Streams Section */}
      <section className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-0.5">
          <div className="flex items-center gap-3">
            <h2 className="m-0 font-sans text-[13px] font-semibold tracking-[-0.01em] text-text-main">
              Потоки{' '}
              <span className="font-mono text-xs font-normal text-text-dim tabular-nums">
                ({streams.length})
              </span>
            </h2>
            <label className="flex cursor-pointer items-center gap-1.5 font-sans text-xs text-text-muted">
              <input
                type="checkbox"
                checked={includeArchived}
                onChange={(e) => setIncludeArchived(e.target.checked)}
                className="accent-[var(--accent-color)]"
              />
              <span>Архівні</span>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="inline-flex"
              title={
                activeStream
                  ? `Імпорт груп і студентів у потік ${activeStream.code}`
                  : 'Оберіть потік для імпорту студентів'
              }
            >
              <Button
                data-tour="admin.import"
                variant="secondary"
                size="sm"
                disabled={!activeStream}
                onClick={() => setCsvModalOpen(true)}
              >
                <Upload size={13} strokeWidth={1.75} />
                <span>Імпорт студентів</span>
              </Button>
            </span>
            {isSuperadmin && (
              <Button variant="primary" size="sm" onClick={openCreateStream}>
                <Plus size={13} strokeWidth={2} />
                <span>Новий потік</span>
              </Button>
            )}
          </div>
        </div>

        <div
          data-tour="admin.streams"
          className="overflow-x-auto rounded-[10px] border border-border-glass bg-bg-surface"
        >
          <table className="w-full min-w-[680px] border-collapse text-left">
            <thead>
              <tr className="h-8 border-b border-border-glass bg-bg-panel-solid font-sans text-[11px] font-medium tracking-[0.02em] text-text-dim uppercase">
                <th className="px-3">Код</th>
                <th className="px-3">Назва</th>
                <th className="px-3">Терм</th>
                <th className="px-3">Контент</th>
                <th className="px-3">Moodle</th>
                <th className="px-3 text-right">Груп</th>
                <th className="px-3 text-right">Студ.</th>
                <th className="px-3">Статус</th>
                {isSuperadmin && <th className="px-3 text-right">Дії</th>}
              </tr>
            </thead>
            <tbody>
              {streamsQuery.isLoading ? (
                <tr>
                  <td
                    colSpan={isSuperadmin ? 9 : 8}
                    className="px-3 py-6 text-center font-sans text-xs text-text-dim"
                  >
                    Завантаження потоків...
                  </td>
                </tr>
              ) : streamsQuery.isError ? (
                <tr>
                  <td
                    colSpan={isSuperadmin ? 9 : 8}
                    className="px-3 py-6 text-center font-sans text-xs text-[var(--status-danger-fg)]"
                  >
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <span>Не вдалося завантажити потоки.</span>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void streamsQuery.refetch()}
                      >
                        Спробувати ще раз
                      </Button>
                    </div>
                  </td>
                </tr>
              ) : streams.length === 0 ? (
                <tr>
                  <td
                    colSpan={isSuperadmin ? 9 : 8}
                    className="px-3 py-6 text-center font-sans text-xs text-text-dim"
                  >
                    Потоків поки немає.
                  </td>
                </tr>
              ) : (
                streams.map((s) => {
                  const selected = activeStream?.id === s.id;
                  return (
                    <tr
                      key={s.id}
                      onClick={() => setSelectedStreamId(s.id)}
                      className={cn(
                        'h-9 cursor-pointer border-b border-border-subtle text-xs transition-colors last:border-b-0',
                        selected ? 'bg-accent-soft' : 'hover:bg-bg-surface-hover',
                      )}
                    >
                      <td className="px-3 font-mono font-semibold text-text-main">{s.code}</td>
                      <td className="px-3 font-sans text-text-main">{s.name}</td>
                      <td className="px-3 font-mono text-[11px] text-text-muted tabular-nums">
                        {formatAcademicTerm(s.academic_term)}
                      </td>
                      <td className="px-3 font-mono text-[11px] text-text-muted uppercase">
                        {s.content_slug ?? '—'}
                      </td>
                      <td className="px-3 font-mono text-[11px] text-text-muted tabular-nums">
                        {s.moodle_course_id ? `#${s.moodle_course_id}` : '—'}
                      </td>
                      <td className="px-3 text-right font-mono text-text-main tabular-nums">
                        {s.groups_count}
                      </td>
                      <td className="px-3 text-right font-mono text-text-main tabular-nums">
                        {s.students_count}
                      </td>
                      <td className="px-3">
                        <Badge variant={s.is_archived ? 'default' : 'success'}>
                          {s.is_archived ? 'Архів' : 'Активний'}
                        </Badge>
                      </td>
                      {isSuperadmin && (
                        <td
                          className="px-3 text-right"
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              title="Редагувати потік"
                              aria-label="Редагувати потік"
                              onClick={() => openEditStream(s)}
                            >
                              <Pencil size={13} strokeWidth={1.75} />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              title={
                                s.is_archived
                                  ? 'Відновити потік з архіву'
                                  : 'Архівувати потік (закриття семестру — переводить групи у режим читання зі збереженням оцінок)'
                              }
                              aria-label={s.is_archived ? 'Відновити з архіву' : 'Архівувати потік'}
                              onClick={() => void handleToggleArchive(s)}
                            >
                              {s.is_archived ? (
                                <ArchiveRestore size={13} strokeWidth={1.75} />
                              ) : (
                                <Archive size={13} strokeWidth={1.75} />
                              )}
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 hover:text-[var(--status-danger-fg)]"
                              title="Видалити порожній потік"
                              aria-label="Видалити порожній потік"
                              onClick={() => setConfirmTarget({ kind: 'stream', item: s })}
                            >
                              <Trash2 size={13} strokeWidth={1.75} />
                            </Button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Stream Assignments Section */}
      {activeStream && (
        <section className="flex min-w-0 flex-col gap-3 border-t border-border-subtle pt-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-0.5">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="m-0 font-sans text-[13px] font-semibold tracking-[-0.01em] text-text-main">
                Роботи потоку:{' '}
                <span className="font-mono text-xs font-semibold text-accent">
                  {activeStream.code}
                </span>{' '}
                <span className="font-mono text-xs font-normal text-text-dim tabular-nums">
                  ({assignments.length})
                </span>
              </h2>
              <label className="flex cursor-pointer items-center gap-1.5 font-sans text-xs text-text-muted">
                <input
                  type="checkbox"
                  checked={includeInactiveAssignments}
                  onChange={(e) => setIncludeInactiveAssignments(e.target.checked)}
                  className="accent-[var(--accent-color)]"
                />
                <span>Приховані</span>
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {activeStream.moodle_course_id ? (
                <Button variant="secondary" size="sm" onClick={() => setMoodleSyncOpen(true)}>
                  <Download size={13} strokeWidth={1.75} />
                  <span>Підтягнути з Moodle</span>
                </Button>
              ) : (
                isSuperadmin && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => openEditStream(activeStream)}
                  >
                    Привʼязати курс Moodle
                  </Button>
                )
              )}
              <Button variant="secondary" size="sm" onClick={openCreateAssignment}>
                <Plus size={13} strokeWidth={2} />
                <span>Додати роботу</span>
              </Button>
            </div>
          </div>

          <div className="max-h-[380px] overflow-auto rounded-[10px] border border-border-glass bg-bg-surface">
            <table className="w-full min-w-[640px] border-collapse text-left">
              <thead className="sticky top-0 z-10 bg-bg-panel-solid">
                <tr className="h-8 border-b border-border-glass bg-bg-panel-solid font-sans text-[11px] font-medium tracking-[0.02em] text-text-dim uppercase">
                  <th className="w-12 px-3">#</th>
                  <th className="px-3">Тип</th>
                  <th className="px-3">Назва</th>
                  <th className="px-3">Moodle ID</th>
                  <th className="px-3 text-right">Макс. бал</th>
                  <th className="px-3">Статус</th>
                  <th className="px-3 text-right">Дії</th>
                </tr>
              </thead>
              <tbody>
                {assignmentsQuery.isLoading ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-3 py-6 text-center font-sans text-xs text-text-dim"
                    >
                      Завантаження робіт...
                    </td>
                  </tr>
                ) : assignmentsQuery.isError ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-3 py-6 text-center font-sans text-xs text-[var(--status-danger-fg)]"
                    >
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <span>Не вдалося завантажити роботи потоку.</span>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void assignmentsQuery.refetch()}
                        >
                          Спробувати ще раз
                        </Button>
                      </div>
                    </td>
                  </tr>
                ) : assignments.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-3 py-6 text-center font-sans text-xs text-text-dim"
                    >
                      У цьому потоці ще немає робіт.
                    </td>
                  </tr>
                ) : (
                  assignments.map((a) => (
                    <tr
                      key={a.id}
                      className="h-9 border-b border-border-subtle text-xs transition-colors last:border-b-0 hover:bg-bg-surface-hover"
                    >
                      <td className="px-3 font-mono text-text-dim tabular-nums">{a.sort_order}</td>
                      <td className="px-3 font-mono text-[11px] text-text-muted">{a.work_type}</td>
                      <td className="px-3 font-sans font-medium text-text-main">{a.title}</td>
                      <td className="px-3 font-mono text-[11px] text-text-muted tabular-nums">
                        {a.moodle_assignment_id ?? '—'}
                      </td>
                      <td className="px-3 text-right font-mono text-text-main tabular-nums">
                        {a.max_grade}
                      </td>
                      <td className="px-3">
                        <button
                          type="button"
                          onClick={() => void handleToggleAssignmentActive(a)}
                          className="cursor-pointer border-0 bg-transparent p-0"
                          title="Натисніть, щоб змінити видимість"
                        >
                          <Badge variant={a.is_active ? 'success' : 'default'}>
                            {a.is_active ? 'Активна' : 'Прихована'}
                          </Badge>
                        </button>
                      </td>
                      <td className="px-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            title="Редагувати роботу"
                            aria-label="Редагувати роботу"
                            onClick={() => openEditAssignment(a)}
                          >
                            <Pencil size={13} strokeWidth={1.75} />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            title={
                              a.is_active
                                ? 'Приховати роботу (новий запис закриється, виставлені оцінки збережуться)'
                                : 'Показати роботу для запису на захисти'
                            }
                            aria-label={a.is_active ? 'Приховати роботу' : 'Показати роботу'}
                            disabled={updateAssignmentMut.isPending}
                            onClick={() => void handleToggleAssignmentActive(a)}
                          >
                            {a.is_active ? (
                              <EyeOff size={13} strokeWidth={1.75} />
                            ) : (
                              <Eye size={13} strokeWidth={1.75} />
                            )}
                          </Button>
                          {isSuperadmin && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 hover:text-[var(--status-danger-fg)]"
                              title="Видалити роботу"
                              aria-label="Видалити роботу"
                              onClick={() => setConfirmTarget({ kind: 'assignment', item: a })}
                            >
                              <Trash2 size={13} strokeWidth={1.75} />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Stream Create/Edit Modal */}
      <Modal
        open={streamModalOpen}
        onOpenChange={setStreamModalOpen}
        title={editingStream ? `Редагувати потік ${editingStream.code}` : 'Новий потік'}
        description="Організаційний контейнер терму для груп і робіт."
      >
        <form className="flex flex-col gap-3.5" onSubmit={handleStreamSubmit}>
          <div className="flex flex-col gap-1 font-sans text-xs font-medium text-text-muted">
            <label htmlFor="stream-code-input">Код *</label>
            <Input
              id="stream-code-input"
              mono
              required
              placeholder="BE-2026F"
              value={streamCode}
              onChange={(e) => setStreamCode(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1 font-sans text-xs font-medium text-text-muted">
              <span>Рік *</span>
              <Select
                value={termYear}
                onValueChange={setTermYear}
                options={yearOptions}
                ariaLabel="Рік потоку"
              />
            </div>
            <div className="flex flex-col gap-1 font-sans text-xs font-medium text-text-muted">
              <span>Терм *</span>
              <Select
                value={termSeason}
                onValueChange={(val) => setTermSeason(val as TermSeason)}
                options={TERM_SEASON_OPTIONS}
                ariaLabel="Терм потоку"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1 font-sans text-xs font-medium text-text-muted">
            <label htmlFor="stream-name-input">Назва *</label>
            <Input
              id="stream-name-input"
              required
              placeholder="Бізнес Економіка (Осінь 2026)"
              value={streamName}
              onChange={(e) => setStreamName(e.target.value)}
            />
          </div>

          <div className="flex flex-col gap-1 font-sans text-xs font-medium text-text-muted">
            <span>Матеріали курсу</span>
            <Select
              value={streamSlug}
              onValueChange={setStreamSlug}
              options={CONTENT_SLUG_OPTIONS}
              ariaLabel="Матеріали курсу"
            />
          </div>

          <div className="flex flex-col gap-1.5 font-sans text-xs font-medium text-text-muted">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="stream-moodle-course-input">Курс Moodle (ID)</label>
              {moodleConnected && (
                <button
                  type="button"
                  disabled={moodleCoursesLoading}
                  onClick={() => void handleLoadMoodleCourses()}
                  className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 font-mono text-[11px] font-medium text-accent transition-opacity hover:opacity-80 disabled:opacity-50"
                >
                  {moodleCoursesLoading && (
                    <Loader2 size={11} strokeWidth={2} className="animate-spin" />
                  )}
                  <span>Обрати з моїх курсів</span>
                </button>
              )}
            </div>
            <Input
              id="stream-moodle-course-input"
              mono
              type="number"
              min="1"
              placeholder="опційно (напр. 1234)"
              value={streamMoodleCourseId}
              onChange={(e) => setStreamMoodleCourseId(e.target.value)}
            />
            {moodleCoursesError && (
              <span className="font-sans text-[11px] font-normal text-[var(--status-danger-fg)]">
                {moodleCoursesError}
              </span>
            )}
            {moodleCourses && moodleCourses.length > 0 && (
              <Select
                value={streamMoodleCourseId || '__none__'}
                onValueChange={(val) =>
                  setStreamMoodleCourseId(val === '__none__' ? '' : val)
                }
                options={[
                  { value: '__none__', label: 'Без курсу Moodle' },
                  ...moodleCourses.map((c) => ({
                    value: String(c.id),
                    label: c.fullname || c.shortname,
                    hint: `#${c.id}`,
                  })),
                ]}
                ariaLabel="Вибір курсу Moodle"
              />
            )}
          </div>

          <div className="flex justify-end gap-2 border-t border-border-subtle pt-3">
            <Button variant="secondary" onClick={() => setStreamModalOpen(false)}>
              Скасувати
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={createStreamMut.isPending || updateStreamMut.isPending}
            >
              {editingStream ? 'Зберегти' : 'Створити'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Assignment Create/Edit Modal */}
      <Modal
        open={assignmentModalOpen}
        onOpenChange={setAssignmentModalOpen}
        title={editingAssignment ? 'Редагувати роботу' : 'Нова робота потоку'}
        description={activeStream ? `Потік: ${activeStream.code}` : undefined}
      >
        <form className="flex flex-col gap-3.5" onSubmit={handleAssignmentSubmit}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1 font-sans text-xs font-medium text-text-muted">
              <span>Тип</span>
              <Select
                value={workType}
                onValueChange={setWorkType}
                options={WORK_TYPE_OPTIONS}
                ariaLabel="Тип роботи"
              />
            </div>
            <div className="flex flex-col gap-1 font-sans text-xs font-medium text-text-muted">
              <label htmlFor="assignment-order-input">Порядок (#)</label>
              <Input
                id="assignment-order-input"
                mono
                type="number"
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value)}
              />
            </div>
          </div>
          {workType === '__custom__' && (
            <div className="flex flex-col gap-1 font-sans text-xs font-medium text-text-muted">
              <label htmlFor="assignment-custom-type-input">Власний тип роботи *</label>
              <Input
                id="assignment-custom-type-input"
                required
                maxLength={50}
                placeholder="Наприклад: Бонус або Мідтерм"
                value={customWorkType}
                onChange={(e) => setCustomWorkType(e.target.value)}
              />
            </div>
          )}
          <div className="flex flex-col gap-1 font-sans text-xs font-medium text-text-muted">
            <label htmlFor="assignment-title-input">Назва *</label>
            <Input
              id="assignment-title-input"
              required
              placeholder="Практична №1: Змінні та операції"
              value={assignmentTitle}
              onChange={(e) => setAssignmentTitle(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1 font-sans text-xs font-medium text-text-muted">
              <label htmlFor="assignment-grade-input">Макс. бал</label>
              <Input
                id="assignment-grade-input"
                mono
                type="number"
                step="0.01"
                min="1"
                value={maxGrade}
                onChange={(e) => setMaxGrade(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1 font-sans text-xs font-medium text-text-muted">
              <label htmlFor="assignment-moodle-input">Moodle Assign ID</label>
              <Input
                id="assignment-moodle-input"
                mono
                type="number"
                min="1"
                placeholder="опційно"
                value={moodleId}
                onChange={(e) => setMoodleId(e.target.value)}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-border-subtle pt-3">
            <Button variant="secondary" onClick={() => setAssignmentModalOpen(false)}>
              Скасувати
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={createAssignmentMut.isPending || updateAssignmentMut.isPending}
            >
              {editingAssignment ? 'Зберегти' : 'Додати'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal (with inline hide/archive action) */}
      <Modal
        open={confirmTarget !== null}
        onOpenChange={(open) => {
          if (
            !open &&
            !deleteStreamMut.isPending &&
            !deleteAssignmentMut.isPending &&
            !updateStreamMut.isPending &&
            !updateAssignmentMut.isPending
          ) {
            setDeleteConflictMsg(null);
            setConfirmTarget(null);
          }
        }}
        title={confirmTarget?.kind === 'stream' ? 'Видалити потік?' : 'Видалити роботу?'}
        description={
          confirmTarget?.kind === 'stream'
            ? `Потік «${confirmTarget.item.code}» буде видалено назавжди (можливо лише без груп і сесій захисту). Для закриття завершеного семестру використовуйте «Архівувати потік».`
            : confirmTarget
              ? `Роботу «${confirmTarget.item.title}» буде видалено. Якщо на неї вже є захисти — замість видалення її можна приховати.`
              : ''
        }
        className="max-w-[460px]"
      >
        <div className="flex flex-col gap-3">
          {deleteConflictMsg && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[8px] border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3 py-2.5 font-sans text-xs leading-relaxed text-[var(--status-warn-fg)]"
            >
              <AlertCircle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0" />
              <span>{deleteConflictMsg}</span>
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button
              variant="secondary"
              disabled={
                deleteStreamMut.isPending ||
                deleteAssignmentMut.isPending ||
                updateStreamMut.isPending ||
                updateAssignmentMut.isPending
              }
              onClick={() => {
                setDeleteConflictMsg(null);
                setConfirmTarget(null);
              }}
            >
              Скасувати
            </Button>
            {confirmTarget?.kind === 'assignment' && confirmTarget.item.is_active && (
              <Button
                variant={deleteConflictMsg ? 'primary' : 'secondary'}
                disabled={updateAssignmentMut.isPending}
                onClick={() => void handleFallbackFromDelete()}
              >
                <EyeOff size={13} strokeWidth={1.75} />
                <span>Приховати роботу</span>
              </Button>
            )}
            {confirmTarget?.kind === 'stream' && !confirmTarget.item.is_archived && (
              <Button
                variant={deleteConflictMsg ? 'primary' : 'secondary'}
                disabled={updateStreamMut.isPending}
                onClick={() => void handleFallbackFromDelete()}
              >
                <Archive size={13} strokeWidth={1.75} />
                <span>Архівувати потік</span>
              </Button>
            )}
            {!deleteConflictMsg && (
              <Button
                variant="outline"
                disabled={deleteStreamMut.isPending || deleteAssignmentMut.isPending}
                onClick={() => void handleConfirmDelete()}
                className="border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)] hover:opacity-90"
              >
                Видалити
              </Button>
            )}
          </div>
        </div>
      </Modal>

      {/* Unified Stream Roster Import Modal (Moodle API | CSV) */}
      <CsvImportModal
        open={csvModalOpen}
        onOpenChange={setCsvModalOpen}
        target={
          activeStream
            ? {
                kind: 'stream',
                id: activeStream.id,
                label: activeStream.code,
                moodleCourseId: activeStream.moodle_course_id,
              }
            : null
        }
        isSuperadmin={isSuperadmin}
        onNotify={onNotify}
      />

      {/* Moodle Assignments Sync Modal */}
      <MoodleAssignmentsSyncModal
        open={moodleSyncOpen}
        onOpenChange={setMoodleSyncOpen}
        stream={activeStream}
        existingAssignments={assignments}
        onNotify={onNotify}
      />
    </div>
  );
}
