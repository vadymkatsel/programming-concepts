import { Pencil, Plus, Search, Trash2, Upload, UserMinus, X } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { ApiError } from '@/shared/lib/api';
import { cn } from '@/shared/lib/cn';
import { ALLOWED_DOMAIN_AT } from '@/shared/lib/config';
import { Badge, Button, ConfirmModal, Input, Modal, Select } from '@/shared/ui';
import { formatAdminError } from '../api';
import {
  useBulkDetachGroupStudents,
  useCreateGroup,
  useDeleteGroup,
  useDetachGroupStudent,
  useGroupStudents,
  useGroups,
  useStreams,
  useUpdateGroup,
  useUpsertGroupStudent,
  useUsers,
} from '../hooks';
import type { GroupDetail } from '../types';
import { CsvImportModal } from './CsvImportModal';

type ConfirmTarget =
  | { kind: 'group'; item: GroupDetail }
  | { kind: 'student'; email: string; groupName: string }
  | { kind: 'bulk-detach'; emails: string[]; groupName: string };

export interface GroupsTabProps {
  isSuperadmin: boolean;
  initialGroupId?: string | null;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export function GroupsTab({ isSuperadmin, initialGroupId = null, onNotify }: GroupsTabProps) {
  const [streamFilter, setStreamFilter] = useState('__all__');
  const [includeInactive, setIncludeInactive] = useState(false);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(initialGroupId ?? null);

  useEffect(() => {
    if (!initialGroupId) return;
    setStreamFilter('__all__');
    setSelectedGroupId(initialGroupId);
  }, [initialGroupId]);

  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<GroupDetail | null>(null);
  const [groupStreamId, setGroupStreamId] = useState('');
  const [groupName, setGroupName] = useState('');
  const [groupActive, setGroupActive] = useState(true);
  const [selectedTeacherIds, setSelectedTeacherIds] = useState<string[]>([]);

  const [studentEmail, setStudentEmail] = useState('');
  const [studentName, setStudentName] = useState('');
  const [debouncedEmailQuery, setDebouncedEmailQuery] = useState('');
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);

