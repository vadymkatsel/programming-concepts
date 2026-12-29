import { AlertCircle, Check } from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/features/auth';
import { cn } from '@/shared/lib/cn';
import { Button, Input, Modal, Select } from '@/shared/ui';
import { formatDefenseError } from '../api';
import {
  useCreateDefenseSession,
  useDefenseGroups,
  useDefenseStreams,
  useUpdateDefenseSession,
} from '../hooks';
import type { DefenseSession, DefenseSessionStatus } from '../types';
import {
  buildDefaultSessionTitle,
  combineLocalDateAndTime,
  KSE_PAIR_PRESETS,
  toLocalDateInput,
  toLocalTimeInput,
} from '../utils';

export interface SessionFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  session: DefenseSession | null;
  onSaved: (session: DefenseSession, mode: 'create' | 'edit') => void;
}

const STATUS_OPTIONS: { value: DefenseSessionStatus; label: string; hint: string }[] = [
  { value: 'draft', label: 'Чернетка', hint: 'невидима студентам' },
  { value: 'open', label: 'Відкрита', hint: 'запис дозволено' },
  { value: 'closed', label: 'Закрита', hint: 'запис завершено' },
];

const CUSTOM_PAIR_VALUE = '__custom__';

const PAIR_OPTIONS = [
  { value: CUSTOM_PAIR_VALUE, label: 'Власний час' },
  ...KSE_PAIR_PRESETS.map((preset) => ({
    value: String(preset.pair),
    label: `${preset.pair} пара`,
    hint: `${preset.start}–${preset.end}`,
  })),
];

function calcRecommendedTickets(
  startTime: string,
  endTime: string,
  avgMin: number,
): { windowMin: number; recommended: number } | null {
  if (!startTime || !endTime || !Number.isFinite(avgMin) || avgMin <= 0) return null;
  const startParts = startTime.split(':');
  const endParts = endTime.split(':');
  if (startParts.length < 2 || endParts.length < 2) return null;
  const sh = Number(startParts[0]);
  const sm = Number(startParts[1]);
  const eh = Number(endParts[0]);
  const em = Number(endParts[1]);
  if (![sh, sm, eh, em].every(Number.isFinite)) return null;
  const windowMin = eh * 60 + em - (sh * 60 + sm);
  if (windowMin <= 0) return null;
  return {
    windowMin,
    recommended: Math.min(300, Math.max(1, Math.floor(windowMin / avgMin))),
  };
}

function buildDefaultWindow(): { date: string; startTime: string; endTime: string } {
  const now = new Date();
  const todayStr = toLocalDateInput(now.toISOString());
  const nextPair = KSE_PAIR_PRESETS.find((preset) => {
    const candidate = new Date(`${todayStr}T${preset.start}`);
    return candidate.getTime() > now.getTime();
  });

  if (nextPair) {
    return {
      date: todayStr,
      startTime: nextPair.start,
      endTime: nextPair.end,
    };
  }

  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  return {
    date: toLocalDateInput(tomorrow.toISOString()),
    startTime: KSE_PAIR_PRESETS[0].start,
    endTime: KSE_PAIR_PRESETS[0].end,
  };
}

