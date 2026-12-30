import { Loader2 } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Button, Modal } from '@/shared/ui';
import type { TeacherTableRow } from '../types';

export interface TeacherNoteModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  row: TeacherTableRow | null;
  pending: boolean;
  onSave: (row: TeacherTableRow, note: string) => Promise<boolean>;
}

export function TeacherNoteModal({
  open,
  onOpenChange,
  row,
  pending,
  onSave,
}: TeacherNoteModalProps) {
  const [note, setNote] = useState('');
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open && row && !wasOpenRef.current) {
      setNote(row.teacher_note ?? '');
    }
    wasOpenRef.current = open;
  }, [open, row]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!row) return;
    const ok = await onSave(row, note.trim());
    if (ok) {
      onOpenChange(false);
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={row ? `Нотатка: ${row.student_name}` : 'Нотатка викладача'}
      description="Внутрішня нотатка (за замовчуванням не передається в Moodle)."
      className="max-w-[440px]"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-3">
        <textarea
          rows={4}
          maxLength={1000}
          placeholder="Короткий коментар щодо захисту..."
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="w-full min-w-0 resize-y rounded-[8px] border border-border-glass bg-bg-surface px-3 py-2 font-sans text-xs leading-relaxed text-text-main placeholder:text-text-dim transition-colors hover:border-border-glass-hover focus:border-accent-border focus:outline-none"
        />
        <div className="flex items-center justify-end gap-2 border-t border-border-subtle pt-3">
          <Button variant="secondary" size="sm" disabled={pending} onClick={() => onOpenChange(false)}>
            Скасувати
          </Button>
          <Button type="submit" variant="primary" size="sm" disabled={pending}>
            {pending && <Loader2 size={12} strokeWidth={2} className="animate-spin" />}
            <span>Зберегти</span>
          </Button>
        </div>
      </form>
    </Modal>
  );
}
