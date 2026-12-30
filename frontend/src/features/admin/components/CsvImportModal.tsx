import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  FileSpreadsheet,
  Loader2,
  Plus,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { type ChangeEvent, type DragEvent, useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '@/shared/lib/api';
import { cn } from '@/shared/lib/cn';
import { formatMoodleError, MoodleConnectionControl, useMoodleToken } from '@/shared/moodle';
import { Badge, Button, Modal, Select } from '@/shared/ui';
import { formatAdminError } from '../api';
import {
  useCreateAllowedEmail,
  useGroups,
  useImportGroupCsv,
  useImportStreamCsv,
  useImportStreamMoodle,
} from '../hooks';
import type { CsvImportResponse, CsvIssueCode, CsvRowAction } from '../types';

const MAX_CSV_BYTES = 1_048_576;

export type CsvImportTarget =
  | { kind: 'stream'; id: string; label: string; moodleCourseId?: number | null }
  | { kind: 'group'; id: string; label: string };

export interface CsvImportModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: CsvImportTarget | null;
  isSuperadmin: boolean;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

const ROW_ACTION_META: Record<
  CsvRowAction,
  { label: string; variant: 'success' | 'info' | 'default' }
> = {
  create: { label: 'Новий', variant: 'success' },
  update: { label: 'Оновлення', variant: 'info' },
  unchanged: { label: 'Без змін', variant: 'default' },
};

const ISSUE_CODE_LABEL: Record<CsvIssueCode, string> = {
  INVALID_EMAIL: 'Email',
  DISALLOWED_DOMAIN: 'Домен',
  DUPLICATE_IN_CSV: 'Дубль',
  NON_STUDENT_ACCOUNT: 'Не студент',
  FOREIGN_STREAM: 'Інший потік',
  MULTIPLE_GROUPS: 'Кілька груп',
  MISSING_GROUP: 'Без групи',
  UNMAPPED_GROUP: 'Мапінг',
  GROUP_MISMATCH: 'Інша група',
};

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  return `${(bytes / 1024).toFixed(1)} КБ`;
}

function formatImportError(err: unknown): string {
  if (
    err instanceof ApiError &&
    (err.code === 'MOODLE_TOKEN_REQUIRED' || err.code === 'MOODLE_UPSTREAM_ERROR')
  ) {
    return formatMoodleError(err);
  }
  return formatAdminError(err);
}

