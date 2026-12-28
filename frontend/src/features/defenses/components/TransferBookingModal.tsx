import { AlertCircle, Check } from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/shared/lib/cn';
import { Badge, Button, Input, Modal } from '@/shared/ui';
import { formatDefenseError } from '../api';
import { useTransferDefenseBooking } from '../hooks';
import type { DefenseSession, TeacherTableRow } from '../types';
import { formatDateShort, formatTimeRange, SESSION_STATUS_META } from '../utils';

export interface TransferBookingModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  session: DefenseSession;
  booking: TeacherTableRow | null;
  allSessions: DefenseSession[];
  onSuccess: (message: string) => void;
}

export function TransferBookingModal({
  open,
  onOpenChange,
  session,
  booking,
  allSessions,
  onSuccess,
}: TransferBookingModalProps) {
  const [targetSessionId, setTargetSessionId] = useState('');
  const [queuePosition, setQueuePosition] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const initKeyRef = useRef<string | null>(null);

  const eligibleSessions = useMemo(
    () =>
      allSessions.filter(
        (s) =>
          s.id !== session.id &&
          s.stream_id === session.stream_id &&
          (s.status === 'draft' || s.status === 'open'),
      ),
    [allSessions, session.id, session.stream_id],
  );

  const selectedTarget = useMemo(
    () => eligibleSessions.find((s) => s.id === targetSessionId) ?? null,
    [eligibleSessions, targetSessionId],
  );

  useEffect(() => {
    if (!open) {
      initKeyRef.current = null;
      return;
    }
    const openKey = `${booking?.id ?? 'none'}`;
    if (initKeyRef.current === openKey) return;
    initKeyRef.current = openKey;
    setErrorMsg(null);
    setQueuePosition('');
    const firstWithSpace = eligibleSessions.find((s) => s.available_tickets_count > 0);
    setTargetSessionId(firstWithSpace?.id ?? '');
  }, [open, booking?.id, eligibleSessions]);

  useEffect(() => {
    if (!open || !targetSessionId) return;
    const current = eligibleSessions.find((s) => s.id === targetSessionId);
    if (!current || current.available_tickets_count <= 0) {
      const fallback = eligibleSessions.find((s) => s.available_tickets_count > 0);
      setTargetSessionId(fallback?.id ?? '');
    }
  }, [open, targetSessionId, eligibleSessions]);

  const transferMut = useTransferDefenseBooking();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!booking) return;
    setErrorMsg(null);

    if (!selectedTarget) {
      setErrorMsg('Оберіть цільову сесію для перенесення.');
      return;
    }

    let parsedPos: number | null = null;
    if (queuePosition.trim()) {
      parsedPos = Number.parseInt(queuePosition.trim(), 10);
      if (!Number.isFinite(parsedPos) || parsedPos < 1 || parsedPos > selectedTarget.max_tickets) {
        setErrorMsg(
          `Позиція має бути в межах від 1 до ${selectedTarget.max_tickets} для обраної сесії.`,
        );
        return;
      }
    }

    try {
      const moved = await transferMut.mutateAsync({
        bookingId: booking.id,
        sourceSessionId: session.id,
        body: {
          target_session_id: selectedTarget.id,
          queue_position: parsedPos,
        },
      });
      onSuccess(
        `Перенесено ${moved.student_name} до «${selectedTarget.title}» (#${String(moved.queue_position).padStart(2, '0')}).`,
      );
      onOpenChange(false);
    } catch (err) {
      setErrorMsg(formatDefenseError(err));
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!transferMut.isPending) onOpenChange(next);
      }}
      title="Перенести запис в іншу сесію"
      description={
        booking
          ? `#${String(booking.queue_position).padStart(2, '0')} · ${booking.student_name} — ${booking.assignment.title}`
          : undefined
      }
      className="max-w-[500px]"
    >
      <form className="flex flex-col gap-3.5" onSubmit={handleSubmit}>
        {errorMsg && (
          <div className="flex items-start gap-2 rounded-[8px] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 font-sans text-xs text-[var(--status-danger-fg)]">
            <AlertCircle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {eligibleSessions.length === 0 ? (
          <div className="rounded-[8px] border border-border-subtle bg-bg-surface px-4 py-6 text-center font-sans text-xs leading-relaxed text-text-muted">
            Немає інших доступних сесій у потоці{' '}
            <span className="font-mono font-semibold text-text-main">{session.stream_code}</span>{' '}
            для перенесення. Потрібна сесія зі статусом «Відкрита» або «Чернетка».
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-1.5">
              <span className="font-sans text-xs font-medium text-text-muted">Цільова сесія *</span>
              <div className="flex max-h-60 flex-col gap-1.5 overflow-y-auto pr-0.5">
                {eligibleSessions.map((target) => {
                  const full = target.available_tickets_count <= 0;
                  const selected = target.id === targetSessionId;
                  const meta = SESSION_STATUS_META[target.status];
                  return (
                    <button
                      key={target.id}
                      type="button"
                      disabled={full}
                      onClick={() => setTargetSessionId(target.id)}
                      className={cn(
                        'flex w-full min-w-0 cursor-pointer flex-col gap-1.5 rounded-[8px] border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-45',
                        selected
                          ? 'border-accent-border bg-accent-soft'
                          : 'border-border-glass bg-bg-surface hover:border-border-glass-hover hover:bg-bg-surface-hover',
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span
                          className={cn(
                            'min-w-0 truncate font-sans text-xs font-semibold',
                            selected ? 'text-accent' : 'text-text-main',
                          )}
                        >
                          {target.title}
                        </span>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <Badge variant={meta.variant}>{meta.label}</Badge>
                          {selected && (
                            <Check size={13} strokeWidth={2.25} className="text-accent" />
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-text-muted tabular-nums">
                        <span>
                          {formatDateShort(target.starts_at)} ·{' '}
                          {formatTimeRange(target.starts_at, target.ends_at)}
                        </span>
                        <span
                          className={cn(full ? 'text-[var(--status-danger-fg)]' : 'text-text-dim')}
                        >
                          {full
                            ? 'Немає вільних місць'
                            : `Вільно: ${target.available_tickets_count} / ${target.max_tickets}`}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="transfer-position-input"
                className="font-sans text-xs font-medium text-text-muted"
              >
                Позиція в цільовій сесії
              </label>
              <Input
                id="transfer-position-input"
                type="number"
                mono
                min={1}
                max={selectedTarget?.max_tickets ?? undefined}
                placeholder="Авто"
                value={queuePosition}
                onChange={(e) => setQueuePosition(e.target.value)}
              />
            </div>
          </>
        )}

        <div className="flex justify-end gap-2 border-t border-border-subtle pt-3">
          <Button
            variant="secondary"
            disabled={transferMut.isPending}
            onClick={() => onOpenChange(false)}
          >
            Скасувати
          </Button>
          {eligibleSessions.length > 0 && (
            <Button
              type="submit"
              variant="primary"
              disabled={transferMut.isPending || !selectedTarget}
            >
              Перенести запис
            </Button>
          )}
        </div>
      </form>
    </Modal>
  );
}
