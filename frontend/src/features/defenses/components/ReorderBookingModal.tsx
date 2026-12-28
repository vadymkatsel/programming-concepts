import { AlertCircle, ArrowRightLeft, Lock } from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { cn } from '@/shared/lib/cn';
import { Button, Input, Modal } from '@/shared/ui';
import { formatDefenseError } from '../api';
import { useReorderDefenseBooking } from '../hooks';
import type { DefenseSession, TeacherTableRow } from '../types';

export interface ReorderBookingModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  session: DefenseSession;
  booking: TeacherTableRow | null;
  rows: TeacherTableRow[];
  onSuccess: (message: string) => void;
}

export function ReorderBookingModal({
  open,
  onOpenChange,
  session,
  booking,
  rows,
  onSuccess,
}: ReorderBookingModalProps) {
  const [targetPos, setTargetPos] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !booking) return;
    setErrorMsg(null);
    setTargetPos(String(booking.queue_position));
  }, [open, booking]);

  const occupantByPos = useMemo(() => {
    const map = new Map<number, TeacherTableRow>();
    for (const r of rows) {
      if (r.status !== 'cancelled') {
        map.set(r.queue_position, r);
      }
    }
    return map;
  }, [rows]);

  const parsedTarget = Number.parseInt(targetPos, 10);
  const isValidNumber =
    Number.isFinite(parsedTarget) && parsedTarget >= 1 && parsedTarget <= session.max_tickets;

  const preview = useMemo(() => {
    if (!booking || !isValidNumber) {
      return {
        kind: 'invalid' as const,
        message: `Введіть номер слоту від 1 до ${session.max_tickets}.`,
      };
    }
    if (parsedTarget === booking.queue_position) {
      return {
        kind: 'same' as const,
        message: `Це поточна позиція запису (#${String(parsedTarget).padStart(2, '0')}).`,
      };
    }
    const targetRow = occupantByPos.get(parsedTarget);
    if (!targetRow) {
      return {
        kind: 'free' as const,
        message: `Перемістити у вільний слот #${String(parsedTarget).padStart(2, '0')}.`,
      };
    }
    if (targetRow.status === 'active') {
      return {
        kind: 'swap' as const,
        message: `Поміняти місцями з ${targetRow.student_name} (#${String(parsedTarget).padStart(2, '0')}).`,
      };
    }
    return {
      kind: 'blocked' as const,
      message: `Неможливо помінятися місцями із завершеним або незданим квитком (${targetRow.student_name}).`,
    };
  }, [booking, isValidNumber, parsedTarget, occupantByPos, session.max_tickets]);

  const reorderMut = useReorderDefenseBooking();
  const canSubmit = preview.kind === 'free' || preview.kind === 'swap';

  const slots = useMemo(
    () => Array.from({ length: session.max_tickets }, (_, i) => i + 1),
    [session.max_tickets],
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!booking || !canSubmit) return;
    setErrorMsg(null);

    try {
      await reorderMut.mutateAsync({
        sessionId: session.id,
        body: {
          booking_id: booking.id,
          target_position: parsedTarget,
        },
      });
      onSuccess(
        preview.kind === 'swap'
          ? `Позиції #${String(booking.queue_position).padStart(2, '0')} та #${String(parsedTarget).padStart(2, '0')} успішно обміняно.`
          : `${booking.student_name} переміщено на слот #${String(parsedTarget).padStart(2, '0')}.`,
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
        if (!reorderMut.isPending) onOpenChange(next);
      }}
      title="Змінити позицію в черзі"
      description={
        booking
          ? `Поточна позиція: #${String(booking.queue_position).padStart(2, '0')} · ${booking.student_name}`
          : undefined
      }
      className="max-w-[460px]"
    >
      <form className="flex flex-col gap-3.5" onSubmit={handleSubmit}>
        {errorMsg && (
          <div className="flex items-start gap-2 rounded-[8px] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 font-sans text-xs text-[var(--status-danger-fg)]">
            <AlertCircle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="flex flex-col gap-1">
          <label
            htmlFor="reorder-target-input"
            className="font-sans text-xs font-medium text-text-muted"
          >
            Новий номер слоту (1–{session.max_tickets})
          </label>
          <Input
            id="reorder-target-input"
            type="number"
            mono
            min={1}
            max={session.max_tickets}
            value={targetPos}
            onChange={(e) => setTargetPos(e.target.value)}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="font-sans text-[11px] font-medium text-text-dim">
            Швидкий вибір слоту
          </span>
          <div className="grid max-h-44 grid-cols-5 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-6">
            {slots.map((slot) => {
              const occ = occupantByPos.get(slot);
              const isCurrent = booking?.queue_position === slot;
              const isSelected = isValidNumber && parsedTarget === slot;
              const isLocked = occ !== undefined && occ.status !== 'active' && !isCurrent;
              const isActiveOcc = occ !== undefined && occ.status === 'active' && !isCurrent;

              const slotTitle = isCurrent
                ? `#${slot} · Поточна позиція (${booking?.student_name})`
                : !occ
                  ? `#${slot} · Вільний слот`
                  : isLocked
                    ? `#${slot} · ${occ.student_name} (завершено / не здано — обмін недоступний)`
                    : `#${slot} · Обміняти з ${occ.student_name}`;

              return (
                <button
                  key={slot}
                  type="button"
                  title={slotTitle}
                  disabled={isLocked}
                  onClick={() => setTargetPos(String(slot))}
                  className={cn(
                    'flex h-8 cursor-pointer items-center justify-center gap-1 rounded-[6px] border font-mono text-[11px] font-semibold tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                    isSelected
                      ? 'border-accent-border bg-accent-soft text-accent'
                      : isCurrent
                        ? 'border-border-glass-hover bg-bg-surface-hover text-text-main'
                        : isActiveOcc
                          ? 'border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--status-warn-fg)] hover:opacity-90'
                          : 'border-border-glass bg-bg-surface text-text-muted hover:border-border-glass-hover hover:text-text-main',
                  )}
                >
                  {isLocked && <Lock size={10} strokeWidth={2} />}
                  <span>#{String(slot).padStart(2, '0')}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div
          className={cn(
            'flex items-start gap-2 rounded-[8px] border px-3 py-2 font-sans text-xs',
            preview.kind === 'blocked' || preview.kind === 'invalid'
              ? 'border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--status-warn-fg)]'
              : preview.kind === 'swap'
                ? 'border-accent-border bg-accent-soft text-text-main'
                : 'border-border-subtle bg-bg-surface text-text-muted',
          )}
        >
          {preview.kind === 'swap' ? (
            <ArrowRightLeft size={13} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
          ) : (
            <AlertCircle size={13} strokeWidth={1.75} className="mt-0.5 shrink-0" />
          )}
          <span>{preview.message}</span>
        </div>

        <div className="flex justify-end gap-2 border-t border-border-subtle pt-3">
          <Button
            variant="secondary"
            disabled={reorderMut.isPending}
            onClick={() => onOpenChange(false)}
          >
            Скасувати
          </Button>
          <Button type="submit" variant="primary" disabled={reorderMut.isPending || !canSubmit}>
            {preview.kind === 'swap' ? 'Поміняти місцями' : 'Перемістити'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