export function CsvImportModal({
  open,
  onOpenChange,
  target,
  isSuperadmin,
  onNotify,
}: CsvImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const requestSeqRef = useRef(0);

  const [file, setFile] = useState<File | null>(null);
  const [groupMapping, setGroupMapping] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<CsvImportResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [isCommitting, setIsCommitting] = useState(false);
  const [whitelistingEmail, setWhitelistingEmail] = useState<string | null>(null);
  const [showValidPreview, setShowValidPreview] = useState(false);

  const targetKind = target?.kind ?? null;
  const targetId = target?.id ?? '';
  const isStreamMode = targetKind === 'stream';
  const moodleCourseId = target?.kind === 'stream' ? (target.moodleCourseId ?? null) : null;
  const [source, setSource] = useState<'moodle' | 'csv'>('csv');
  const isMoodleMode = isStreamMode && source === 'moodle';

  const { sessionToken, isConnected: moodleConnected, tokenVersion } = useMoodleToken();

  const streamGroupsQuery = useGroups(
    { streamId: isStreamMode ? targetId : undefined, includeInactive: true },
    open && isStreamMode && Boolean(targetId),
  );
  const streamGroups = streamGroupsQuery.data ?? [];

  const importGroupMut = useImportGroupCsv(targetKind === 'group' ? targetId : '');
  const importStreamMut = useImportStreamCsv(isStreamMode ? targetId : '');
  const importStreamMoodleMut = useImportStreamMoodle(isStreamMode ? targetId : '');
  const moodleMutateAsyncRef = useRef(importStreamMoodleMut.mutateAsync);
  moodleMutateAsyncRef.current = importStreamMoodleMut.mutateAsync;
  const createAllowedEmailMut = useCreateAllowedEmail();

  const runMoodlePreview = useCallback(
    async (nextMapping: Record<string, string>) => {
      if (!isMoodleMode || !targetId || !moodleCourseId) return;
      const seq = requestSeqRef.current + 1;
      requestSeqRef.current = seq;
      setIsPreviewLoading(true);
      setError(null);
      try {
        const result = await moodleMutateAsyncRef.current({
          body: { dry_run: true, group_mapping: nextMapping },
          moodleToken: sessionToken,
        });
        if (requestSeqRef.current !== seq) return;
        setPreview(result);
      } catch (err) {
        if (requestSeqRef.current !== seq) return;
        setPreview(null);
        setError(formatImportError(err));
      } finally {
        if (requestSeqRef.current === seq) {
          setIsPreviewLoading(false);
        }
      }
    },
    [isMoodleMode, targetId, moodleCourseId, sessionToken],
  );

  // Reset modal state on close or target switch
  useEffect(() => {
    void open;
    void targetKind;
    void targetId;
    requestSeqRef.current += 1;
    setSource(targetKind === 'stream' && moodleCourseId ? 'moodle' : 'csv');
    setFile(null);
    setGroupMapping({});
    setPreview(null);
    setError(null);
    setIsDragging(false);
    setIsPreviewLoading(false);
    setIsCommitting(false);
    setWhitelistingEmail(null);
    setShowValidPreview(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, [open, targetKind, targetId, moodleCourseId]);

  // Auto-load Moodle roster preview when on Moodle tab or token changes
  useEffect(() => {
    void tokenVersion;
    if (!open || !isMoodleMode) return;
    if (!moodleCourseId || !moodleConnected) {
      requestSeqRef.current += 1;
      setGroupMapping({});
      setPreview(null);
      setError(null);
      setIsPreviewLoading(false);
      return;
    }
    setGroupMapping({});
    void runMoodlePreview({});
  }, [open, isMoodleMode, moodleCourseId, moodleConnected, tokenVersion, runMoodlePreview]);

  const handleSourceChange = (nextSource: 'moodle' | 'csv') => {
    if (nextSource === source) return;
    requestSeqRef.current += 1;
    setSource(nextSource);
    setFile(null);
    setGroupMapping({});
    setPreview(null);
    setError(null);
    setIsDragging(false);
    setIsPreviewLoading(false);
    setShowValidPreview(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const runPreview = async (nextFile: File, nextMapping: Record<string, string>) => {
    if (!target) return;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    setIsPreviewLoading(true);
    setError(null);
    try {
      const result =
        target.kind === 'stream'
          ? await importStreamMut.mutateAsync({
              file: nextFile,
              dryRun: true,
              groupMapping: nextMapping,
            })
          : await importGroupMut.mutateAsync({
              file: nextFile,
              dryRun: true,
            });
      if (requestSeqRef.current !== seq) return;
      setPreview(result);
    } catch (err) {
      if (requestSeqRef.current !== seq) return;
      setPreview(null);
      setError(formatAdminError(err));
    } finally {
      if (requestSeqRef.current === seq) {
        setIsPreviewLoading(false);
      }
    }
  };

  const acceptFile = (selected: File | null | undefined) => {
    if (!selected) return;
    if (selected.size === 0) {
      requestSeqRef.current += 1;
      setIsPreviewLoading(false);
      setError('Обраний CSV-файл порожній.');
      setFile(null);
      setPreview(null);
      return;
    }
    if (selected.size > MAX_CSV_BYTES) {
      requestSeqRef.current += 1;
      setIsPreviewLoading(false);
      setError('Файл завеликий (максимум 1 МБ).');
      setFile(null);
      setPreview(null);
      return;
    }
    const nextMapping: Record<string, string> = {};
    setFile(selected);
    setGroupMapping(nextMapping);
    setPreview(null);
    setShowValidPreview(false);
    void runPreview(selected, nextMapping);
  };

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0] ?? null;
    e.target.value = '';
    acceptFile(selected);
  };

  const handleDrop = (e: DragEvent<HTMLButtonElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const dropped = e.dataTransfer.files?.[0] ?? null;
    acceptFile(dropped);
  };

  const handleMappingChange = (csvName: string, value: string) => {
    const nextMapping = { ...groupMapping, [csvName]: value };
    setGroupMapping(nextMapping);
    if (isMoodleMode) {
      void runMoodlePreview(nextMapping);
      return;
    }
    if (!file) return;
    void runPreview(file, nextMapping);
  };

  const handleWhitelistEmail = async (email: string) => {
    if (!isMoodleMode && !file) return;
    const seq = requestSeqRef.current;
    setWhitelistingEmail(email);
    try {
      await createAllowedEmailMut.mutateAsync({
        email,
        note: target
          ? `${isMoodleMode ? 'Moodle' : 'CSV'} імпорт (${target.label})`
          : 'Імпорт ростера',
      });
    } catch (err) {
      if (requestSeqRef.current === seq) {
        setWhitelistingEmail(null);
        onNotify('error', formatAdminError(err));
      }
      return;
    }
    if (requestSeqRef.current !== seq) return;
    setWhitelistingEmail(null);
    onNotify('success', `${email} додано до whitelist. Оновлюємо превʼю...`);
    if (isMoodleMode) {
      await runMoodlePreview(groupMapping);
    } else if (file) {
      await runPreview(file, groupMapping);
    }
  };

  const handleCommit = async () => {
    if (!target || !preview) return;
    if (!isMoodleMode && !file) return;
    setIsCommitting(true);
    setError(null);
    try {
      const result = isMoodleMode
        ? await importStreamMoodleMut.mutateAsync({
            body: { dry_run: false, group_mapping: groupMapping },
            moodleToken: sessionToken,
          })
        : target.kind === 'stream'
          ? await importStreamMut.mutateAsync({
              file: file as File,
              dryRun: false,
              groupMapping,
            })
          : await importGroupMut.mutateAsync({
              file: file as File,
              dryRun: false,
            });
      const createdGroupsPart =
        result.created_groups.length > 0 ? `, створено груп: ${result.created_groups.length}` : '';
      onNotify(
        'success',
        `Імпорт завершено: нових ${result.created_count}, оновлено ${result.updated_count}, пропущено ${result.skipped_count}${createdGroupsPart}.`,
      );
      onOpenChange(false);
    } catch (err) {
      setError(formatImportError(err));
    } finally {
      setIsCommitting(false);
    }
  };

  const isBusy = isPreviewLoading || isCommitting || Boolean(whitelistingEmail);
  const pendingChangesCount = preview ? preview.created_count + preview.updated_count : 0;
  const commitDisabled =
    !preview ||
    pendingChangesCount === 0 ||
    isBusy ||
    (isMoodleMode && (!moodleCourseId || !moodleConnected));
  const commitTooltip =
    isMoodleMode && !moodleCourseId
      ? 'Спочатку привʼяжіть потік до курсу Moodle'
      : isMoodleMode && !moodleConnected
        ? 'Спочатку підключи токен Moodle'
      : !isMoodleMode && !file
        ? 'Спочатку оберіть CSV-файл'
        : whitelistingEmail
          ? 'Додаємо email до whitelist...'
          : isPreviewLoading
            ? 'Оновлюється превʼю...'
            : !preview && error
              ? 'Не вдалося побудувати превʼю'
              : preview && pendingChangesCount === 0
                ? 'Немає нових або змінених записів для імпорту'
                : undefined;

  const mismatchCount = preview
    ? preview.issues.filter((item) => item.code === 'GROUP_MISMATCH').length
    : 0;
  const sortedIssues = preview
    ? [...preview.issues].sort((a, b) => {
        const aMismatch = a.code === 'GROUP_MISMATCH' ? 1 : 0;
        const bMismatch = b.code === 'GROUP_MISMATCH' ? 1 : 0;
        return aMismatch - bMismatch || a.row_number - b.row_number;
      })
    : [];

  return (
    <Modal
      open={open}
      onOpenChange={(nextOpen) => {
        if (!isCommitting) onOpenChange(nextOpen);
      }}
      title={
        target?.kind === 'stream'
          ? `Імпорт студентів у потік ${target.label}`
          : target?.kind === 'group'
            ? `Імпорт студентів у групу ${target.label}`
            : 'Імпорт студентів'
      }
      description={
        isMoodleMode && moodleCourseId
          ? `Курс Moodle #${moodleCourseId} · активні студенти (викладачі відфільтровуються автоматично)`
          : target?.kind === 'stream'
            ? 'Обери джерело: Moodle API або експорт Participants (.csv, до 500 рядків)'
            : 'Moodle Participants (.csv, до 500 рядків)'
      }
      className="max-w-[780px]"
      footer={
        <>
          <Button variant="secondary" disabled={isCommitting} onClick={() => onOpenChange(false)}>
            Скасувати
          </Button>
          <span className="inline-flex" title={commitTooltip}>
            <Button variant="primary" disabled={commitDisabled} onClick={() => void handleCommit()}>
              {isCommitting && <Loader2 size={13} className="animate-spin" />}
              <span>{isCommitting ? 'Імпорт...' : `Імпортувати (${pendingChangesCount})`}</span>
            </Button>
          </span>
        </>
      }
    >
      <div className="flex min-w-0 flex-col gap-3">
        {/* Source Switcher for Stream Imports */}
        {isStreamMode && (
          <div
            role="tablist"
            aria-label="Джерело імпорту студентів"
            className="grid grid-cols-2 gap-1 rounded-[8px] border border-border-glass bg-bg-surface p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={source === 'moodle'}
              onClick={() => handleSourceChange('moodle')}
              className={cn(
                'inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-[6px] border px-3 font-sans text-xs font-medium transition-colors',
                source === 'moodle'
                  ? 'border-accent-border bg-accent-soft text-accent'
                  : 'border-transparent bg-transparent text-text-muted hover:text-text-main',
              )}
            >
              <span>Moodle API</span>
              {moodleCourseId && (
                <span className="font-mono text-[10px] opacity-80 tabular-nums">
                  #{moodleCourseId}
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={source === 'csv'}
              onClick={() => handleSourceChange('csv')}
              className={cn(
                'inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-[6px] border px-3 font-sans text-xs font-medium transition-colors',
                source === 'csv'
                  ? 'border-accent-border bg-accent-soft text-accent'
                  : 'border-transparent bg-transparent text-text-muted hover:text-text-main',
              )}
            >
              <span>CSV-файл</span>
            </button>
          </div>
        )}

        {/* Source Section: Moodle API or CSV Dropzone */}
        {isMoodleMode ? (
          !moodleCourseId ? (
            <div className="flex flex-col items-start gap-2 rounded-[10px] border border-border-glass bg-bg-surface p-4">
              <p className="m-0 font-sans text-xs leading-relaxed text-text-muted">
                Цей потік ще не привʼязано до курсу Moodle. Привʼяжи курс у налаштуваннях потоку або
                перемкнися на вкладку <span className="font-medium text-text-main">CSV-файл</span>.
              </p>
            </div>
          ) : !moodleConnected ? (
            <div className="flex flex-col items-start gap-3 rounded-[10px] border border-border-glass bg-bg-surface p-4">
              <p className="m-0 font-sans text-xs leading-relaxed text-text-muted">
                Щоб завантажити список студентів і груп із Moodle курсу #{moodleCourseId}, підключи
                токен на поточну сесію або збережи його у профілі.
              </p>
              <MoodleConnectionControl />
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <FileSpreadsheet size={16} strokeWidth={1.75} className="shrink-0 text-accent" />
                <div className="flex min-w-0 flex-col">
                  <span className="truncate font-mono text-xs font-medium text-text-main">
                    Курс Moodle #{moodleCourseId}
                  </span>
                  <span className="font-mono text-[11px] text-text-dim tabular-nums">
                    {isPreviewLoading
                      ? 'Завантаження списку студентів...'
                      : preview
                        ? `${preview.total_rows} активних студентів`
                        : 'Готово до аналізу'}
                  </span>
                </div>
              </div>
              <Button
                variant="secondary"
                size="sm"
                disabled={isBusy}
                onClick={() => void runMoodlePreview(groupMapping)}
              >
                <RefreshCw
                  size={12}
                  strokeWidth={1.75}
                  className={cn(isPreviewLoading && 'animate-spin')}
                />
                <span>Оновити</span>
              </Button>
            </div>
          )
        ) : (
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={handleFileInputChange}
              className="hidden"
              tabIndex={-1}
            />

            {!file ? (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                className={cn(
                  'flex w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-[10px] border border-dashed px-4 py-8 text-center transition-colors',
                  isDragging
                    ? 'border-accent-border bg-accent-soft text-accent'
                    : 'border-border-glass bg-bg-surface text-text-muted hover:border-border-glass-hover hover:bg-bg-surface-hover',
                )}
              >
                <Upload size={20} strokeWidth={1.75} className="text-text-dim" />
                <div className="flex flex-col gap-0.5">
                  <span className="font-sans text-xs font-medium text-text-main">
                    Перетягніть CSV-файл сюди або натисніть для вибору
                  </span>
                  <span className="font-sans text-[11px] text-text-dim">
                    UTF-8, до 1 МБ, до 500 рядків
                  </span>
                </div>
              </button>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <FileSpreadsheet size={16} strokeWidth={1.75} className="shrink-0 text-accent" />
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate font-mono text-xs font-medium text-text-main">
                      {file.name}
                    </span>
                    <span className="font-mono text-[11px] text-text-dim tabular-nums">
                      {formatFileSize(file.size)}
                      {preview ? ` · ${preview.total_rows} рядків` : ''}
                    </span>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {isPreviewLoading && (
                    <span className="inline-flex items-center gap-1.5 font-sans text-xs text-text-muted">
                      <Loader2 size={12} className="animate-spin" />
                      <span>Аналіз...</span>
                    </span>
                  )}
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={isBusy}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    Змінити файл
                  </Button>
                </div>
              </div>
            )}
          </>
        )}

        {/* Inline Error */}
        {error && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 font-sans text-xs text-[var(--status-danger-fg)]"
          >
            <div className="flex min-w-0 items-start gap-2">
              <AlertTriangle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0" />
              <span className="min-w-0">{error}</span>
            </div>
            {isMoodleMode && <MoodleConnectionControl size="sm" />}
          </div>
        )}

        {/* Compact Inline Summary Strip */}
        {preview && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-border-subtle pt-3 font-sans text-xs text-text-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--status-success-fg)]" />
              <strong className="font-mono font-semibold text-text-main tabular-nums">
                {preview.created_count}
              </strong>{' '}
              нових
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--status-info-fg)]" />
              <strong className="font-mono font-semibold text-text-main tabular-nums">
                {preview.updated_count}
              </strong>{' '}
              оновлених
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-text-dim" />
              <strong className="font-mono font-semibold text-text-main tabular-nums">
                {preview.unchanged_count}
              </strong>{' '}
              без змін
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  preview.skipped_count > 0 ? 'bg-[var(--status-warn-fg)]' : 'bg-text-dim',
                )}
              />
              <strong className="font-mono font-semibold text-text-main tabular-nums">
                {preview.skipped_count}
              </strong>{' '}
              пропущено
            </span>
          </div>
        )}

        {/* Stream Group Mapping (Flat, No Outer Card, No Redundant Badges) */}
        {isStreamMode && preview && preview.detected_groups.length > 0 && (
          <section className="flex min-w-0 flex-col gap-2 border-t border-border-subtle pt-3">
            <h3 className="m-0 font-sans text-[13px] font-semibold tracking-[-0.01em] text-text-main">
              {isMoodleMode ? 'Групи з Moodle' : 'Групи з файлу'}{' '}
              <span className="font-mono text-xs font-normal text-text-dim tabular-nums">
                ({preview.detected_groups.length})
              </span>
            </h3>
            <div
              className={cn(
                preview.detected_groups.length >= 3
                  ? 'grid grid-cols-1 gap-x-5 gap-y-1.5 sm:grid-cols-2'
                  : 'flex flex-col divide-y divide-border-subtle',
              )}
            >
              {preview.detected_groups.map((dg) => {
                const selectOptions = [
                  ...streamGroups.map((g) => ({
                    value: g.id,
                    label: g.name,
                    hint: g.is_active ? undefined : 'вимкнена',
                  })),
                  { value: '__create__', label: 'Створити нову групу', hint: dg.csv_name },
                  { value: '__skip__', label: 'Пропустити групу' },
                ];
                const currentValue =
                  groupMapping[dg.csv_name] ??
                  dg.matched_group_id ??
                  (dg.action === 'create' ? '__create__' : dg.action === 'skip' ? '__skip__' : '');
                return (
                  <div
                    key={dg.csv_name}
                    className={cn(
                      'flex flex-col gap-1.5 py-1 sm:flex-row sm:items-center sm:justify-between',
                      preview.detected_groups.length >= 3 &&
                        'border-b border-border-subtle/70 pb-1.5',
                    )}
                  >
                    <div className="flex min-w-0 items-baseline gap-2">
                      <span className="truncate font-sans text-xs font-medium text-text-main">
                        {dg.csv_name}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-text-dim tabular-nums">
                        {dg.students_count}
                      </span>
                    </div>
                    <div className="w-full shrink-0 sm:w-44">
                      <Select
                        size="sm"
                        value={currentValue}
                        onValueChange={(val) => handleMappingChange(dg.csv_name, val)}
                        options={selectOptions}
                        placeholder="Дія для групи"
                        disabled={isBusy || streamGroupsQuery.isLoading}
                        ariaLabel={`Дія для групи ${dg.csv_name}`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Issues Section (Flat Table, Crisp 1-Line Rows) */}
        {preview && preview.issues.length > 0 && (
          <section className="flex min-w-0 flex-col gap-2 border-t border-border-subtle pt-3">
            <h3 className="m-0 font-sans text-[13px] font-semibold tracking-[-0.01em] text-text-main">
              Попередження{' '}
              <span className="font-mono text-xs font-normal text-text-dim tabular-nums">
                ({preview.issues.length})
              </span>
            </h3>
            {target?.kind === 'group' && mismatchCount > 0 && (
              <p className="m-0 font-sans text-xs text-text-muted">
                Пропущено{' '}
                <span className="font-mono font-medium text-text-main tabular-nums">
                  {mismatchCount}
                </span>{' '}
                рядків з інших груп файлу. Для всього потоку використайте імпорт у вкладці «Потоки й
                роботи».
              </p>
            )}
            <div className="max-h-[210px] overflow-auto">
              <table className="w-full min-w-[540px] border-collapse text-left">
                <thead className="sticky top-0 z-10 bg-bg-panel-solid">
                  <tr className="h-7 border-b border-border-glass font-sans text-[11px] font-medium tracking-[0.02em] text-text-dim uppercase">
                    <th className="w-11 pr-2">№</th>
                    <th className="px-2">Email</th>
                    <th className="w-26 px-2">Тип</th>
                    <th className="px-2">Причина</th>
                    {isSuperadmin && <th className="w-28 pl-2 text-right">Дія</th>}
                  </tr>
                </thead>
                <tbody>
                  {sortedIssues.map((issue) => {
                    const canWhitelist =
                      isSuperadmin && issue.code === 'DISALLOWED_DOMAIN' && Boolean(issue.email);
                    const isAdding = whitelistingEmail === issue.email;
                    return (
                      <tr
                        key={`${issue.row_number}-${issue.code}-${issue.email}`}
                        className="border-b border-border-subtle text-xs last:border-b-0"
                      >
                        <td className="py-1.5 pr-2 font-mono text-[11px] text-text-dim tabular-nums">
                          {issue.row_number}
                        </td>
                        <td className="max-w-[180px] truncate px-2 py-1.5 font-mono text-[11px] text-text-main">
                          {issue.email || '—'}
                        </td>
                        <td className="px-2 py-1.5">
                          <Badge
                            variant={issue.code === 'DISALLOWED_DOMAIN' ? 'warn' : 'default'}
                            className="text-[10px]"
                          >
                            {ISSUE_CODE_LABEL[issue.code]}
                          </Badge>
                        </td>
                        <td
                          className="max-w-[260px] truncate px-2 py-1.5 font-sans text-xs text-text-muted"
                          title={issue.message}
                        >
                          {issue.message}
                        </td>
                        {isSuperadmin && (
                          <td className="py-1 pl-2 text-right">
                            {canWhitelist && (
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-6.5 px-2 text-[10.5px]"
                                disabled={isBusy || Boolean(whitelistingEmail)}
                                onClick={() => void handleWhitelistEmail(issue.email)}
                              >
                                {isAdding ? (
                                  <Loader2 size={11} className="animate-spin" />
                                ) : (
                                  <Plus size={11} strokeWidth={2} />
                                )}
                                <span>В Whitelist</span>
                              </Button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Collapsible Valid Preview Rows */}
        {preview && preview.preview_rows.length > 0 && (
          <section className="flex min-w-0 flex-col gap-2 border-t border-border-subtle pt-3">
            <button
              type="button"
              onClick={() => setShowValidPreview((prev) => !prev)}
              className="flex w-fit cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 font-sans text-xs font-medium text-text-muted transition-colors hover:text-text-main"
            >
              {showValidPreview ? (
                <ChevronDown size={13} strokeWidth={1.75} />
              ) : (
                <ChevronRight size={13} strokeWidth={1.75} />
              )}
              <span>
                {showValidPreview ? 'Сховати' : 'Показати'} валідні рядки{' '}
                <span className="font-mono text-[11px] font-normal text-text-dim tabular-nums">
                  ({preview.preview_rows.length}
                  {preview.valid_rows > preview.preview_rows.length
                    ? ` з ${preview.valid_rows}`
                    : ''}
                  )
                </span>
              </span>
            </button>
            {showValidPreview && (
              <div className="max-h-[200px] overflow-auto">
                <table className="w-full min-w-[540px] border-collapse text-left">
                  <thead className="sticky top-0 z-10 bg-bg-panel-solid">
                    <tr className="h-8 border-b border-border-glass font-sans text-[11px] font-medium tracking-[0.02em] text-text-dim uppercase">
                      <th className="w-12 pr-2.5">№</th>
                      <th className="px-2.5">Email</th>
                      <th className="px-2.5">ПІБ</th>
                      <th className="px-2.5">Група</th>
                      <th className="pl-2.5">Дія</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.preview_rows.map((row) => {
                      const meta = ROW_ACTION_META[row.action];
                      return (
                        <tr
                          key={`${row.row_number}-${row.email}`}
                          className="h-8 border-b border-border-subtle text-xs last:border-b-0"
                        >
                          <td className="pr-2.5 font-mono text-[11px] text-text-dim tabular-nums">
                            {row.row_number}
                          </td>
                          <td className="max-w-[180px] truncate px-2.5 font-mono text-[11px] text-text-main">
                            {row.email}
                          </td>
                          <td className="max-w-[160px] truncate px-2.5 font-sans text-xs text-text-muted">
                            {row.full_name || '—'}
                          </td>
                          <td className="px-2.5 font-mono text-[11px] text-text-main">
                            {row.target_group_name}
                          </td>
                          <td className="pl-2.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge variant={meta.variant} className="text-[10px]">
                                {meta.label}
                              </Badge>
                              {row.note && (
                                <span className="font-sans text-[11px] text-[var(--status-warn-fg)]">
                                  {row.note}
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </div>
    </Modal>
  );
}
