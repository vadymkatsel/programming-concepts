import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Button, Input, Modal, Select } from '@/shared/ui';
import { formatAdminError } from '../api';
import { useCreateStreamAssignment, useUpdateStreamAssignment } from '../hooks';
import type { Stream, StreamAssignment } from '../types';

const WORK_TYPE_PRESETS = ['Assignment', 'Проєкт'] as const;

const WORK_TYPE_OPTIONS = [
  { value: 'Assignment', label: 'Assignment' },
  { value: 'Проєкт', label: 'Проєкт' },
  { value: '__custom__', label: 'Інший...' },
];

export interface AssignmentFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  stream: Stream | null;
  editingAssignment: StreamAssignment | null;
  defaultSortOrder: number;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export function AssignmentFormModal({
  open,
  onOpenChange,
  stream,
  editingAssignment,
  defaultSortOrder,
  onNotify,
}: AssignmentFormModalProps) {
  const [workType, setWorkType] = useState('Assignment');
  const [customWorkType, setCustomWorkType] = useState('');
  const [assignmentTitle, setAssignmentTitle] = useState('');
  const [moodleId, setMoodleId] = useState('');
  const [maxGrade, setMaxGrade] = useState('100');
  const [sortOrder, setSortOrder] = useState('0');

  const createAssignmentMut = useCreateStreamAssignment(stream?.id ?? '');
  const updateAssignmentMut = useUpdateStreamAssignment(stream?.id ?? '');
  const defaultSortOrderRef = useRef(defaultSortOrder);
  defaultSortOrderRef.current = defaultSortOrder;

  useEffect(() => {
    if (!open) return;
    if (editingAssignment) {
      if ((WORK_TYPE_PRESETS as readonly string[]).includes(editingAssignment.work_type)) {
        setWorkType(editingAssignment.work_type);
        setCustomWorkType('');
      } else {
        setWorkType('__custom__');
        setCustomWorkType(editingAssignment.work_type);
      }
      setAssignmentTitle(editingAssignment.title);
      setMoodleId(
        editingAssignment.moodle_assignment_id
          ? String(editingAssignment.moodle_assignment_id)
          : '',
      );
      setMaxGrade(String(editingAssignment.max_grade));
      setSortOrder(String(editingAssignment.sort_order));
    } else {
      setWorkType('Assignment');
      setCustomWorkType('');
      setAssignmentTitle('');
      setMoodleId('');
      setMaxGrade('100');
      setSortOrder(String(defaultSortOrderRef.current));
    }
  }, [open, editingAssignment]);

  const handleAssignmentSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!stream) return;
    const resolvedWorkType = workType === '__custom__' ? customWorkType.trim() : workType;
    if (!resolvedWorkType) {
      onNotify('error', 'Вкажіть тип роботи.');
      return;
    }
    const trimmedMoodleId = moodleId.trim();
    if (trimmedMoodleId && (!/^\d+$/.test(trimmedMoodleId) || Number(trimmedMoodleId) <= 0)) {
      onNotify('error', 'Moodle Assign ID має бути цілим додатнім числом.');
      return;
    }
    const parsedMoodle = trimmedMoodleId ? Number(trimmedMoodleId) : null;

    const parsedGrade = Number(maxGrade.trim().replace(',', '.'));
    if (!Number.isFinite(parsedGrade) || parsedGrade <= 0 || parsedGrade > 1000) {
      onNotify('error', 'Макс. бал має бути додатнім числом (до 1000).');
      return;
    }

    const trimmedOrder = sortOrder.trim();
    if (trimmedOrder && !/^-?\d+$/.test(trimmedOrder)) {
      onNotify('error', 'Порядок має бути цілим числом.');
      return;
    }
    const parsedOrder = trimmedOrder ? Number(trimmedOrder) : 0;
    try {
      if (editingAssignment) {
        await updateAssignmentMut.mutateAsync({
          id: editingAssignment.id,
          body: {
            work_type: resolvedWorkType,
            title: assignmentTitle,
            moodle_assignment_id: parsedMoodle,
            max_grade: parsedGrade,
            sort_order: parsedOrder,
          },
        });
        onNotify('success', `Роботу «${assignmentTitle}» оновлено.`);
      } else {
        await createAssignmentMut.mutateAsync({
          work_type: resolvedWorkType,
          title: assignmentTitle,
          moodle_assignment_id: parsedMoodle,
          max_grade: parsedGrade,
          sort_order: parsedOrder,
          is_active: true,
        });
        onNotify('success', `Роботу «${assignmentTitle}» додано.`);
      }
      onOpenChange(false);
    } catch (err) {
      onNotify('error', formatAdminError(err));
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={editingAssignment ? 'Редагувати роботу' : 'Нова робота потоку'}
      description={stream ? `Потік: ${stream.code}` : undefined}
    >
      <form className="flex flex-col gap-3.5" onSubmit={handleAssignmentSubmit}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1 font-sans text-xs font-medium text-text-muted">
            <span>Тип</span>
            <Select
              value={workType}
              onValueChange={setWorkType}
              options={WORK_TYPE_OPTIONS}
              ariaLabel="Тип роботи"
            />
          </div>
          <div className="flex flex-col gap-1 font-sans text-xs font-medium text-text-muted">
            <label htmlFor="assignment-order-input">Порядок (#)</label>
            <Input
              id="assignment-order-input"
              mono
              type="number"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
            />
          </div>
        </div>
        {workType === '__custom__' && (
          <div className="flex flex-col gap-1 font-sans text-xs font-medium text-text-muted">
            <label htmlFor="assignment-custom-type-input">Власний тип роботи *</label>
            <Input
              id="assignment-custom-type-input"
              required
              maxLength={50}
              placeholder="Наприклад: Бонус або Мідтерм"
              value={customWorkType}
              onChange={(e) => setCustomWorkType(e.target.value)}
            />
          </div>
        )}
        <div className="flex flex-col gap-1 font-sans text-xs font-medium text-text-muted">
          <label htmlFor="assignment-title-input">Назва *</label>
          <Input
            id="assignment-title-input"
            required
            placeholder="Практична №1: Змінні та операції"
            value={assignmentTitle}
            onChange={(e) => setAssignmentTitle(e.target.value)}
          />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1 font-sans text-xs font-medium text-text-muted">
            <label htmlFor="assignment-grade-input">Макс. бал</label>
            <Input
              id="assignment-grade-input"
              mono
              type="number"
              step="0.01"
              min="1"
              value={maxGrade}
              onChange={(e) => setMaxGrade(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1 font-sans text-xs font-medium text-text-muted">
            <label htmlFor="assignment-moodle-input">Moodle Assign ID</label>
            <Input
              id="assignment-moodle-input"
              mono
              type="number"
              min="1"
              placeholder="опційно"
              value={moodleId}
              onChange={(e) => setMoodleId(e.target.value)}
            />
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t border-border-subtle pt-3">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Скасувати
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={createAssignmentMut.isPending || updateAssignmentMut.isPending}
          >
            {editingAssignment ? 'Зберегти' : 'Додати'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
