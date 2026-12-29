import { ArrowDown, ArrowUp, BookOpen, Eye, EyeOff, RotateCcw, Save, Undo2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { AuthMe } from '@/features/auth';
import {
  type CourseMeta,
  type CourseModuleItem,
  type CourseSection,
  coursesManifest,
} from '@/shared/courses/manifest';
import type { CourseModuleOverride, CourseModuleOverrideInput } from '@/shared/courses/overrides';
import { cn } from '@/shared/lib/cn';
import { Button, ConfirmModal, Select } from '@/shared/ui';
import { formatAdminError } from '../api';
import {
  useAdminCourseModuleOverrides,
  useResetCourseModuleOverrides,
  useSaveCourseModuleOverrides,
} from '../hooks';

export interface CourseModulesTabProps {
  user: AuthMe;
  isSuperadmin: boolean;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

interface DraftModuleRow {
  slug: string;
  title: string;
  isVisible: boolean;
  defaultIndex: number;
  defaultVisible: boolean;
}

interface DraftModuleGroup {
  id: string;
  label: string;
  isDraftsGroup: boolean;
  items: DraftModuleRow[];
}

function buildGroupsFromCourse(
  course: CourseMeta,
  overrides: readonly CourseModuleOverride[],
): DraftModuleGroup[] {
  const overrideMap = new Map(overrides.map((override) => [override.slug, override]));
  const groups: DraftModuleGroup[] = [];

  const applyItems = (items: readonly CourseModuleItem[]): DraftModuleRow[] =>
    items
      .map((item, originalIndex) => {
        const override = overrideMap.get(item.slug);
        return {
          row: {
            slug: item.slug,
            title: item.title,
            isVisible: override ? override.is_visible : item.visible,
            defaultIndex: originalIndex,
            defaultVisible: item.visible,
          },
          order: override ? override.order_index : originalIndex,
          originalIndex,
        };
      })
      .sort((a, b) => a.order - b.order || a.originalIndex - b.originalIndex)
      .map((entry) => entry.row);

  const walk = (sections: readonly CourseSection[], parentLabel: string, prefix: string) => {
    sections.forEach((section, idx) => {
      const title = section.title.trim();
      const label =
        parentLabel && title ? `${parentLabel} / ${title}` : title || parentLabel || 'Огляд курсу';
      const path = `${prefix}${idx}`;

      if (section.items.length > 0) {
        groups.push({
          id: `sec:${path}`,
          label,
          isDraftsGroup: false,
          items: applyItems(section.items),
        });
      }

      if (section.subsections && section.subsections.length > 0) {
        walk(section.subsections, title ? label : parentLabel, `${path}.`);
      }
    });
  };

  walk(course.sections, '', '');

  if (course.drafts.length > 0) {
    groups.push({
      id: 'drafts',
      label: 'Чернетки з Git',
      isDraftsGroup: true,
      items: applyItems(course.drafts),
    });
  }

  return groups;
}

function serializeGroups(groups: readonly DraftModuleGroup[]): string {
  return groups
    .flatMap((group) =>
      group.items.map((item, idx) => `${item.slug}:${idx}:${item.isVisible ? 1 : 0}`),
    )
    .join('|');
}

export function CourseModulesTab({ user, isSuperadmin, onNotify }: CourseModulesTabProps) {
  const allowedCourses = useMemo(() => {
    if (isSuperadmin) return coursesManifest;
    const allowedSlugs = new Set(
      user.teacher_groups
        .filter((group) => !group.is_archived && group.content_slug)
        .map((group) => group.content_slug?.trim().toLowerCase())
        .filter((slug): slug is string => Boolean(slug)),
    );
    return coursesManifest.filter((course) => allowedSlugs.has(course.slug.toLowerCase()));
  }, [isSuperadmin, user.teacher_groups]);

  const [selectedSlug, setSelectedSlug] = useState<string>(() => allowedCourses[0]?.slug ?? '');
  const [draftState, setDraftState] = useState<{
    slug: string;
    groups: DraftModuleGroup[];
  } | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const selectedCourse = useMemo(
    () => allowedCourses.find((course) => course.slug === selectedSlug) ?? allowedCourses[0],
    [allowedCourses, selectedSlug],
  );
  const activeSlug = selectedCourse?.slug ?? '';

  const overridesQuery = useAdminCourseModuleOverrides(activeSlug || undefined);
  const saveMutation = useSaveCourseModuleOverrides(activeSlug);
  const resetMutation = useResetCourseModuleOverrides(activeSlug);

  const persistedOverrides = overridesQuery.data ?? [];
  const hasPersistedOverrides = persistedOverrides.length > 0;

  const serverGroups = useMemo(
    () => (selectedCourse ? buildGroupsFromCourse(selectedCourse, persistedOverrides) : []),
    [selectedCourse, persistedOverrides],
  );
  const serverSnapshot = useMemo(() => serializeGroups(serverGroups), [serverGroups]);

  const activeGroups =
    draftState && draftState.slug === activeSlug ? draftState.groups : serverGroups;
  const activeSnapshot = useMemo(() => serializeGroups(activeGroups), [activeGroups]);
  const isDirty = activeSnapshot !== serverSnapshot;
  const isMutating = saveMutation.isPending || resetMutation.isPending;
  const isBusy = isMutating || overridesQuery.isFetching;

  const serverStateMap = useMemo(() => {
    const map = new Map<string, { index: number; isVisible: boolean }>();
    for (const group of serverGroups) {
      group.items.forEach((item, index) => {
        map.set(item.slug, { index, isVisible: item.isVisible });
      });
    }
    return map;
  }, [serverGroups]);

  const courseOptions = useMemo(
    () =>
      allowedCourses.map((course) => ({
        value: course.slug,
        label: course.title,
        hint: course.code,
      })),
    [allowedCourses],
  );

  const handleCourseChange = (nextSlug: string) => {
    setSelectedSlug(nextSlug);
    setDraftState(null);
  };

  const handleMove = (groupId: string, fromIndex: number, direction: -1 | 1) => {
    const toIndex = fromIndex + direction;
    const nextGroups = activeGroups.map((group) => {
      if (group.id !== groupId) return group;
      if (toIndex < 0 || toIndex >= group.items.length) return group;
      const items = [...group.items];
      const temp = items[fromIndex];
      items[fromIndex] = items[toIndex];
      items[toIndex] = temp;
      return { ...group, items };
    });
    setDraftState({ slug: activeSlug, groups: nextGroups });
  };

  const handleToggleVisibility = (groupId: string, itemSlug: string) => {
    const nextGroups = activeGroups.map((group) => {
      if (group.id !== groupId) return group;
      return {
        ...group,
        items: group.items.map((item) =>
          item.slug === itemSlug ? { ...item, isVisible: !item.isVisible } : item,
        ),
      };
    });
    setDraftState({ slug: activeSlug, groups: nextGroups });
  };

  const handleDiscard = () => {
    setDraftState(null);
  };

  const handleSave = async () => {
    if (!selectedCourse || !isDirty) return;
    const items: CourseModuleOverrideInput[] = activeGroups.flatMap((group) =>
      group.items.map((item, idx) => ({
        slug: item.slug,
        order_index: idx,
        is_visible: item.isVisible,
      })),
    );
    try {
      await saveMutation.mutateAsync({ items });
      setDraftState(null);
      onNotify('success', `Зміни для курсу «${selectedCourse.title}» збережено.`);
    } catch (err) {
      onNotify('error', formatAdminError(err));
    }
  };

  const handleConfirmReset = async () => {
    if (!selectedCourse) return;
    try {
      await resetMutation.mutateAsync();
      setDraftState(null);
      onNotify(
        'success',
        `Порядок і видимість модулів курсу «${selectedCourse.title}» скинуто до Git.`,
      );
    } catch (err) {
      onNotify('error', formatAdminError(err));
    } finally {
      setConfirmResetOpen(false);
    }
  };

  if (allowedCourses.length === 0 || !selectedCourse) {
    return (
      <div className="flex min-h-[260px] flex-col items-center justify-center gap-3 rounded-[10px] border border-border-glass bg-bg-surface/40 px-4 py-10 text-center">
        <div className="flex h-10 w-10 items-center justify-center rounded-[10px] border border-border-glass bg-bg-surface text-text-dim">
          <BookOpen size={18} strokeWidth={1.75} />
        </div>
        <div className="flex max-w-md flex-col gap-1">
          <h2 className="m-0 font-sans text-[14px] font-semibold text-text-main">
            Немає доступних курсів
          </h2>
          <p className="m-0 font-sans text-xs leading-relaxed text-text-muted">
            Керування модулями доступне для курсів, привʼязаних до ваших активних (не архівних)
            груп.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="w-full min-w-0 sm:w-[280px]">
          <Select
            value={activeSlug}
            onValueChange={handleCourseChange}
            options={courseOptions}
            ariaLabel="Обрати курс"
            disabled={isMutating}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isDirty && (
            <Button variant="ghost" size="sm" onClick={handleDiscard} disabled={isBusy}>
              <Undo2 size={13} strokeWidth={1.75} />
              <span>Скасувати</span>
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setConfirmResetOpen(true)}
            disabled={!hasPersistedOverrides || isBusy}
          >
            <RotateCcw size={13} strokeWidth={1.75} />
            <span>Скинути до Git</span>
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => void handleSave()}
            disabled={!isDirty || isBusy}
          >
            <Save size={13} strokeWidth={1.75} />
            <span>{saveMutation.isPending ? 'Збереження...' : 'Зберегти зміни'}</span>
          </Button>
        </div>
      </div>

      {/* Restrained 1-line Beta note */}
      <p className="m-0 font-sans text-xs leading-relaxed text-text-muted">
        Назви й розділи беруться з Git (
        <code className="rounded-[4px] bg-bg-surface px-1 py-0.5 font-mono text-[11px] text-text-dim">
          courses.yaml
        </code>
        ); тут керуєте видимістю і порядком модулів у межах розділу. Для студентів оновлення діє
        протягом ~2 хв.
      </p>

      {/* Content */}
      {overridesQuery.isLoading ? (
        <div className="flex min-h-[180px] items-center justify-center rounded-[10px] border border-border-glass bg-bg-surface/30 px-4 py-8">
          <span className="font-mono text-xs text-text-dim">Завантаження модулів курсу...</span>
        </div>
      ) : overridesQuery.isError ? (
        <div className="flex min-h-[180px] flex-col items-center justify-center gap-3 rounded-[10px] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-8 text-center">
          <p className="m-0 font-sans text-xs text-[var(--status-danger-fg)]">
            {formatAdminError(overridesQuery.error)}
          </p>
          <Button variant="secondary" size="sm" onClick={() => void overridesQuery.refetch()}>
            Спробувати ще раз
          </Button>
        </div>
      ) : (
        <div className="flex min-w-0 flex-col gap-3">
          {activeGroups.map((group) => {
            const visibleCount = group.items.filter((item) => item.isVisible).length;
            return (
              <section
                key={group.id}
                className="min-w-0 overflow-hidden rounded-[10px] border border-border-glass bg-bg-panel"
              >
                <div className="flex h-8 items-center justify-between gap-2 border-b border-border-subtle bg-bg-surface px-3">
                  <h2
                    className={cn(
                      'm-0 min-w-0 truncate font-mono text-[11px] font-semibold tracking-tight',
                      group.isDraftsGroup ? 'text-[var(--status-warn-fg)]' : 'text-text-muted',
                    )}
                  >
                    {group.label}
                  </h2>
                  <span className="shrink-0 font-mono text-[10.5px] text-text-dim tabular-nums">
                    {visibleCount}/{group.items.length}
                  </span>
                </div>

                <ul className="m-0 list-none divide-y divide-border-subtle p-0">
                  {group.items.map((row, idx) => {
                    const serverRow = serverStateMap.get(row.slug);
                    const isModifiedFromGit =
                      row.isVisible !== row.defaultVisible || idx !== row.defaultIndex;
                    const isUnsaved =
                      serverRow !== undefined &&
                      (serverRow.isVisible !== row.isVisible || serverRow.index !== idx);
                    const showChangedLabel = isModifiedFromGit || isUnsaved;

                    return (
                      <li
                        key={row.slug}
                        className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-3 py-2 transition-colors hover:bg-bg-surface-hover sm:flex-nowrap"
                      >
                        <div
                          className={cn(
                            'flex min-w-0 flex-1 items-center gap-2.5',
                            !row.isVisible && 'opacity-70',
                          )}
                        >
                          <span className="w-5 shrink-0 font-mono text-[11px] text-text-dim tabular-nums">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className="min-w-0 truncate font-sans text-[13px] font-medium text-text-main">
                                {row.title}
                              </span>
                              {showChangedLabel && (
                                <span
                                  className={cn(
                                    'shrink-0 font-mono text-[10px] font-medium',
                                    isUnsaved ? 'text-accent' : 'text-text-dim',
                                  )}
                                >
                                  змінено
                                </span>
                              )}
                            </div>
                            <span className="block truncate font-mono text-[11px] text-text-dim">
                              {row.slug}
                            </span>
                          </div>
                        </div>

                        <div className="ml-auto flex shrink-0 items-center gap-1 sm:ml-0">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            aria-label={`Підняти «${row.title}» вище`}
                            disabled={idx === 0 || isBusy}
                            onClick={() => handleMove(group.id, idx, -1)}
                          >
                            <ArrowUp size={13} strokeWidth={1.75} />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            aria-label={`Опустити «${row.title}» нижче`}
                            disabled={idx === group.items.length - 1 || isBusy}
                            onClick={() => handleMove(group.id, idx, 1)}
                          >
                            <ArrowDown size={13} strokeWidth={1.75} />
                          </Button>
                          <button
                            type="button"
                            disabled={isBusy}
                            aria-pressed={row.isVisible}
                            aria-label={`Видимість модуля «${row.title}»`}
                            onClick={() => handleToggleVisibility(group.id, row.slug)}
                            className={cn(
                              'ml-0.5 inline-flex h-7 min-w-[98px] cursor-pointer items-center justify-center gap-1.5 rounded-[6px] border px-2 font-mono text-[11px] font-medium transition-colors disabled:pointer-events-none disabled:opacity-45',
                              row.isVisible
                                ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-fg)] hover:opacity-90'
                                : 'border-border-glass bg-bg-surface text-text-muted hover:border-border-glass-hover hover:text-text-main',
                            )}
                          >
                            {row.isVisible ? (
                              <>
                                <Eye size={12} strokeWidth={1.75} />
                                <span>Видно</span>
                              </>
                            ) : (
                              <>
                                <EyeOff size={12} strokeWidth={1.75} />
                                <span>Приховано</span>
                              </>
                            )}
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      <ConfirmModal
        open={confirmResetOpen}
        onOpenChange={setConfirmResetOpen}
        title="Скинути налаштування модулів?"
        description={`Усі збережені зміни порядку та видимості для курсу «${selectedCourse.title}» буде видалено, і модулі повернуться до стану з Git (courses.yaml).`}
        confirmLabel={resetMutation.isPending ? 'Скидання...' : 'Скинути до Git'}
        variant="danger"
        pending={resetMutation.isPending}
        onConfirm={handleConfirmReset}
      />
    </div>
  );
}