  const [confirmTarget, setConfirmTarget] = useState<ConfirmTarget | null>(null);
  const [reassignConfirm, setReassignConfirm] = useState<{
    email: string;
    fullName: string;
    currentGroupName: string;
    currentStreamCode: string;
  } | null>(null);
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [selectedEmails, setSelectedEmails] = useState<Set<string>>(() => new Set());
  const [rosterSearch, setRosterSearch] = useState('');
  const selectAllRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const trimmed = studentEmail.trim();
    const timer = window.setTimeout(() => {
      setDebouncedEmailQuery(trimmed);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [studentEmail]);

  const streamsQuery = useStreams(true);
  const streams = streamsQuery.data ?? [];

  const groupsQuery = useGroups({
    streamId: streamFilter === '__all__' ? undefined : streamFilter,
    includeInactive,
  });
  const groups = groupsQuery.data ?? [];
  const activeGroup = groups.find((g) => g.id === selectedGroupId) ?? groups[0] ?? null;

  useEffect(() => {
    if (activeGroup && activeGroup.id !== selectedGroupId) {
      setSelectedGroupId(activeGroup.id);
    }
  }, [activeGroup, selectedGroupId]);

  const studentsQuery = useGroupStudents(activeGroup?.id ?? null);
  const roster = studentsQuery.data ?? [];
  const activeGroupId = activeGroup?.id ?? null;

  useEffect(() => {
    setSelectedEmails(new Set());
    setRosterSearch('');
  }, [activeGroupId]);

  const normalizedRosterSearch = rosterSearch.trim().toLowerCase();
  const filteredRoster = normalizedRosterSearch
    ? roster.filter(
        (item) =>
          item.email.toLowerCase().includes(normalizedRosterSearch) ||
          item.full_name.toLowerCase().includes(normalizedRosterSearch),
      )
    : roster;

  const visibleSelectedEmails = roster
    .map((item) => item.email)
    .filter((email) => selectedEmails.has(email));
  const filteredSelectedCount = filteredRoster.filter((item) =>
    selectedEmails.has(item.email),
  ).length;
  const allSelected = filteredRoster.length > 0 && filteredSelectedCount === filteredRoster.length;
  const someSelected = filteredSelectedCount > 0 && !allSelected;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someSelected;
    }
  }, [someSelected]);

  const rosterEmails = new Set(roster.map((item) => item.email.trim().toLowerCase()));
  const suggestUsersQuery = useUsers(
    {
      role: isSuperadmin ? 'student' : undefined,
      q: debouncedEmailQuery,
    },
    Boolean(activeGroup && debouncedEmailQuery.length >= 2),
  );
  const emailSuggestions = (suggestUsersQuery.data ?? [])
    .filter((candidate) => !rosterEmails.has(candidate.email.trim().toLowerCase()))
    .slice(0, 6);

  useEffect(() => {
    const normalized = studentEmail.trim().toLowerCase();
    if (!normalized || studentName.trim()) return;
    const exactMatch = (suggestUsersQuery.data ?? []).find(
      (candidate) => candidate.email.trim().toLowerCase() === normalized,
    );
    if (exactMatch?.full_name.trim()) {
      setStudentName(exactMatch.full_name.trim());
    }
  }, [studentEmail, studentName, suggestUsersQuery.data]);

  const teachersQuery = useUsers({ role: 'teacher' }, isSuperadmin && groupModalOpen);
  const adminsQuery = useUsers({ role: 'superadmin' }, isSuperadmin && groupModalOpen);
  const availableTeachers = [...(teachersQuery.data ?? []), ...(adminsQuery.data ?? [])].filter(
    (item, idx, arr) => arr.findIndex((x) => x.id === item.id) === idx,
  );

  const createGroupMut = useCreateGroup();
  const updateGroupMut = useUpdateGroup();
  const deleteGroupMut = useDeleteGroup();
  const upsertStudentMut = useUpsertGroupStudent(activeGroup?.id ?? '');
  const detachStudentMut = useDetachGroupStudent(activeGroup?.id ?? '');
  const bulkDetachMut = useBulkDetachGroupStudents(activeGroup?.id ?? '');

  const streamFilterOptions = [
    { value: '__all__', label: 'Усі потоки' },
    ...streams.map((s) => ({
      value: s.id,
      label: s.code,
      hint: s.is_archived ? 'архів' : undefined,
    })),
  ];

  const streamSelectOptions = streams.map((s) => ({
    value: s.id,
    label: `${s.code} — ${s.name}`,
    hint: s.is_archived ? 'архів' : undefined,
  }));

  const openCreateGroup = () => {
    setEditingGroup(null);
    setGroupStreamId(streamFilter !== '__all__' ? streamFilter : (streams[0]?.id ?? ''));
    setGroupName('');
    setGroupActive(true);
    setSelectedTeacherIds([]);
    setGroupModalOpen(true);
  };

  const openEditGroup = (g: GroupDetail) => {
    setEditingGroup(g);
    setGroupStreamId(g.stream_id);
    setGroupName(g.name);
    setGroupActive(g.is_active);
    setSelectedTeacherIds(g.teachers.map((t) => t.id));
    setGroupModalOpen(true);
  };

  const toggleTeacher = (id: string) => {
    setSelectedTeacherIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleGroupSubmit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      if (editingGroup) {
        await updateGroupMut.mutateAsync({
          id: editingGroup.id,
          body: {
            name: groupName,
            is_active: groupActive,
            teacher_ids: selectedTeacherIds,
          },
        });
        onNotify('success', `Групу «${groupName}» оновлено.`);
      } else {
        if (!groupStreamId) {
          onNotify('error', 'Спочатку створіть або оберіть потік.');
          return;
        }
        const created = await createGroupMut.mutateAsync({
          stream_id: groupStreamId,
          name: groupName,
          is_active: groupActive,
          teacher_ids: selectedTeacherIds,
        });
        setSelectedGroupId(created.id);
        onNotify('success', `Групу «${created.name}» створено.`);
      }
      setGroupModalOpen(false);
    } catch (err) {
      onNotify('error', formatAdminError(err));
    }
  };

  const handleAddStudent = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeGroup) return;
    const email = studentEmail.trim();
    const fullName = studentName.trim();
    try {
      const added = await upsertStudentMut.mutateAsync({
        email,
        full_name: fullName,
      });
      setStudentEmail('');
      setStudentName('');
      setSuggestionsOpen(false);
      onNotify(
        'success',
        added.status === 'registered'
          ? `Студента ${added.email} прикріплено до «${activeGroup.name}».`
          : `Email ${added.email} додано до списку очікування «${activeGroup.name}».`,
      );
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.status === 409 &&
        err.details?.reason === 'ALREADY_IN_GROUP'
      ) {
        setSuggestionsOpen(false);
        setReassignConfirm({
          email,
          fullName,
          currentGroupName: String(err.details.current_group_name ?? ''),
          currentStreamCode: String(err.details.current_stream_code ?? ''),
        });
        return;
      }
      onNotify('error', formatAdminError(err));
    }
  };

  const handleConfirmReassign = async () => {
    if (!activeGroup || !reassignConfirm) return;
    try {
      const added = await upsertStudentMut.mutateAsync({
        email: reassignConfirm.email,
        full_name: reassignConfirm.fullName,
        confirm_reassign: true,
      });
      setStudentEmail('');
      setStudentName('');
      setReassignConfirm(null);
      onNotify(
        'success',
        added.status === 'registered'
          ? `Студента ${added.email} переведено до «${activeGroup.name}».`
          : `Email ${added.email} переведено до списку очікування «${activeGroup.name}».`,
      );
    } catch (err) {
      setReassignConfirm(null);
      onNotify('error', formatAdminError(err));
    }
  };

  const toggleStudentSelection = (email: string) => {
    setSelectedEmails((prev) => {
      const next = new Set(prev);
      if (next.has(email)) next.delete(email);
      else next.add(email);
      return next;
    });
  };

  const toggleSelectAll = () => {
    setSelectedEmails((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        for (const item of filteredRoster) next.delete(item.email);
      } else {
        for (const item of filteredRoster) next.add(item.email);
      }
      return next;
    });
  };

  const handleConfirmAction = async () => {
    if (!confirmTarget) return;
    try {
      if (confirmTarget.kind === 'group') {
        await deleteGroupMut.mutateAsync(confirmTarget.item.id);
        if (selectedGroupId === confirmTarget.item.id) setSelectedGroupId(null);
        onNotify('success', `Групу «${confirmTarget.item.name}» видалено.`);
      } else if (confirmTarget.kind === 'bulk-detach') {
        const res = await bulkDetachMut.mutateAsync({ emails: confirmTarget.emails });
        setSelectedEmails(new Set());
        const missingNote =
          res.not_found_emails.length > 0
            ? ` Не знайдено у групі: ${res.not_found_emails.length}.`
            : '';
        onNotify(
          'success',
          `Відкріплено ${res.detached_count} студ. від «${confirmTarget.groupName}» (переведено у Слухачі).${missingNote}`,
        );
      } else {
        await detachStudentMut.mutateAsync(confirmTarget.email);
        setSelectedEmails((prev) => {
          if (!prev.has(confirmTarget.email)) return prev;
          const next = new Set(prev);
          next.delete(confirmTarget.email);
          return next;
        });
        onNotify('success', `${confirmTarget.email} відкріплено (переведено у Слухачі).`);
      }
    } catch (err) {
      onNotify('error', formatAdminError(err));
    } finally {
      setConfirmTarget(null);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-6">
      {/* Groups Table */}
      <section className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-0.5">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="m-0 font-sans text-[13px] font-semibold tracking-[-0.01em] text-text-main">
              Групи{' '}
              <span className="font-mono text-xs font-normal text-text-dim tabular-nums">
                ({groups.length})
              </span>
            </h2>
            <div className="w-40">
              <Select
                size="sm"
                value={streamFilter}
                onValueChange={setStreamFilter}
                options={streamFilterOptions}
                ariaLabel="Фільтр за потоком"
              />
            </div>
            <label className="flex cursor-pointer items-center gap-1.5 font-sans text-xs text-text-muted">
              <input
                type="checkbox"
                checked={includeInactive}
                onChange={(e) => setIncludeInactive(e.target.checked)}
                className="accent-[var(--accent-color)]"
              />
              <span>Неактивні</span>
            </label>
          </div>
          {isSuperadmin && (
            <span
              className="inline-flex"
              title={
                streams.length === 0
                  ? 'Спочатку створіть хоча б один потік у вкладці «Потоки й роботи»'
                  : undefined
              }
            >
              <Button
                variant="primary"
                size="sm"
                onClick={openCreateGroup}
                disabled={streams.length === 0}
              >
                <Plus size={13} strokeWidth={2} />
                <span>Нова група</span>
              </Button>
            </span>
          )}
        </div>

        <div className="overflow-x-auto rounded-[10px] border border-border-glass bg-bg-surface">
          <table className="w-full min-w-[660px] border-collapse text-left">
            <thead>
              <tr className="h-8 border-b border-border-glass bg-bg-panel-solid font-sans text-[11px] font-medium tracking-[0.02em] text-text-dim uppercase">
                <th className="px-3">Група</th>
                <th className="px-3">Потік</th>
                <th className="px-3">Викладачі</th>
                <th className="px-3 text-right">Студ.</th>
                <th className="px-3 text-right">Очікують</th>
                <th className="px-3">Статус</th>
                {isSuperadmin && <th className="px-3 text-right">Дії</th>}
              </tr>
            </thead>
            <tbody>
              {groupsQuery.isLoading ? (
                <tr>
                  <td
                    colSpan={isSuperadmin ? 7 : 6}
                    className="px-3 py-6 text-center font-sans text-xs text-text-dim"
                  >
                    Завантаження груп...
                  </td>
                </tr>
              ) : groupsQuery.isError ? (
                <tr>
                  <td
                    colSpan={isSuperadmin ? 7 : 6}
                    className="px-3 py-6 text-center font-sans text-xs text-[var(--status-danger-fg)]"
                  >
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <span>Не вдалося завантажити групи.</span>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void groupsQuery.refetch()}
                      >
                        Спробувати ще раз
                      </Button>
                    </div>
                  </td>
                </tr>
              ) : groups.length === 0 ? (
                <tr>
                  <td
                    colSpan={isSuperadmin ? 7 : 6}
                    className="px-3 py-6 text-center font-sans text-xs text-text-dim"
                  >
                    Груп не знайдено.
                  </td>
                </tr>
              ) : (
                groups.map((g) => {
                  const selected = activeGroup?.id === g.id;
                  return (
                    <tr
                      key={g.id}
                      onClick={() => setSelectedGroupId(g.id)}
                      className={cn(
                        'h-9 cursor-pointer border-b border-border-subtle text-xs transition-colors last:border-b-0',
                        selected ? 'bg-accent-soft' : 'hover:bg-bg-surface-hover',
                      )}
                    >
                      <td className="px-3 font-mono font-semibold text-text-main">{g.name}</td>
                      <td className="px-3 font-mono text-[11px] text-text-muted">
                        {g.stream_code}
                      </td>
                      <td className="max-w-[220px] truncate px-3 font-sans text-text-muted">
                        {g.teachers.length > 0
                          ? g.teachers.map((t) => t.full_name || t.email).join(', ')
                          : '—'}
                      </td>
                      <td className="px-3 text-right font-mono text-text-main tabular-nums">
                        {g.students_count}
                      </td>
                      <td className="px-3 text-right font-mono text-text-muted tabular-nums">
                        {g.preassigned_count}
                      </td>
                      <td className="px-3">
                        <Badge variant={g.is_active && !g.is_archived ? 'success' : 'default'}>
                          {g.is_archived ? 'Архів' : g.is_active ? 'Активна' : 'Вимкнена'}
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
                              title="Редагувати групу"
                              aria-label="Редагувати групу"
                              onClick={() => openEditGroup(g)}
                            >
                              <Pencil size={13} strokeWidth={1.75} />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 hover:text-[var(--status-danger-fg)]"
                              title="Видалити порожню групу"
                              aria-label="Видалити порожню групу"
                              onClick={() => setConfirmTarget({ kind: 'group', item: g })}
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

      {/* Group Roster Section */}
      {activeGroup && (
        <section className="flex min-w-0 flex-col gap-3 border-t border-border-subtle pt-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-0.5">
            <h2 className="m-0 font-sans text-[13px] font-semibold tracking-[-0.01em] text-text-main">
              Склад групи:{' '}
              <span className="font-mono text-xs font-semibold text-accent">
                {activeGroup.name}
              </span>{' '}
              <span className="font-mono text-xs font-normal text-text-dim tabular-nums">
                ({normalizedRosterSearch ? `${filteredRoster.length} / ` : ''}
                {roster.length})
              </span>
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-52">
                <Search
                  size={13}
                  strokeWidth={1.75}
                  className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-text-dim"
                />
                <Input
                  type="text"
                  aria-label="Пошук у складі групи"
                  placeholder="Пошук за email або ПІБ..."
                  value={rosterSearch}
                  onChange={(e) => setRosterSearch(e.target.value)}
                  className="h-7 pr-7 pl-8 text-[11px]"
                />
                {rosterSearch && (
                  <button
                    type="button"
                    aria-label="Очистити пошук"
                    onClick={() => setRosterSearch('')}
                    className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer border-0 bg-transparent p-0.5 text-text-dim hover:text-text-main"
                  >
                    <X size={12} strokeWidth={1.75} />
                  </button>
                )}
              </div>
              {visibleSelectedEmails.length > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  className="hover:border-[var(--status-danger-border)] hover:text-[var(--status-danger-fg)]"
                  disabled={bulkDetachMut.isPending}
                  onClick={() =>
                    setConfirmTarget({
                      kind: 'bulk-detach',
                      emails: visibleSelectedEmails,
                      groupName: activeGroup.name,
                    })
                  }
                >
                  <UserMinus size={13} strokeWidth={1.75} />
                  <span>Відкріпити обраних ({visibleSelectedEmails.length})</span>
                </Button>
              )}
              <Button variant="secondary" size="sm" onClick={() => setCsvModalOpen(true)}>
                <Upload size={13} strokeWidth={1.75} />
                <span>Імпорт CSV</span>
              </Button>
            </div>
          </div>

          <form
            className="flex flex-col gap-2.5 rounded-[10px] border border-border-glass bg-bg-surface p-3.5 sm:flex-row sm:items-end"
            onSubmit={handleAddStudent}
          >
            <div className="relative flex min-w-0 flex-1 flex-col gap-1 font-sans text-xs font-medium text-text-muted">
              <label htmlFor="roster-student-email">Email студента *</label>
              <Input
                id="roster-student-email"
                mono
                type="email"
                required
                autoComplete="off"
                placeholder={`student${ALLOWED_DOMAIN_AT}`}
                value={studentEmail}
                onFocus={() => setSuggestionsOpen(true)}
                onBlur={() => {
                  window.setTimeout(() => setSuggestionsOpen(false), 150);
                }}
                onChange={(e) => {
                  setStudentEmail(e.target.value);
                  setSuggestionsOpen(true);
                }}
              />
              {suggestionsOpen &&
                debouncedEmailQuery.length >= 2 &&
                emailSuggestions.length > 0 && (
                  <div
                    role="listbox"
                    aria-label="Підказки студентів"
                    className="absolute top-[calc(100%+4px)] right-0 left-0 z-30 max-h-52 overflow-y-auto rounded-[8px] border border-border-glass bg-bg-panel-solid p-1 text-text-main shadow-[0_12px_36px_rgba(0,0,0,0.32)]"
                  >
                    {emailSuggestions.map((candidate) => (
                      <button
                        key={candidate.id}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setStudentEmail(candidate.email);
                          if (candidate.full_name.trim()) {
                            setStudentName(candidate.full_name.trim());
                          }
                          setSuggestionsOpen(false);
                        }}
                        className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-[6px] border-0 bg-transparent px-2.5 py-1.5 text-left transition-colors hover:bg-bg-surface-hover"
                      >
                        <div className="flex min-w-0 flex-col">
                          <span className="truncate font-mono text-[11px] text-text-main">
                            {candidate.email}
                          </span>
                          <span className="truncate font-sans text-[11px] text-text-muted">
                            {candidate.full_name || 'Імʼя не вказано'}
                          </span>
                        </div>
                        <span className="shrink-0 font-mono text-[10px] text-text-dim">
                          {candidate.group_name ?? 'Слухач'}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-1 font-sans text-xs font-medium text-text-muted">
              <label htmlFor="roster-student-name">ПІБ</label>
              <Input
                id="roster-student-name"
                placeholder="Олена Коваленко"
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
              />
            </div>
            <Button
              type="submit"
              variant="primary"
              disabled={upsertStudentMut.isPending}
              className="shrink-0"
            >
              <Plus size={13} strokeWidth={2} />
              <span>Додати</span>
            </Button>
          </form>

          <div className="max-h-[380px] overflow-auto rounded-[10px] border border-border-glass bg-bg-surface">
            <table className="w-full min-w-[560px] border-collapse text-left">
              <thead className="sticky top-0 z-10 bg-bg-panel-solid">
                <tr className="h-8 border-b border-border-glass bg-bg-panel-solid font-sans text-[11px] font-medium tracking-[0.02em] text-text-dim uppercase">
                  <th className="w-9 px-3">
                    <input
                      ref={selectAllRef}
                      type="checkbox"
                      aria-label="Обрати всіх студентів"
                      disabled={filteredRoster.length === 0}
                      checked={allSelected}
                      onChange={toggleSelectAll}
                      className="cursor-pointer accent-[var(--accent-color)] disabled:cursor-not-allowed"
                    />
                  </th>
                  <th className="px-3">Email</th>
                  <th className="px-3">ПІБ</th>
                  <th className="px-3">Статус</th>
                  <th className="px-3 text-right">Дії</th>
                </tr>
              </thead>
              <tbody>
                {studentsQuery.isLoading ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-3 py-6 text-center font-sans text-xs text-text-dim"
                    >
                      Завантаження списку...
                    </td>
                  </tr>
                ) : studentsQuery.isError ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-3 py-6 text-center font-sans text-xs text-[var(--status-danger-fg)]"
                    >
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <span>Не вдалося завантажити склад групи.</span>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void studentsQuery.refetch()}
                        >
                          Спробувати ще раз
                        </Button>
                      </div>
                    </td>
                  </tr>
                ) : roster.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-3 py-6 text-center font-sans text-xs text-text-dim"
                    >
                      У цій групі поки немає студентів.
                    </td>
                  </tr>
                ) : filteredRoster.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-3 py-6 text-center font-sans text-xs text-text-dim"
                    >
                      Нікого не знайдено за запитом «{rosterSearch.trim()}».
                    </td>
                  </tr>
                ) : (
                  filteredRoster.map((st) => {
                    const isChecked = selectedEmails.has(st.email);
                    return (
                      <tr
                        key={st.email}
                        className={cn(
                          'h-9 border-b border-border-subtle text-xs transition-colors last:border-b-0',
                          isChecked ? 'bg-accent-soft' : 'hover:bg-bg-surface-hover',
                        )}
                      >
                        <td className="w-9 px-3">
                          <input
                            type="checkbox"
                            aria-label={`Обрати ${st.email}`}
                            checked={isChecked}
                            onChange={() => toggleStudentSelection(st.email)}
                            className="cursor-pointer accent-[var(--accent-color)]"
                          />
                        </td>
                        <td className="px-3 font-mono text-text-main">{st.email}</td>
                        <td className="px-3 font-sans text-text-muted">{st.full_name || '—'}</td>
                        <td className="px-3">
                          <Badge variant={st.status === 'registered' ? 'success' : 'warn'}>
                            {st.status === 'registered' ? 'Зареєстрований' : 'Очікує входу'}
                          </Badge>
                        </td>
                        <td className="px-3 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-[11px] hover:text-[var(--status-danger-fg)]"
                            disabled={detachStudentMut.isPending || bulkDetachMut.isPending}
                            onClick={() =>
                              setConfirmTarget({
                                kind: 'student',
                                email: st.email,
                                groupName: activeGroup.name,
                              })
                            }
                          >
                            <UserMinus size={12} strokeWidth={1.75} />
                            <span>Відкріпити</span>
                          </Button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Group Create/Edit Modal (Superadmin) */}
      <Modal
        open={groupModalOpen}
        onOpenChange={setGroupModalOpen}
        title={editingGroup ? `Редагувати групу ${editingGroup.name}` : 'Нова група'}
        description="Привʼязка до потоку та закріплених викладачів."
      >
        <form className="flex flex-col gap-3.5" onSubmit={handleGroupSubmit}>
          {!editingGroup && (
            <div className="flex flex-col gap-1 font-sans text-xs font-medium text-text-muted">
              <span>Потік *</span>
              <Select
                value={groupStreamId}
                onValueChange={setGroupStreamId}
                options={streamSelectOptions}
                placeholder="Оберіть потік"
                ariaLabel="Потік"
              />
            </div>
          )}

          <div className="flex flex-col gap-1 font-sans text-xs font-medium text-text-muted">
            <label htmlFor="group-name-input">Назва групи *</label>
            <Input
              id="group-name-input"
              mono
              required
              placeholder="BE-1"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="flex cursor-pointer items-center gap-2 font-sans text-xs text-text-main">
              <input
                type="checkbox"
                checked={groupActive}
                onChange={(e) => setGroupActive(e.target.checked)}
                className="accent-[var(--accent-color)]"
              />
              <span>Активна група</span>
            </label>
            <p className="m-0 pl-5 font-sans text-[11px] leading-relaxed text-text-dim">
              Вимкнена група зникає з робочих списків і закриває новий запис на захисти, але зберігає
              історію оцінок. У кінці семестру зручніше архівувати весь потік.
            </p>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="font-sans text-xs font-medium text-text-muted">Викладачі групи</span>
            <div className="max-h-40 overflow-y-auto rounded-[8px] border border-border-glass bg-bg-surface p-2">
              {teachersQuery.isLoading || adminsQuery.isLoading ? (
                <p className="m-0 py-2 text-center font-sans text-xs text-text-dim">
                  Завантаження списку...
                </p>
              ) : availableTeachers.length === 0 ? (
                <p className="m-0 py-2 text-center font-sans text-xs text-text-dim">
                  Немає доступних викладачів.
                </p>
              ) : (
                <div className="flex flex-col gap-1">
                  {availableTeachers.map((t) => (
                    <label
                      key={t.id}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-[6px] px-2 py-1 text-xs hover:bg-bg-surface-hover"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={selectedTeacherIds.includes(t.id)}
                          onChange={() => toggleTeacher(t.id)}
                          className="accent-[var(--accent-color)]"
                        />
                        <span className="truncate font-sans text-text-main">
                          {t.full_name || t.email}
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-text-dim">{t.role}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-border-subtle pt-3">
            <Button variant="secondary" onClick={() => setGroupModalOpen(false)}>
              Скасувати
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={createGroupMut.isPending || updateGroupMut.isPending}
            >
              {editingGroup ? 'Зберегти' : 'Створити'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Confirm Delete / Detach Modal */}
      <ConfirmModal
        open={confirmTarget !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmTarget(null);
        }}
        title={
          confirmTarget?.kind === 'group'
            ? 'Видалити групу?'
            : confirmTarget?.kind === 'bulk-detach'
              ? `Відкріпити ${confirmTarget.emails.length} студ.?`
              : 'Відкріпити студента?'
        }
        description={
          confirmTarget?.kind === 'group'
            ? `Групу «${confirmTarget.item.name}» буде видалено назавжди (разом із незареєстрованими студентами в очікуванні). Якщо вже є зареєстровані студенти або сесії захисту — замість видалення вимкніть групу через редагування.`
            : confirmTarget?.kind === 'bulk-detach'
              ? `Обраних студентів (${confirmTarget.emails.length}) буде відкріплено від «${confirmTarget.groupName}» і переведено у Слухачі. Історія захистів збережеться.`
              : confirmTarget
                ? `${confirmTarget.email} буде відкріплено від «${confirmTarget.groupName}» і переведено у Слухачі. Історія захистів збережеться.`
                : ''
        }
        confirmLabel={confirmTarget?.kind === 'group' ? 'Видалити' : 'Відкріпити'}
        pending={deleteGroupMut.isPending || detachStudentMut.isPending || bulkDetachMut.isPending}
        onConfirm={handleConfirmAction}
      />

      {/* Confirm Student Reassignment Modal */}
      <ConfirmModal
        open={reassignConfirm !== null}
        onOpenChange={(open) => {
          if (!open) setReassignConfirm(null);
        }}
        title="Перевести студента до іншої групи?"
        description={
          reassignConfirm && activeGroup
            ? `Студент ${reassignConfirm.email} уже прикріплений до групи «${reassignConfirm.currentGroupName || 'іншої групи'}»${reassignConfirm.currentStreamCode ? ` (${reassignConfirm.currentStreamCode})` : ''}. Перевести його до «${activeGroup.name}» (${activeGroup.stream_code})?`
            : ''
        }
        confirmLabel="Перевести"
        variant="primary"
        pending={upsertStudentMut.isPending}
        onConfirm={handleConfirmReassign}
      />

      {/* Group CSV Import Modal */}
      <CsvImportModal
        open={csvModalOpen}
        onOpenChange={setCsvModalOpen}
        target={activeGroup ? { kind: 'group', id: activeGroup.id, label: activeGroup.name } : null}
        isSuperadmin={isSuperadmin}
        onNotify={onNotify}
      />
    </div>
  );
}
