import { AlertCircle, Download, ExternalLink, FileText, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, Modal } from '@/shared/ui';
import { downloadMoodleSubmissionFile, formatDefenseError } from '../api';
import type { TeacherTableRow } from '../types';
import { formatDateTime, formatGrade } from '../utils';

export interface SubmissionPreviewModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  row: TeacherTableRow | null;
  moodleToken?: string | null;
}

function isHttpUrl(raw: string | null | undefined): raw is string {
  return typeof raw === 'string' && /^https?:\/\//i.test(raw.trim());
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function SubmissionPreviewModal({
  open,
  onOpenChange,
  row,
  moodleToken,
}: SubmissionPreviewModalProps) {
  const [downloadingUrl, setDownloadingUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const moodle = row?.moodle ?? null;
  const links = (moodle?.links ?? []).filter((link) => isHttpUrl(link.url));
  const files = moodle?.files ?? [];
  const statusMeta =
    moodle?.submission_status === 'submitted'
      ? { label: 'Здано', variant: 'success' as const }
      : moodle?.submission_status === 'draft'
        ? { label: 'Чернетка', variant: 'warn' as const }
        : { label: 'Не здано', variant: 'default' as const };

  const handleDownload = async (fileUrl: string, filename: string) => {
    setDownloadingUrl(fileUrl);
    setErrorMsg(null);
    try {
      await downloadMoodleSubmissionFile(fileUrl, filename, moodleToken);
    } catch (err) {
      setErrorMsg(formatDefenseError(err));
    } finally {
      setDownloadingUrl(null);
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) setErrorMsg(null);
        onOpenChange(next);
      }}
      title={row ? `Сабміт: ${row.student_name}` : 'Сабміт у Moodle'}
      description={row ? row.assignment.title : undefined}
      className="max-w-[560px]"
    >
      {row && moodle ? (
        <div className="flex flex-col gap-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-border-glass bg-bg-surface px-3 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
              {moodle.submitted_at && (
                <span className="font-mono text-[11px] text-text-muted tabular-nums">
                  {formatDateTime(moodle.submitted_at)}
                </span>
              )}
            </div>
            {moodle.moodle_grade !== null && moodle.moodle_grade !== undefined && (
              <span className="font-mono text-[11px] font-semibold text-text-main tabular-nums">
                У Moodle: {formatGrade(moodle.moodle_grade)} / {formatGrade(row.assignment.max_grade)}
              </span>
            )}
          </div>

          {links.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="font-mono text-[10.5px] font-semibold tracking-wider text-text-dim uppercase">
                Посилання ({links.length})
              </span>
              <div className="flex flex-col gap-1.5">
                {links.map((link) => (
                  <a
                    key={link.url}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-w-0 items-center justify-between gap-2 rounded-[7px] border border-border-glass bg-bg-panel-solid px-3 py-2 text-xs text-text-main no-underline transition-colors hover:border-accent-border hover:text-accent"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <Badge variant="default" className="shrink-0 font-mono text-[10px]">
                        {link.label}
                      </Badge>
                      <span className="truncate font-mono text-[11px] text-text-muted">
                        {link.url}
                      </span>
                    </div>
                    <ExternalLink size={12} strokeWidth={1.75} className="shrink-0 text-text-dim" />
                  </a>
                ))}
              </div>
            </div>
          )}

          {files.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="font-mono text-[10.5px] font-semibold tracking-wider text-text-dim uppercase">
                Файли ({files.length})
              </span>
              <div className="flex flex-col gap-1.5">
                {files.map((file) => {
                  const busy = downloadingUrl === file.file_url;
                  return (
                    <div
                      key={file.file_url}
                      className="flex min-w-0 items-center justify-between gap-2 rounded-[7px] border border-border-glass bg-bg-panel-solid px-3 py-2 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <FileText size={13} strokeWidth={1.75} className="shrink-0 text-text-dim" />
                        <span className="truncate font-mono text-[11px] text-text-main">
                          {file.filename}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-text-dim tabular-nums">
                          {formatBytes(file.filesize)}
                        </span>
                      </div>
                      <Button
                        variant="secondary"
                        size="sm"
                        className="h-6 px-2 text-[11px]"
                        disabled={busy}
                        onClick={() => void handleDownload(file.file_url, file.filename)}
                      >
                        {busy ? (
                          <Loader2 size={11} strokeWidth={2} className="animate-spin" />
                        ) : (
                          <Download size={11} strokeWidth={1.75} />
                        )}
                        <span>Завантажити</span>
                      </Button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {moodle.text_preview && (
            <div className="flex flex-col gap-1.5">
              <span className="font-mono text-[10.5px] font-semibold tracking-wider text-text-dim uppercase">
                Текст відповіді
              </span>
              <div className="max-h-48 overflow-y-auto rounded-[8px] border border-border-glass bg-bg-panel-solid px-3 py-2.5 font-sans text-xs leading-relaxed whitespace-pre-wrap text-text-main">
                {moodle.text_preview}
              </div>
            </div>
          )}

          {links.length === 0 && files.length === 0 && !moodle.text_preview && (
            <div className="rounded-[8px] border border-border-glass bg-bg-surface px-3 py-5 text-center font-sans text-xs text-text-muted">
              Студент не додав тексту, посилань або файлів у цій здачі.
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[8px] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 font-sans text-xs text-[var(--status-danger-fg)]"
            >
              <AlertCircle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-3">
            {isHttpUrl(moodle.grader_url) ? (
              <a
                href={moodle.grader_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-mono text-[11px] text-accent no-underline hover:underline"
              >
                <span>Відкрити в Moodle Grader</span>
                <ExternalLink size={11} strokeWidth={1.75} />
              </a>
            ) : (
              <span />
            )}
            <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
              Закрити
            </Button>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
