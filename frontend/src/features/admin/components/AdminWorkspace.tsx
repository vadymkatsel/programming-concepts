import * as Tabs from '@radix-ui/react-tabs';
import { BookOpen, Compass, Layers, MailCheck, Shield, UserCog, Users, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { AuthMe } from '@/features/auth';
import { cn } from '@/shared/lib/cn';
import { MoodleConnectionControl } from '@/shared/moodle';
import { useAutoTour, useTour } from '@/shared/tour';
import { Badge, Button, GlassPanel } from '@/shared/ui';
import { AllowedEmailsTab } from './AllowedEmailsTab';
import { CourseModulesTab } from './CourseModulesTab';
import { GroupsTab } from './GroupsTab';
import { StreamsTab } from './StreamsTab';
import { UsersTab } from './UsersTab';

export interface AdminWorkspaceProps {
  user: AuthMe;
}

type AdminTab = 'streams' | 'groups' | 'users' | 'modules' | 'whitelist';

interface Notice {
  type: 'success' | 'error';
  message: string;
}

function parseAdminTab(raw: string | null, isSuperadmin: boolean): AdminTab {
  if (raw === 'groups' || raw === 'users' || raw === 'streams' || raw === 'modules') return raw;
  if (raw === 'whitelist' && isSuperadmin) return 'whitelist';
  return 'streams';
}

export function AdminWorkspace({ user }: AdminWorkspaceProps) {
  const { startTour } = useTour();
  const isSuperadmin = user.role === 'superadmin';
  const [searchParams, setSearchParams] = useSearchParams();
  const [notice, setNotice] = useState<Notice | null>(null);

  const activeTab = parseAdminTab(searchParams.get('tab'), isSuperadmin);
  const groupParam = searchParams.get('group');

  useAutoTour('teacher_admin', activeTab === 'streams');

  useEffect(() => {
    if (notice?.type !== 'success') return;
    const timer = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const handleTabChange = (nextTab: string) => {
    const resolved = parseAdminTab(nextTab, isSuperadmin);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('tab', resolved);
    if (resolved !== 'groups') {
      nextParams.delete('group');
    }
    setSearchParams(nextParams, { replace: true });
  };

  const handleNotify = (type: 'success' | 'error', message: string) => {
    setNotice({ type, message });
  };

  const tabTriggerClass =
    'inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-[7px] border border-transparent px-3 py-2 font-sans text-[13px] font-medium whitespace-nowrap text-text-muted transition-colors hover:text-text-main data-[state=active]:border-accent-border data-[state=active]:bg-accent-soft data-[state=active]:text-accent';

  return (
    <GlassPanel
      padding="none"
      radius="lg"
      className="flex min-h-[calc(100vh-116px)] w-full min-w-0 flex-col rounded-[12px]"
    >
      {/* Spacious Workspace Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-glass px-4 py-3.5 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <Shield size={17} strokeWidth={1.75} className="shrink-0 text-accent" />
          <h1 className="m-0 truncate font-sans text-[16px] font-semibold tracking-[-0.01em] text-text-main">
            Панель керування
          </h1>
          <Badge variant={isSuperadmin ? 'accent' : 'default'}>
            {isSuperadmin ? 'Суперадмін' : 'Викладач'}
          </Badge>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => startTour('teacher_admin', { force: true })}
          >
            <Compass size={14} strokeWidth={1.75} />
            <span>Гайд</span>
          </Button>
          <span data-tour="admin.moodle" className="inline-flex">
            <MoodleConnectionControl size="sm" />
          </span>
          <span className="hidden truncate font-mono text-[11px] text-text-dim sm:inline">
            {user.email}
          </span>
        </div>
      </div>

      {/* Tabs Root */}
      <Tabs.Root
        value={activeTab}
        onValueChange={handleTabChange}
        className="flex min-h-0 min-w-0 flex-1 flex-col"
      >
        <div className="flex items-center justify-between gap-2 overflow-x-auto border-b border-border-subtle px-4 py-2.5 sm:px-6">
          <Tabs.List
            data-tour="admin.tabs"
            className="flex items-center gap-1.5"
            aria-label="Розділи адмінки"
          >
            <Tabs.Trigger value="streams" className={tabTriggerClass}>
              <Layers size={13} strokeWidth={1.75} />
              <span>Потоки й роботи</span>
            </Tabs.Trigger>
            <Tabs.Trigger value="groups" className={tabTriggerClass}>
              <Users size={13} strokeWidth={1.75} />
              <span>Групи та склад</span>
            </Tabs.Trigger>
            <span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-border-glass" />
            <Tabs.Trigger value="users" className={tabTriggerClass}>
              <UserCog size={13} strokeWidth={1.75} />
              <span>{isSuperadmin ? 'Користувачі' : 'Студенти'}</span>
            </Tabs.Trigger>
            {isSuperadmin && (
              <Tabs.Trigger value="whitelist" className={tabTriggerClass}>
                <MailCheck size={13} strokeWidth={1.75} />
                <span>Whitelist</span>
              </Tabs.Trigger>
            )}
            <span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-border-glass" />
            <Tabs.Trigger value="modules" className={tabTriggerClass}>
              <BookOpen size={13} strokeWidth={1.75} />
              <span>Модулі</span>
              <span className="font-mono text-[9.5px] font-semibold uppercase tracking-wide text-accent/85">
                Beta
              </span>
            </Tabs.Trigger>
          </Tabs.List>
        </div>

        {/* Inline Status Notice */}
        {notice && (
          <div className="px-4 pt-4 sm:px-6">
            <div
              role={notice.type === 'error' ? 'alert' : 'status'}
              className={cn(
                'flex items-center justify-between gap-2 rounded-[8px] border px-3 py-2 font-sans text-xs',
                notice.type === 'success'
                  ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-fg)]'
                  : 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]',
              )}
            >
              <span className="min-w-0">{notice.message}</span>
              <button
                type="button"
                aria-label="Сховати повідомлення"
                onClick={() => setNotice(null)}
                className="shrink-0 cursor-pointer border-0 bg-transparent p-0.5 text-current opacity-75 hover:opacity-100"
              >
                <X size={13} strokeWidth={1.75} />
              </button>
            </div>
          </div>
        )}

        <div className="min-w-0 flex-1 p-4 sm:p-6">
          <Tabs.Content value="streams" className="pc-page-enter outline-none">
            <StreamsTab isSuperadmin={isSuperadmin} onNotify={handleNotify} />
          </Tabs.Content>

          <Tabs.Content value="groups" className="pc-page-enter outline-none">
            <GroupsTab
              isSuperadmin={isSuperadmin}
              initialGroupId={groupParam}
              onNotify={handleNotify}
            />
          </Tabs.Content>

          <Tabs.Content value="users" className="pc-page-enter outline-none">
            <UsersTab currentUser={user} isSuperadmin={isSuperadmin} onNotify={handleNotify} />
          </Tabs.Content>

          <Tabs.Content value="modules" className="pc-page-enter outline-none">
            <CourseModulesTab user={user} isSuperadmin={isSuperadmin} onNotify={handleNotify} />
          </Tabs.Content>

          {isSuperadmin && (
            <Tabs.Content value="whitelist" className="pc-page-enter outline-none">
              <AllowedEmailsTab onNotify={handleNotify} />
            </Tabs.Content>
          )}
        </div>
      </Tabs.Root>
    </GlassPanel>
  );
}