export function SessionFormModal({ open, onOpenChange, session, onSaved }: SessionFormModalProps) {
  const { user } = useAuth();
  const isEdit = session !== null;
  const isTeacher = user?.role === 'teacher';

  const [streamId, setStreamId] = useState('');
  const [groupIds, setGroupIds] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [locationOrLink, setLocationOrLink] = useState('');
  const [date, setDate] = useState('');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [avgDurationMin, setAvgDurationMin] = useState('10');
  const [maxTickets, setMaxTickets] = useState('8');
  const [maxTicketsPerStudent, setMaxTicketsPerStudent] = useState('2');
  const [status, setStatus] = useState<DefenseSessionStatus>('draft');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const autoSelectedStreamRef = useRef<string | null>(null);
  const maxTicketsManualRef = useRef(false);

  const streamsQuery = useDefenseStreams(open);
  const streams = streamsQuery.data ?? [];

  const groupsQuery = useDefenseGroups(streamId || null, open);
  const rawGroups = groupsQuery.data ?? [];

  const teacherGroupIds = useMemo(
    () => new Set((user?.teacher_groups ?? []).map((g) => g.id)),
    [user?.teacher_groups],
  );

  const availableGroups = useMemo(() => {
    if (isTeacher) {
      return rawGroups.filter((g) => teacherGroupIds.has(g.id));
    }
    return rawGroups;
  }, [isTeacher, rawGroups, teacherGroupIds]);

  const streamOptions = useMemo(
    () =>
      streams.map((s) => ({
        value: s.id,
        label: s.name,
        hint: s.code,
      })),
    [streams],
  );

  const createMut = useCreateDefenseSession();
  const updateMut = useUpdateDefenseSession();
  const pending = createMut.isPending || updateMut.isPending;

  useEffect(() => {
    if (!open) {
      autoSelectedStreamRef.current = null;
      return;
    }
    setErrorMsg(null);
    if (session) {
      const editStart = toLocalTimeInput(session.starts_at);
      const editEnd = toLocalTimeInput(session.ends_at);
      const editCalc = calcRecommendedTickets(editStart, editEnd, session.avg_duration_min);
      maxTicketsManualRef.current =
        editCalc === null ? true : session.max_tickets !== editCalc.recommended;
      setStreamId(session.stream_id);
      setGroupIds(session.groups.map((g) => g.id));
      setTitle(session.title);
      setDescription(session.description);
      setLocationOrLink(session.location_or_link);
      setDate(toLocalDateInput(session.starts_at));
      setStartTime(editStart);
      setEndTime(editEnd);
      setAvgDurationMin(String(session.avg_duration_min));
      setMaxTickets(String(session.max_tickets));
      setMaxTicketsPerStudent(String(session.max_tickets_per_student));
      setStatus(session.status);
    } else {
      const defaults = buildDefaultWindow();
      const initialCalc = calcRecommendedTickets(defaults.startTime, defaults.endTime, 10);
      maxTicketsManualRef.current = false;
      setStreamId('');
      setGroupIds([]);
      setTitle('');
      setDescription('');
      setLocationOrLink('');
      setDate(defaults.date);
      setStartTime(defaults.startTime);
      setEndTime(defaults.endTime);
      setAvgDurationMin('10');
      setMaxTickets(String(initialCalc?.recommended ?? 8));
      setMaxTicketsPerStudent('2');
      setStatus('draft');
    }
  }, [open, session]);

  useEffect(() => {
    if (!open || isEdit || streamId || streams.length === 0) return;
    if (isTeacher && user?.teacher_groups.length) {
      const teacherStreamIds = new Set(user.teacher_groups.map((g) => g.stream_id));
      const matched = streams.find((s) => teacherStreamIds.has(s.id));
      setStreamId(matched?.id ?? streams[0].id);
      return;
    }
    setStreamId(streams[0].id);
  }, [open, isEdit, streamId, streams, isTeacher, user?.teacher_groups]);

  useEffect(() => {
    if (
      !open ||
      isEdit ||
      !streamId ||
      groupsQuery.isLoading ||
      availableGroups.length !== 1 ||
      groupIds.length > 0 ||
      autoSelectedStreamRef.current === streamId
    ) {
      return;
    }
    autoSelectedStreamRef.current = streamId;
    setGroupIds([availableGroups[0].id]);
  }, [open, isEdit, streamId, groupsQuery.isLoading, availableGroups, groupIds.length]);

  const handleStreamChange = (nextStreamId: string) => {
    setStreamId(nextStreamId);
    setGroupIds([]);
    autoSelectedStreamRef.current = null;
    setErrorMsg(null);
  };

  const toggleGroup = (id: string) => {
    setGroupIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const selectAllGroups = () => {
    setGroupIds(availableGroups.map((g) => g.id));
  };

  const syncMaxTicketsIfAuto = (nextStart: string, nextEnd: string, nextAvgRaw: string) => {
    if (maxTicketsManualRef.current) return;
    const calc = calcRecommendedTickets(nextStart, nextEnd, Number.parseInt(nextAvgRaw, 10));
    if (calc !== null) {
      setMaxTickets(String(calc.recommended));
    }
  };

  const handlePairChange = (value: string) => {
    if (value === CUSTOM_PAIR_VALUE) return;
    const preset = KSE_PAIR_PRESETS.find((p) => String(p.pair) === value);
    if (!preset) return;
    setStartTime(preset.start);
    setEndTime(preset.end);
    syncMaxTicketsIfAuto(preset.start, preset.end, avgDurationMin);
  };

  const handleStartTimeChange = (nextStart: string) => {
    setStartTime(nextStart);
    syncMaxTicketsIfAuto(nextStart, endTime, avgDurationMin);
  };

  const handleEndTimeChange = (nextEnd: string) => {
    setEndTime(nextEnd);
    syncMaxTicketsIfAuto(startTime, nextEnd, avgDurationMin);
  };

  const handleAvgDurationChange = (nextAvg: string) => {
    setAvgDurationMin(nextAvg);
    syncMaxTicketsIfAuto(startTime, endTime, nextAvg);
  };

  const handleMaxTicketsChange = (nextMax: string) => {
    maxTicketsManualRef.current = true;
    setMaxTickets(nextMax);
  };

  const selectedPairValue = useMemo(() => {
    const matched = KSE_PAIR_PRESETS.find((p) => p.start === startTime && p.end === endTime);
    return matched ? String(matched.pair) : CUSTOM_PAIR_VALUE;
  }, [startTime, endTime]);

  const titlePlaceholder = useMemo(() => {
    if (!date) return 'За замовчуванням: Захист · дата';
    const previewDate = new Date(`${date}T${startTime || '00:00'}`);
    if (Number.isNaN(previewDate.getTime())) return 'За замовчуванням: Захист · дата';
    return `За замовчуванням: ${buildDefaultSessionTitle(previewDate.toISOString())}`;
  }, [date, startTime]);

  const ticketCalc = useMemo(
    () => calcRecommendedTickets(startTime, endTime, Number.parseInt(avgDurationMin, 10)),
    [startTime, endTime, avgDurationMin],
  );

  const parsedMaxTicketsPreview = Number.parseInt(maxTickets, 10);
  const showTicketMismatch =
    ticketCalc !== null && parsedMaxTicketsPreview !== ticketCalc.recommended;

  const todayStr = toLocalDateInput(new Date().toISOString());

  const isSelectedWindowPast = (() => {
    if (!date || !endTime) return false;
    const end = new Date(`${date}T${endTime}`);
    return !Number.isNaN(end.getTime()) && end.getTime() <= Date.now();
  })();

  const isWindowChangedFromSession = (() => {
    if (!isEdit || !session || !date || !startTime || !endTime) return false;
    const start = new Date(`${date}T${startTime}`);
    const end = new Date(`${date}T${endTime}`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return false;
    return (
      start.getTime() !== new Date(session.starts_at).getTime() ||
      end.getTime() !== new Date(session.ends_at).getTime()
    );
  })();

  const statusOptions = STATUS_OPTIONS.map((opt) => {
    if (!isSelectedWindowPast || opt.value === 'closed') {
      return opt;
    }
    if (opt.value === 'open') {
      return { ...opt, disabled: true };
    }
    return {
      ...opt,
      disabled: !isEdit || session?.status !== 'draft' || isWindowChangedFromSession,
    };
  });

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!isEdit && !streamId) {
      setErrorMsg('Оберіть потік для нової сесії.');
      return;
    }
    if (groupIds.length === 0) {
      setErrorMsg('Оберіть щонайменше одну групу для цієї сесії.');
      return;
    }
    if (!date || !startTime || !endTime) {
      setErrorMsg('Перевірте дату та час початку й завершення сесії.');
      return;
    }

    const startDate = new Date(`${date}T${startTime}`);
    const endDate = new Date(`${date}T${endTime}`);
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
      setErrorMsg('Перевірте дату та час початку й завершення сесії.');
      return;
    }
    if (endDate.getTime() <= startDate.getTime()) {
      setErrorMsg('Час завершення має бути пізнішим за час початку.');
      return;
    }

    const isPast = endDate.getTime() <= Date.now();
    if (!isEdit && status !== 'closed' && isPast) {
      setErrorMsg(
        'Час завершення нової відкритої або чернеткової сесії має бути в майбутньому. Для минулої дати оберіть статус «Закрита».',
      );
      return;
    }
    if (isEdit && status === 'open' && isPast) {
      setErrorMsg(
        'Не можна зберегти минулу сесію як відкриту — перенесіть дату в майбутнє або змініть статус на «Закрита».',
      );
      return;
    }
    if (isEdit && session && status === 'draft' && isPast) {
      const timeChanged =
        startDate.getTime() !== new Date(session.starts_at).getTime() ||
        endDate.getTime() !== new Date(session.ends_at).getTime();
      if (session.status !== 'draft' || timeChanged) {
        setErrorMsg(
          'Не можна перенести чернетку в минуле — оберіть майбутню дату або закрийте сесію.',
        );
        return;
      }
    }

    const startsAtIso = combineLocalDateAndTime(date, startTime);
    const endsAtIso = combineLocalDateAndTime(date, endTime);
    const finalTitle = title.trim() || buildDefaultSessionTitle(startsAtIso);

    const parsedDuration = Number.parseInt(avgDurationMin, 10);
    const parsedMaxTickets = Number.parseInt(maxTickets, 10);
    const parsedPerStudent = Number.parseInt(maxTicketsPerStudent, 10);

    if (!Number.isFinite(parsedDuration) || parsedDuration < 1 || parsedDuration > 120) {
      setErrorMsg('Час на роботу має бути в межах від 1 до 120 хвилин.');
      return;
    }
    if (!Number.isFinite(parsedMaxTickets) || parsedMaxTickets < 1 || parsedMaxTickets > 300) {
      setErrorMsg('Кількість місць має бути в межах від 1 до 300.');
      return;
    }
    if (isEdit && session && parsedMaxTickets < session.occupied_tickets_count) {
      setErrorMsg(
        `Кількість місць не може бути меншою за вже зайняті (${session.occupied_tickets_count}).`,
      );
      return;
    }
    if (!Number.isFinite(parsedPerStudent) || parsedPerStudent < 1 || parsedPerStudent > 10) {
      setErrorMsg('Максимум робіт на студента має бути в межах від 1 до 10.');
      return;
    }
    if (parsedPerStudent > parsedMaxTickets) {
      setErrorMsg('Максимум робіт на студента не може перевищувати кількість місць у сесії.');
      return;
    }

    try {
      if (isEdit && session) {
        const updated = await updateMut.mutateAsync({
          sessionId: session.id,
          body: {
            group_ids: groupIds,
            title: finalTitle,
            description: description.trim(),
            location_or_link: locationOrLink.trim(),
            starts_at: startsAtIso,
            ends_at: endsAtIso,
            avg_duration_min: parsedDuration,
            max_tickets: parsedMaxTickets,
            max_tickets_per_student: parsedPerStudent,
            status,
          },
        });
        onSaved(updated, 'edit');
      } else {
        const created = await createMut.mutateAsync({
          stream_id: streamId,
          group_ids: groupIds,
          title: finalTitle,
          description: description.trim(),
          location_or_link: locationOrLink.trim(),
          starts_at: startsAtIso,
          ends_at: endsAtIso,
          avg_duration_min: parsedDuration,
          max_tickets: parsedMaxTickets,
          max_tickets_per_student: parsedPerStudent,
          status,
        });
        onSaved(created, 'create');
      }
      onOpenChange(false);
    } catch (err) {
      setErrorMsg(formatDefenseError(err));
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next);
      }}
      title={isEdit ? 'Редагувати сесію захисту' : 'Нова сесія захисту'}
      description={
        isEdit
          ? `Потік: ${session.stream_code} · зайнято ${session.occupied_tickets_count} із ${session.max_tickets} місць`
          : 'Налаштуйте вікно часу, дозволені групи та параметри черги.'
      }
      className="max-w-[560px]"
    >
      <form className="flex flex-col gap-3.5" onSubmit={handleSubmit}>
        {errorMsg && (
          <div className="flex items-start gap-2 rounded-[8px] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 font-sans text-xs text-[var(--status-danger-fg)]">
            <AlertCircle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <span className="font-sans text-xs font-medium text-text-muted">Потік *</span>
            <Select
              value={streamId}
              onValueChange={handleStreamChange}
              options={streamOptions}
              placeholder={streamsQuery.isLoading ? 'Завантаження...' : 'Оберіть потік'}
              disabled={isEdit || streamsQuery.isLoading || streamOptions.length === 0}
              ariaLabel="Потік сесії"
            />
          </div>

          <div className="flex flex-col gap-1">
            <span className="font-sans text-xs font-medium text-text-muted">Статус *</span>
            <Select
              value={status}
              onValueChange={(val) => setStatus(val as DefenseSessionStatus)}
              options={statusOptions}
              ariaLabel="Статус сесії"
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-sans text-xs font-medium text-text-muted">
              Групи *{' '}
              <span className="font-mono text-[11px] font-normal text-text-dim tabular-nums">
                ({groupIds.length} обрано)
              </span>
            </span>
            {availableGroups.length > 1 && (
              <div className="flex items-center gap-2 font-mono text-[11px]">
                <button
                  type="button"
                  onClick={selectAllGroups}
                  className="cursor-pointer border-0 bg-transparent p-0 text-text-muted transition-colors hover:text-accent"
                >
                  Усі
                </button>
                <span className="text-text-dim">·</span>
                <button
                  type="button"
                  onClick={() => setGroupIds([])}
                  className="cursor-pointer border-0 bg-transparent p-0 text-text-muted transition-colors hover:text-text-main"
                >
                  Очистити
                </button>
              </div>
            )}
          </div>

          {!streamId ? (
            <div className="rounded-[6px] border border-border-subtle bg-bg-surface px-3 py-2 font-sans text-xs text-text-dim">
              Спочатку оберіть потік.
            </div>
          ) : groupsQuery.isLoading ? (
            <div className="rounded-[6px] border border-border-subtle bg-bg-surface px-3 py-2 font-sans text-xs text-text-dim">
              Завантаження груп...
            </div>
          ) : groupsQuery.isError ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 font-sans text-xs text-[var(--status-danger-fg)]"
            >
              <span>{formatDefenseError(groupsQuery.error)}</span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void groupsQuery.refetch()}
              >
                Повторити
              </Button>
            </div>
          ) : availableGroups.length === 0 ? (
            <div className="rounded-[6px] border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3 py-2 font-sans text-xs text-[var(--status-warn-fg)]">
              {isTeacher
                ? 'У цьому потоці за тобою не закріплено жодної активної групи. Звернись до адміністратора.'
                : 'У цьому потоці ще немає активних груп.'}
            </div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {availableGroups.map((g) => {
                const selected = groupIds.includes(g.id);
                return (
                  <button
                    key={g.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleGroup(g.id)}
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-1.5 rounded-[6px] border px-2.5 py-1 font-mono text-[11px] font-medium transition-colors',
                      selected
                        ? 'border-accent-border bg-accent-soft text-accent'
                        : 'border-border-glass bg-bg-surface text-text-muted hover:border-border-glass-hover hover:text-text-main',
                    )}
                  >
                    {selected && <Check size={11} strokeWidth={2.5} />}
                    <span>{g.name}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <label
              htmlFor="session-date-input"
              className="font-sans text-xs font-medium text-text-muted"
            >
              Дата *
            </label>
            <Input
              id="session-date-input"
              type="date"
              mono
              required
              min={!isEdit && status !== 'closed' ? todayStr : undefined}
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>

          <div className="flex flex-col gap-1">
            <span className="font-sans text-xs font-medium text-text-muted">Пара</span>
            <Select
              value={selectedPairValue}
              onValueChange={handlePairChange}
              options={PAIR_OPTIONS}
              ariaLabel="Пара"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <label
              htmlFor="session-start-time-input"
              className="font-sans text-xs font-medium text-text-muted"
            >
              Початок *
            </label>
            <Input
              id="session-start-time-input"
              type="time"
              mono
              required
              value={startTime}
              onChange={(e) => handleStartTimeChange(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label
              htmlFor="session-end-time-input"
              className="font-sans text-xs font-medium text-text-muted"
            >
              Завершення *
            </label>
            <Input
              id="session-end-time-input"
              type="time"
              mono
              required
              value={endTime}
              onChange={(e) => handleEndTimeChange(e.target.value)}
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1">
              <label
                htmlFor="session-duration-input"
                className="font-sans text-xs font-medium text-text-muted"
              >
                Хв / роботу *
              </label>
              <Input
                id="session-duration-input"
                type="number"
                mono
                min={1}
                max={120}
                required
                value={avgDurationMin}
                onChange={(e) => handleAvgDurationChange(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label
                htmlFor="session-max-tickets-input"
                className="font-sans text-xs font-medium text-text-muted"
              >
                Місць *
              </label>
              <Input
                id="session-max-tickets-input"
                type="number"
                mono
                min={isEdit && session ? Math.max(1, session.occupied_tickets_count) : 1}
                max={300}
                required
                value={maxTickets}
                onChange={(e) => handleMaxTicketsChange(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label
                htmlFor="session-per-student-input"
                className="font-sans text-xs font-medium text-text-muted"
              >
                Макс. / студента *
              </label>
              <Input
                id="session-per-student-input"
                type="number"
                mono
                min={1}
                max={10}
                required
                value={maxTicketsPerStudent}
                onChange={(e) => setMaxTicketsPerStudent(e.target.value)}
              />
            </div>
          </div>

          {showTicketMismatch && ticketCalc && (
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-text-dim tabular-nums">
              <span>
                Вікно {ticketCalc.windowMin} хв · рекомендовано {ticketCalc.recommended} місць
              </span>
              <button
                type="button"
                onClick={() => {
                  maxTicketsManualRef.current = false;
                  setMaxTickets(String(ticketCalc.recommended));
                }}
                className="cursor-pointer border-0 bg-transparent p-0 font-mono text-[11px] font-medium text-accent transition-opacity hover:opacity-80"
              >
                Вирівняти
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <label
              htmlFor="session-location-input"
              className="font-sans text-xs font-medium text-text-muted"
            >
              Аудиторія / посилання
            </label>
            <Input
              id="session-location-input"
              maxLength={300}
              placeholder="Zoom / Google Meet URL або ауд. 305"
              value={locationOrLink}
              onChange={(e) => setLocationOrLink(e.target.value)}
            />
          </div>

          <div className="flex flex-col gap-1">
            <label
              htmlFor="session-title-input"
              className="font-sans text-xs font-medium text-text-muted"
            >
              Назва
            </label>
            <Input
              id="session-title-input"
              maxLength={160}
              placeholder={titlePlaceholder}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <label
            htmlFor="session-desc-input"
            className="font-sans text-xs font-medium text-text-muted"
          >
            Коментар
          </label>
          <textarea
            id="session-desc-input"
            rows={2}
            maxLength={1000}
            placeholder="Що підготувати перед захистом..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full min-w-0 resize-y rounded-[6px] border border-border-glass bg-bg-surface px-2.5 py-2 font-sans text-xs text-text-main placeholder:text-text-dim transition-colors duration-150 hover:border-border-glass-hover focus:border-accent-border focus:outline-none"
          />
        </div>

        <div className="flex justify-end gap-2 border-t border-border-subtle pt-3">
          <Button variant="secondary" disabled={pending} onClick={() => onOpenChange(false)}>
            Скасувати
          </Button>
          <Button type="submit" variant="primary" disabled={pending}>
            {isEdit ? 'Зберегти зміни' : 'Створити сесію'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
