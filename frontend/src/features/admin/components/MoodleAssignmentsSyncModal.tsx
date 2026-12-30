import { useQuery } from '@tanstack/react-query';
import { AlertCircle, Loader2, RefreshCw, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/shared/lib/cn';
import {
  fetchMoodleCourseAssignments,
  formatMoodleError,
  MoodleConnectionControl,
  useMoodleToken,
} from '@/shared/moodle';
import { Badge, Button, Input, Modal, Select } from '@/shared/ui';
import { formatAdminError } from '../api';
import { useSyncStreamAssignmentsFromMoodle } from '../hooks';
import type { MoodleAssignmentSyncItem, Stream, StreamAssignment } from '../types';

const NEW_ASSIGNMENT_VALUE = '__new__';

export interface MoodleAssignmentsSyncModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  stream: Stream | null;
  existingAssignments: StreamAssignment[];
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export function MoodleAssignmentsSyncModal({
  open,
  onOpenChange,
  stream,
  existingAssignments,
  onNotify,
}: MoodleAssignmentsSyncModalProps) {
  const { sessionToken, isConnected, mode: moodleMode, tokenVersion } = useMoodleToken();
  const courseId = stream?.moodle_course_id ?? null;

  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [targetMap, setTargetMap] = useState<Record<number, string>>({});
  const [filterText, setFilterText] = useState('');
  const [inlineError, setInlineError] = useState<string | null>(null);
  const initializedKeyRef = useRef<string | null>(null);

  const moodleQuery = useQuery({
    queryKey: ['moodle', 'course-assignments', courseId, moodleMode, tokenVersion],
    queryFn: () => fetchMoodleCourseAssignments(courseId as number, sessionToken),
    enabled: open && isConnected && courseId !== null,
    staleTime: 60_000,
    retry: 1,
  });

  const moodleAssignments = moodleQuery.data?.assignments ?? [];
  const syncMut = useSyncStreamAssignmentsFromMoodle(stream?.id ?? '');

  // Pre-select ONLY items that auto-matched an existing unlinked local assignment by title.
  // Run once per open+course+token so background refetches never wipe active selections.
  useEffect(() => {
    if (!open) {
      initializedKeyRef.current = null;
      return;
    }
    if (!moodleQuery.data) return;

    const initKey = `${stream?.id ?? ''}:${courseId ?? ''}:${tokenVersion}`;
    if (initializedKeyRef.current === initKey) return;
    initializedKeyRef.current = initKey;

    const byMoodleId = new Map<number, StreamAssignment>();
    const byLowerTitle = new Map<string, StreamAssignment>();
    for (const local of existingAssignments) {
      if (local.moodle_assignment_id !== null && local.moodle_assignment_id !== undefined) {
        byMoodleId.set(local.moodle_assignment_id, local);
      }
      byLowerTitle.set(local.title.trim().toLowerCase(), local);
    }

    const nextSelected = new Set<number>();
    const nextTargets: Record<number, string> = {};

    for (const item of moodleQuery.data.assignments) {
      const matched =
        byMoodleId.get(item.id) ?? byLowerTitle.get(item.name.trim().toLowerCase()) ?? null;
      if (matched) {
        nextTargets[item.id] = matched.id;
        if (matched.moodle_assignment_id !== item.id) {
          nextSelected.add(item.id);
        }
      } else {
        nextTargets[item.id] = NEW_ASSIGNMENT_VALUE;
      }
    }

    setSelectedIds(nextSelected);
    setTargetMap(nextTargets);
    setFilterText('');
    setInlineError(null);
  }, [open, moodleQuery.data, existingAssignments, stream?.id, courseId, tokenVersion]);

  const linkedByMoodleId = useMemo(() => {
    const map = new Map<number, StreamAssignment>();
    for (const a of existingAssignments) {
      if (a.moodle_assignment_id !== null && a.moodle_assignment_id !== undefined) {
        map.set(a.moodle_assignment_id, a);
      }
    }
    return map;
  }, [existingAssignments]);

  const targetOptions = useMemo(
    () => [
      { value: NEW_ASSIGNMENT_VALUE, label: 'Створити нову роботу' },
      ...existingAssignments.map((a) => ({
        value: a.id,
        label: a.title,
        hint: a.moodle_assignment_id ? `#${a.moodle_assignment_id}` : 'без ID',
      })),
    ],
    [existingAssignments],
  );

  const filteredAssignments = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return moodleAssignments;
    return moodleAssignments.filter(
      (item) => item.name.toLowerCase().includes(q) || String(item.id).includes(q),
    );
  }, [moodleAssignments, filterText]);

  const toggleItem = (id: number) => {
    setInlineError(null);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectVisible = () => {
    setInlineError(null);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const item of filteredAssignments) {
        next.add(item.id);
      }
      return next;
    });
  };

  const clearSelection = () => {
    setInlineError(null);
    setSelectedIds(new Set());
  };

  const handleSubmit = async () => {
    if (!stream || selectedIds.size === 0) return;
    setInlineError(null);

    const usedTargets = new Set<string>();
    const items: MoodleAssignmentSyncItem[] = [];

    for (const item of moodleAssignments) {
      if (!selectedIds.has(item.id)) continue;
      const chosenTarget = targetMap[item.id] ?? NEW_ASSIGNMENT_VALUE;
      const targetAssignmentId = chosenTarget === NEW_ASSIGNMENT_VALUE ? null : chosenTarget;
      if (targetAssignmentId) {
        if (usedTargets.has(targetAssignmentId)) {
          setInlineError(
            'Два завдання з Moodle не можна привʼязати до однієї локальної роботи. Перевір стовпець «Привʼязка».',
          );
          return;
        }
        usedTargets.add(targetAssignmentId);
      }
      items.push({
        moodle_assignment_id: item.id,
        title: item.name,
        work_type: 'Assignment',
        max_grade: item.max_grade,
        target_assignment_id: targetAssignmentId,
      });
    }

    try {
      const res = await syncMut.mutateAsync({ items });
      onNotify(
        'success',
        `Синхронізація завершена: додано ${res.created_count}, оновлено ${res.updated_count}.`,
      );
      onOpenChange(false);
    } catch (err) {
      setInlineError(formatAdminError(err));
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Підтягнути роботи з Moodle"
      description={
        stream && courseId ? `Потік: ${stream.code} · Курс Moodle #${courseId}` : undefined
      }
      className="max-w-[780px]"
    >
      <div className="flex flex-col gap-3.5">
        {!isConnected ? (
          <div className="flex flex-col items-start gap-3 rounded-[10px] border border-border-glass bg-bg-surface p-4">
            <p className="m-0 font-sans text-xs leading-relaxed text-text-muted">
              Щоб завантажити список завдань із Moodle курсу, підключи токен на поточну сесію або
              збережи його у профілі.
            </p>
            <MoodleConnectionControl />
          </div>
        ) : moodleQuery.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 font-sans text-xs text-text-muted">
            <Loader2 size={15} strokeWidth={1.75} className="animate-spin text-accent" />
            <span>Завантаження завдань із Moodle...</span>
          </div>
        ) : moodleQuery.isError ? (
          <div className="flex flex-col items-start gap-3 rounded-[10px] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-3.5 text-xs text-[var(--status-danger-fg)]">
            <div className="flex items-start gap-2">
              <AlertCircle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0" />
              <span className="leading-relaxed">{formatMoodleError(moodleQuery.error)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => void moodleQuery.refetch()}>
                <RefreshCw size={12} strokeWidth={1.75} />
                <span>Повторити</span>
              </Button>
              <MoodleConnectionControl />
            </div>
          </div>
        ) : moodleAssignments.length === 0 ? (
          <div className="rounded-[10px] border border-border-glass bg-bg-surface px-4 py-8 text-center font-sans text-xs text-text-muted">
            У курсі Moodle #{courseId} не знайдено жодного завдання (Assign).
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-2.5">
              <div className="relative flex items-center">
                <Search
                  size={13}
                  strokeWidth={1.75}
                  className="pointer-events-none absolute left-2.5 text-text-dim"
                />
                <Input
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  placeholder="Фільтр за назвою (напр. Assignment)..."
                  aria-label="Фільтр завдань Moodle за назвою"
                  className="pl-8 pr-8"
                />
                {filterText && (
                  <button
                    type="button"
                    aria-label="Очистити фільтр"
                    onClick={() => setFilterText('')}
                    className="absolute right-2 flex h-5 w-5 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-text-dim hover:text-text-main"
                  >
                    <X size={12} strokeWidth={2} />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3 font-mono text-[11px]">
                  <button
                    type="button"
                    disabled={filteredAssignments.length === 0}
                    onClick={selectVisible}
                    className="cursor-pointer border-0 bg-transparent p-0 text-text-muted transition-colors hover:text-accent disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Вибрати показані ({filteredAssignments.length})
                  </button>
                  <span className="text-text-dim">·</span>
                  <button
                    type="button"
                    disabled={selectedIds.size === 0}
                    onClick={clearSelection}
                    className="cursor-pointer border-0 bg-transparent p-0 text-text-muted transition-colors hover:text-text-main disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Зняти вибір{selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
                  </button>
                </div>

                <Button
                  variant="ghost"
                  size="sm"
                  disabled={moodleQuery.isFetching}
                  onClick={() => void moodleQuery.refetch()}
                >
                  <RefreshCw
                    size={12}
                    strokeWidth={1.75}
                    className={cn(moodleQuery.isFetching && 'animate-spin')}
                  />
                  <span>Оновити</span>
                </Button>
              </div>
            </div>

            <div className="max-h-[360px] overflow-auto rounded-[10px] border border-border-glass bg-bg-surface">
              <table className="w-full min-w-[620px] border-collapse text-left">
                <thead className="sticky top-0 z-10 bg-bg-panel-solid">
                  <tr className="h-8 border-b border-border-glass bg-bg-panel-solid font-sans text-[11px] font-medium tracking-[0.02em] text-text-dim uppercase">
                    <th className="w-10 px-3" />
                    <th className="px-3">Завдання в Moodle</th>
                    <th className="w-24 px-3 text-right">Макс. бал</th>
                    <th className="w-[250px] px-3">Привʼязка в потоці</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAssignments.length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className="px-3 py-8 text-center font-sans text-xs text-text-dim"
                      >
                        За фільтром «{filterText.trim()}» нічого не знайдено.
                      </td>
                    </tr>
                  ) : (
                    filteredAssignments.map((item) => {
                      const checked = selectedIds.has(item.id);
                      const alreadyLinked = linkedByMoodleId.has(item.id);
                      const chosenTarget = targetMap[item.id] ?? NEW_ASSIGNMENT_VALUE;

                      return (
                        <tr
                          key={item.id}
                          className={cn(
                            'border-b border-border-subtle text-xs transition-colors last:border-b-0',
                            checked ? 'bg-accent-soft/45' : 'hover:bg-bg-surface-hover',
                          )}
                        >
                          <td className="px-3 py-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              aria-label={`Обрати ${item.name}`}
                              onChange={() => toggleItem(item.id)}
                              className="h-3.5 w-3.5 cursor-pointer accent-[var(--accent-color)]"
                            />
                          </td>
                          <td
                            className="max-w-[260px] cursor-pointer px-3 py-2"
                            onClick={() => toggleItem(item.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                toggleItem(item.id);
                              }
                            }}
                          >
                            <div className="flex min-w-0 flex-col gap-0.5">
                              <span
                                className="truncate font-sans font-medium text-text-main"
                                title={item.name}
                              >
                                {item.name}
                              </span>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-[10px] text-text-dim tabular-nums">
                                  assign #{item.id}
                                </span>
                                {alreadyLinked && (
                                  <Badge variant="success" className="px-1.5 py-0 text-[10px]">
                                    Привʼязано
                                  </Badge>
                                )}
                              </div>
                            </div>
                          </td>
                          <td
                            className="cursor-pointer px-3 py-2 text-right font-mono text-text-main tabular-nums"
                            onClick={() => toggleItem(item.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                toggleItem(item.id);
                              }
                            }}
                          >
                            {item.max_grade}
                          </td>
                          <td
                            className="px-3 py-2"
                            onClick={(e) => e.stopPropagation()}
                            onKeyDown={(e) => e.stopPropagation()}
                          >
                            <Select
                              size="sm"
                              value={chosenTarget}
                              options={targetOptions}
                              ariaLabel={`Привʼязка для ${item.name}`}
                              onValueChange={(nextVal) => {
                                setInlineError(null);
                                setTargetMap((prev) => ({ ...prev, [item.id]: nextVal }));
                                setSelectedIds((prev) => {
                                  const next = new Set(prev);
                                  next.add(item.id);
                                  return next;
                                });
                              }}
                            />
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}

        {inlineError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[8px] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 font-sans text-xs text-[var(--status-danger-fg)]"
          >
            <AlertCircle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0" />
            <span className="leading-relaxed">{inlineError}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border-subtle pt-3">
          <Button
            variant="secondary"
            size="sm"
            disabled={syncMut.isPending}
            onClick={() => onOpenChange(false)}
          >
            Скасувати
          </Button>
          {isConnected && moodleAssignments.length > 0 && (
            <Button
              variant="primary"
              size="sm"
              disabled={syncMut.isPending || selectedIds.size === 0}
              onClick={() => void handleSubmit()}
            >
              {syncMut.isPending && <Loader2 size={12} strokeWidth={2} className="animate-spin" />}
              <span>Синхронізувати ({selectedIds.size})</span>
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
