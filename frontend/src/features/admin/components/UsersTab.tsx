import { useEffect, useState } from 'react';
import type { AuthMe } from '@/features/auth';
import { Badge, Button, ConfirmModal, Input, Select } from '@/shared/ui';
import { formatAdminError } from '../api';
import { useGroups, useStreams, useUpdateUser, useUsers } from '../hooks';
import type { AdminRole, UserAdmin } from '../types';

const ROLE_FILTER_OPTIONS = [
  { value: '__all__', label: 'Усі ролі' },
  { value: 'student', label: 'Студенти' },
  { value: 'teacher', label: 'Викладачі' },
  { value: 'superadmin', label: 'Суперадміни' },
];

const ROLE_OPTIONS = [
  { value: 'student', label: 'Студент' },
  { value: 'teacher', label: 'Викладач' },
  { value: 'superadmin', label: 'Суперадмін' },
];

const ROLE_LABELS: Record<AdminRole, string> = {
  student: 'Студент',
  teacher: 'Викладач',
  superadmin: 'Суперадмін',
};

const LISTENERS_FILTER_HINT =
  'Вимкніть фільтр «Лише слухачі», щоб фільтрувати за потоком, групою або роллю';

export interface UsersTabProps {
  currentUser: AuthMe;
  isSuperadmin: boolean;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export function UsersTab({ currentUser, isSuperadmin, onNotify }: UsersTabProps) {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [streamFilter, setStreamFilter] = useState('__all__');
  const [groupFilter, setGroupFilter] = useState('__all__');
  const [roleFilter, setRoleFilter] = useState('__all__');
  const [unassignedOnly, setUnassignedOnly] = useState(false);
  const [pendingSuperadmin, setPendingSuperadmin] = useState<UserAdmin | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const streamsQuery = useStreams(true);
  const streams = streamsQuery.data ?? [];

  const groupsQuery = useGroups({
    streamId: streamFilter === '__all__' ? undefined : streamFilter,
    includeInactive: true,
  });
  const groups = groupsQuery.data ?? [];

  const usersQuery = useUsers({
    role:
      isSuperadmin && !unassignedOnly && roleFilter !== '__all__'
        ? (roleFilter as AdminRole)
        : undefined,
    streamId: !unassignedOnly && streamFilter !== '__all__' ? streamFilter : undefined,
    groupId: !unassignedOnly && groupFilter !== '__all__' ? groupFilter : undefined,
    q: debouncedSearch || undefined,
    unassignedOnly: isSuperadmin ? unassignedOnly : false,
  });
  const users = usersQuery.data ?? [];

  const updateUserMut = useUpdateUser();

  const streamOptions = [
    { value: '__all__', label: 'Усі потоки' },
    ...streams.map((s) => ({ value: s.id, label: s.code })),
  ];

  const groupFilterOptions = [
    { value: '__all__', label: 'Усі групи' },
    ...groups.map((g) => ({ value: g.id, label: g.name, hint: g.stream_code })),
  ];

  const assignGroupOptions = [
    { value: '__none__', label: 'Без групи (Слухач)' },
    ...groups.map((g) => ({ value: g.id, label: g.name, hint: g.stream_code })),
  ];

  const handleToggleUnassigned = (checked: boolean) => {
    setUnassignedOnly(checked);
    if (checked) {
      setStreamFilter('__all__');
      setGroupFilter('__all__');
      setRoleFilter('__all__');
    }
  };

  const applyRoleChange = async (u: UserAdmin, nextRole: AdminRole) => {
    try {
      await updateUserMut.mutateAsync({
        id: u.id,
        body: { role: nextRole },
      });
      onNotify('success', `Роль ${u.email} змінено на «${ROLE_LABELS[nextRole]}».`);
    } catch (err) {
      onNotify('error', formatAdminError(err));
    }
  };

  const handleRoleChange = (u: UserAdmin, nextRole: string) => {
    if (nextRole === u.role) return;
    if (nextRole === 'superadmin') {
      setPendingSuperadmin(u);
      return;
    }
    void applyRoleChange(u, nextRole as AdminRole);
  };

  const handleConfirmSuperadmin = async () => {
    if (!pendingSuperadmin) return;
    await applyRoleChange(pendingSuperadmin, 'superadmin');
    setPendingSuperadmin(null);
  };

  const handleGroupChange = async (u: UserAdmin, nextGroup: string) => {
    const targetGroupId = nextGroup === '__none__' ? null : nextGroup;
    if (targetGroupId === u.group_id) return;
    try {
      await updateUserMut.mutateAsync({
        id: u.id,
        body: { group_id: targetGroupId },
      });
      onNotify(
        'success',
        targetGroupId === null
          ? `${u.email} переведено у Слухачі.`
          : `Групу для ${u.email} оновлено.`,
      );
    } catch (err) {
      onNotify('error', formatAdminError(err));
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-3.5">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-0.5">
        <h2 className="m-0 font-sans text-[13px] font-semibold tracking-[-0.01em] text-text-main">
          {isSuperadmin ? 'Користувачі' : 'Студенти потоку'}{' '}
          <span className="font-mono text-xs font-normal text-text-dim tabular-nums">
            ({users.length})
          </span>
        </h2>
      </div>

      {/* Filters Toolbar */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-[10px] border border-border-glass bg-bg-surface p-3">
        <div className="min-w-[180px] flex-1">
          <Input
            placeholder="Пошук за імʼям або email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Пошук користувачів"
          />
        </div>
        <span className="w-36" title={unassignedOnly ? LISTENERS_FILTER_HINT : undefined}>
          <Select
            value={streamFilter}
            disabled={unassignedOnly}
            onValueChange={(val) => {
              setStreamFilter(val);
              setGroupFilter('__all__');
            }}
            options={streamOptions}
            ariaLabel="Фільтр за потоком"
          />
        </span>
        <span className="w-36" title={unassignedOnly ? LISTENERS_FILTER_HINT : undefined}>
          <Select
            value={groupFilter}
            disabled={unassignedOnly}
            onValueChange={setGroupFilter}
            options={groupFilterOptions}
            ariaLabel="Фільтр за групою"
          />
        </span>
        {isSuperadmin && (
          <>
            <span className="w-36" title={unassignedOnly ? LISTENERS_FILTER_HINT : undefined}>
              <Select
                value={roleFilter}
                disabled={unassignedOnly}
                onValueChange={setRoleFilter}
                options={ROLE_FILTER_OPTIONS}
                ariaLabel="Фільтр за роллю"
              />
            </span>
            <label
              className="flex cursor-pointer items-center gap-1.5 px-1 font-sans text-xs text-text-muted"
              title="Показати лише зареєстрованих студентів без групи"
            >
              <input
                type="checkbox"
                checked={unassignedOnly}
                onChange={(e) => handleToggleUnassigned(e.target.checked)}
                className="accent-[var(--accent-color)]"
              />
              <span>Лише слухачі</span>
            </label>
          </>
        )}
      </div>

      {/* High-Density Users Table */}
      <div className="max-h-[calc(100vh-340px)] min-h-[220px] overflow-auto rounded-[10px] border border-border-glass bg-bg-surface">
        <table className="w-full min-w-[740px] border-collapse text-left">
          <thead className="sticky top-0 z-10 bg-bg-panel-solid">
            <tr className="h-8 border-b border-border-glass bg-bg-panel-solid font-sans text-[11px] font-medium tracking-[0.02em] text-text-dim uppercase">
              <th className="px-3">Користувач</th>
              <th className="px-3">Email</th>
              <th className="w-36 px-3">Роль</th>
              <th className="w-48 px-3">Група</th>
              <th className="px-3">Потік</th>
            </tr>
          </thead>
          <tbody>
            {usersQuery.isLoading ? (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center font-sans text-xs text-text-dim">
                  Завантаження користувачів...
                </td>
              </tr>
            ) : usersQuery.isError ? (
              <tr>
                <td
                  colSpan={5}
                  className="px-3 py-6 text-center font-sans text-xs text-[var(--status-danger-fg)]"
                >
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <span>Не вдалося завантажити користувачів.</span>
                    <Button variant="outline" size="sm" onClick={() => void usersQuery.refetch()}>
                      Спробувати ще раз
                    </Button>
                  </div>
                </td>
              </tr>
            ) : users.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center font-sans text-xs text-text-dim">
                  Нікого не знайдено за поточними фільтрами.
                </td>
              </tr>
            ) : (
              users.map((u) => {
                const isSelf = u.id === currentUser.id;
                const canEditGroup = u.role === 'student';
                return (
                  <tr
                    key={u.id}
                    className="h-10 border-b border-border-subtle text-xs transition-colors last:border-b-0 hover:bg-bg-surface-hover"
                  >
                    <td className="px-3 font-sans font-medium text-text-main">
                      <span>{u.full_name || '—'}</span>
                      {isSelf && (
                        <span className="ml-1.5 font-mono text-[10px] text-accent">(ви)</span>
                      )}
                    </td>
                    <td className="px-3 font-mono text-[11px] text-text-muted">{u.email}</td>
                    <td className="px-3">
                      {isSuperadmin ? (
                        <span
                          className="block"
                          title={
                            isSelf
                              ? 'Не можна змінити власну роль суперадміна'
                              : updateUserMut.isPending
                                ? 'Збереження попередньої зміни...'
                                : undefined
                          }
                        >
                          <Select
                            size="sm"
                            value={u.role}
                            onValueChange={(val) => handleRoleChange(u, val)}
                            options={ROLE_OPTIONS}
                            disabled={isSelf || updateUserMut.isPending}
                            ariaLabel={`Роль для ${u.email}`}
                          />
                        </span>
                      ) : (
                        <Badge variant="default">{ROLE_LABELS[u.role]}</Badge>
                      )}
                    </td>
                    <td className="px-3">
                      {canEditGroup ? (
                        <span
                          className="block"
                          title={
                            updateUserMut.isPending ? 'Збереження попередньої зміни...' : undefined
                          }
                        >
                          <Select
                            size="sm"
                            value={u.group_id ?? '__none__'}
                            onValueChange={(val) => void handleGroupChange(u, val)}
                            options={assignGroupOptions}
                            disabled={updateUserMut.isPending}
                            ariaLabel={`Група для ${u.email}`}
                          />
                        </span>
                      ) : (
                        <span className="font-mono text-[11px] text-text-dim tabular-nums">
                          {u.teacher_group_ids.length > 0
                            ? `${u.teacher_group_ids.length} груп(и)`
                            : '—'}
                        </span>
                      )}
                    </td>
                    <td className="px-3 font-sans text-text-muted">{u.stream_name ?? '—'}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <ConfirmModal
        open={pendingSuperadmin !== null}
        onOpenChange={(open) => {
          if (!open) setPendingSuperadmin(null);
        }}
        title="Призначити роль «Суперадмін»?"
        description={
          pendingSuperadmin
            ? `Користувач ${pendingSuperadmin.email} отримає повний доступ до потоків, груп, ролей і whitelist.`
            : ''
        }
        confirmLabel="Призначити суперадміном"
        variant="danger"
        pending={updateUserMut.isPending}
        onConfirm={handleConfirmSuperadmin}
      />
    </div>
  );
}
