import { AlertCircle, Check, Search } from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { cn } from '@/shared/lib/cn';
import { Button, Input, Modal, Select } from '@/shared/ui';
import { formatDefenseError } from '../api';
import {
  useCreateManualDefenseBooking,
  useDefenseStreamAssignments,
  useDefenseStreamStudents,
} from '../hooks';
import type { DefenseSession, DefenseStudentOption } from '../types';

export interface ManualBookingModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  session: DefenseSession;
  onSuccess: (message: string) => void;
}

export function ManualBookingModal({
  open,
  onOpenChange,
  session,
  onSuccess,
}: ManualBookingModalProps) {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedStudent, setSelectedStudent] = useState<DefenseStudentOption | null>(null);
  const [assignmentId, setAssignmentId] = useState('');
  const [queuePosition, setQueuePosition] = useState('');
  const [teacherNote, setTeacherNote] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 200);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!open) return;
    setSearch('');
    setDebouncedSearch('');
    setSelectedStudent(null);
    setAssignmentId('');
    setQueuePosition('');
    setTeacherNote('');
    setErrorMsg(null);
  }, [open]);

  const studentsQuery = useDefenseStreamStudents(session.stream_id, debouncedSearch, open);
  const students = studentsQuery.data ?? [];

  const assignmentsQuery = useDefenseStreamAssignments(session.stream_id, open);
  const assignmentOptions = useMemo(
    () =>
      (assignmentsQuery.data ?? []).map((a) => ({
        value: a.id,
        label: a.title,
        hint: a.work_type,
      })),
    [assignmentsQuery.data],
  );

  const createMut = useCreateManualDefenseBooking();
  const isFull = session.available_tickets_count <= 0;
  const studentId = selectedStudent?.id ?? '';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (isFull) {
      setErrorMsg('У сесії немає вільних місць. Збільш місткість сесії у налаштуваннях.');
      return;
    }
    if (!studentId) {
      setErrorMsg('Оберіть студента зі списку.');
      return;
    }
    if (!assignmentId) {
      setErrorMsg('Оберіть роботу для захисту.');
      return;
    }

    let parsedPos: number | null = null;
    if (queuePosition.trim()) {
      parsedPos = Number.parseInt(queuePosition.trim(), 10);
      if (!Number.isFinite(parsedPos) || parsedPos < 1 || parsedPos > session.max_tickets) {
        setErrorMsg(`Позиція в черзі має бути в межах від 1 до ${session.max_tickets}.`);
        return;
      }
    }

    try {
      const created = await createMut.mutateAsync({
        sessionId: session.id,
        body: {
          student_id: studentId,
          assignment_id: assignmentId,
          queue_position: parsedPos,
          teacher_note: teacherNote.trim(),
        },
      });
      onSuccess(
        `Додано студента ${created.student_name} у слот #${String(created.queue_position).padStart(2, '0')}.`,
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
        if (!createMut.isPending) onOpenChange(next);
      }}
      title="Додати студента вручну"
      description={`${session.title} · вільно ${session.available_tickets_count} із ${session.max_tickets} місць`}
      className="max-w-[500px]"
    >
      <form className="flex flex-col gap-3.5" onSubmit={handleSubmit}>
        {errorMsg && (
          <div className="flex items-start gap-2 rounded-[8px] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 font-sans text-xs text-[var(--status-danger-fg)]">
            <AlertCircle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="manual-student-search"
            className="font-sans text-xs font-medium text-text-muted"
          >
            Студент потоку ({session.stream_code}) *
          </label>
          <div className="relative">
            <Search
              size={13}
              strokeWidth={1.75}
              className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-text-dim"
            />
            <Input
              id="manual-student-search"
              placeholder="Пошук за імʼям або поштою..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8"
            />
          </div>

          <div className="max-h-44 overflow-y-auto rounded-[8px] border border-border-glass bg-bg-surface p-1">
            {studentsQuery.isLoading ? (
              <div className="px-2.5 py-4 text-center font-sans text-xs text-text-dim">
                Пошук студентів...
              </div>
            ) : studentsQuery.isError ? (
              <div className="px-2.5 py-4 text-center font-sans text-xs text-[var(--status-danger-fg)]">
                Не вдалося завантажити список студентів.
              </div>
            ) : students.length === 0 ? (
              <div className="px-2.5 py-4 text-center font-sans text-xs text-text-dim">
                Студентів за запитом не знайдено.
              </div>
            ) : (
              students.map((st) => {
                const selected = st.id === studentId;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setSelectedStudent(st)}
                    className={cn(
                      'flex w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-[6px] border border-transparent px-2.5 py-1.5 text-left transition-colors',
                      selected
                        ? 'border-accent-border bg-accent-soft'
                        : 'hover:bg-bg-surface-hover',
                    )}
                  >
                    <div className="flex min-w-0 flex-col">
                      <span
                        className={cn(
                          'truncate font-sans text-xs font-medium',
                          selected ? 'text-accent' : 'text-text-main',
                        )}
                      >
                        {st.full_name}
                      </span>
                      <span className="truncate font-mono text-[10px] text-text-dim">
                        {st.email}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {st.group_name && (
                        <span className="font-mono text-[10px] text-text-muted">
                          {st.group_name}
                        </span>
                      )}
                      {selected && <Check size={13} strokeWidth={2.25} className="text-accent" />}
                    </div>
                  </button>
                );
              })
            )}
          </div>
          {selectedStudent && !students.some((s) => s.id === selectedStudent.id) && (
            <div className="font-sans text-[11px] text-text-dim">
              Обрано:{' '}
              <span className="font-medium text-text-main">{selectedStudent.full_name}</span>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-1">
          <span className="font-sans text-xs font-medium text-text-muted">Робота *</span>
          <Select
            value={assignmentId}
            onValueChange={setAssignmentId}
            options={assignmentOptions}
            placeholder={
              assignmentsQuery.isLoading
                ? 'Завантаження робіт...'
                : assignmentOptions.length === 0
                  ? 'Немає активних робіт у потоці'
                  : 'Оберіть роботу'
            }
            disabled={assignmentsQuery.isLoading || assignmentOptions.length === 0}
            ariaLabel="Робота для захисту"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <label
              htmlFor="manual-position-input"
              className="font-sans text-xs font-medium text-text-muted"
            >
              Позиція в черзі
            </label>
            <Input
              id="manual-position-input"
              type="number"
              mono
              min={1}
              max={session.max_tickets}
              placeholder="Авто"
              value={queuePosition}
              onChange={(e) => setQueuePosition(e.target.value)}
            />
          </div>

          <div className="flex flex-col gap-1">
            <label
              htmlFor="manual-note-input"
              className="font-sans text-xs font-medium text-text-muted"
            >
              Нотатка викладача
            </label>
            <Input
              id="manual-note-input"
              maxLength={500}
              placeholder="Наприклад: перездача"
              value={teacherNote}
              onChange={(e) => setTeacherNote(e.target.value)}
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-border-subtle pt-3">
          <Button
            variant="secondary"
            disabled={createMut.isPending}
            onClick={() => onOpenChange(false)}
          >
            Скасувати
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={createMut.isPending || isFull || !studentId || !assignmentId}
          >
            Додати в чергу
          </Button>
        </div>
      </form>
    </Modal>
  );
}
