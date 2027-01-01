import { Loader2 } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { coursesManifest } from '@/shared/courses/manifest';
import {
  fetchMoodleCourses,
  formatMoodleError,
  type MoodleCourseItem,
  useMoodleToken,
} from '@/shared/moodle';
import { Button, Input, Modal, Select } from '@/shared/ui';
import { formatAdminError } from '../api';
import { useCreateStream, useUpdateStream } from '../hooks';
import type { Stream } from '../types';

type TermSeason = 'fall' | 'spring' | 'summer';

const TERM_SEASON_OPTIONS: { value: TermSeason; label: string; hint: string }[] = [
  { value: 'fall', label: 'Осінь', hint: '1-й терм' },
  { value: 'spring', label: 'Весна', hint: '2-й терм' },
  { value: 'summer', label: 'Літо', hint: '3-й терм' },
];

const CONTENT_SLUG_OPTIONS = [
  { value: '__none__', label: 'Без привʼязки' },
  ...coursesManifest.map((c) => ({
    value: c.slug,
    label: c.code,
    hint: `content/${c.slug}`,
  })),
];

function parseAcademicTerm(raw: string): { year: string; season: TermSeason } {
  const [rawYear, rawSeason] = raw.trim().toLowerCase().split('-');
  const currentYear = String(new Date().getFullYear());
  const year = /^\d{4}$/.test(rawYear ?? '') ? rawYear : currentYear;
  const season: TermSeason =
    rawSeason === 'spring' || rawSeason === 'summer' || rawSeason === 'fall' ? rawSeason : 'fall';
  return { year, season };
}

function buildYearOptions(includeYear?: string) {
  const current = new Date().getFullYear();
  const years = new Set<string>();
  for (let y = current - 1; y <= current + 3; y++) {
    years.add(String(y));
  }
  if (includeYear && /^\d{4}$/.test(includeYear)) {
    years.add(includeYear);
  }
  return Array.from(years)
    .sort()
    .map((year) => ({ value: year, label: year }));
}

export interface StreamFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingStream: Stream | null;
  onCreated: (streamId: string) => void;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export function StreamFormModal({
  open,
  onOpenChange,
  editingStream,
  onCreated,
  onNotify,
}: StreamFormModalProps) {
  const { sessionToken, isConnected: moodleConnected, tokenVersion } = useMoodleToken();
  const [streamCode, setStreamCode] = useState('');
  const [streamName, setStreamName] = useState('');
  const [termYear, setTermYear] = useState(String(new Date().getFullYear()));
  const [termSeason, setTermSeason] = useState<TermSeason>('fall');
  const [streamSlug, setStreamSlug] = useState('__none__');
  const [streamMoodleCourseId, setStreamMoodleCourseId] = useState('');
  const [moodleCourses, setMoodleCourses] = useState<MoodleCourseItem[] | null>(null);
  const [moodleCoursesLoading, setMoodleCoursesLoading] = useState(false);
  const [moodleCoursesError, setMoodleCoursesError] = useState<string | null>(null);

  const createStreamMut = useCreateStream();
  const updateStreamMut = useUpdateStream();

  useEffect(() => {
    void moodleConnected;
    void tokenVersion;
    setMoodleCourses(null);
    setMoodleCoursesError(null);
  }, [moodleConnected, tokenVersion]);

  useEffect(() => {
    if (!open) return;
    if (editingStream) {
      const parsed = parseAcademicTerm(editingStream.academic_term);
      setStreamCode(editingStream.code);
      setStreamName(editingStream.name);
      setTermYear(parsed.year);
      setTermSeason(parsed.season);
      setStreamSlug(editingStream.content_slug ?? '__none__');
      setStreamMoodleCourseId(
        editingStream.moodle_course_id ? String(editingStream.moodle_course_id) : '',
      );
      setMoodleCoursesError(null);
    } else {
      setStreamCode('');
      setStreamName('');
      setTermYear(String(new Date().getFullYear()));
      setTermSeason('fall');
      setStreamSlug(coursesManifest[0]?.slug ?? '__none__');
      setStreamMoodleCourseId('');
      setMoodleCoursesError(null);
    }
  }, [open, editingStream]);

  const yearOptions = buildYearOptions(termYear);

  const handleLoadMoodleCourses = async () => {
    setMoodleCoursesLoading(true);
    setMoodleCoursesError(null);
    try {
      const res = await fetchMoodleCourses(sessionToken);
      setMoodleCourses(res.courses);
    } catch (err) {
      setMoodleCoursesError(formatMoodleError(err));
    } finally {
      setMoodleCoursesLoading(false);
    }
  };

  const handleStreamSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const contentSlug = streamSlug === '__none__' ? null : streamSlug;
    const academicTerm = `${termYear}-${termSeason}`;
    const trimmedCourseId = streamMoodleCourseId.trim();
    if (trimmedCourseId && (!/^\d+$/.test(trimmedCourseId) || Number(trimmedCourseId) <= 0)) {
      onNotify('error', 'Moodle Course ID має бути цілим додатнім числом.');
      return;
    }
    const parsedCourseId = trimmedCourseId ? Number(trimmedCourseId) : null;
    try {
      if (editingStream) {
        await updateStreamMut.mutateAsync({
          id: editingStream.id,
          body: {
            code: streamCode,
            name: streamName,
            academic_term: academicTerm,
            content_slug: contentSlug,
            moodle_course_id: parsedCourseId,
          },
        });
        onNotify('success', `Потік «${streamCode}» оновлено.`);
      } else {
        const created = await createStreamMut.mutateAsync({
          code: streamCode,
          name: streamName,
          academic_term: academicTerm,
          content_slug: contentSlug,
          moodle_course_id: parsedCourseId,
        });
        onCreated(created.id);
        onNotify('success', `Потік «${created.code}» створено.`);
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
      title={editingStream ? `Редагувати потік ${editingStream.code}` : 'Новий потік'}
      description="Організаційний контейнер терму для груп і робіт."
    >
      <form className="flex flex-col gap-3.5" onSubmit={handleStreamSubmit}>
        <div className="flex flex-col gap-1 font-sans text-xs font-medium text-text-muted">
          <label htmlFor="stream-code-input">Код *</label>
          <Input
            id="stream-code-input"
            mono
            required
            placeholder="BE-2026F"
            value={streamCode}
            onChange={(e) => setStreamCode(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1 font-sans text-xs font-medium text-text-muted">
            <span>Рік *</span>
            <Select
              value={termYear}
              onValueChange={setTermYear}
              options={yearOptions}
              ariaLabel="Рік потоку"
            />
          </div>
          <div className="flex flex-col gap-1 font-sans text-xs font-medium text-text-muted">
            <span>Терм *</span>
            <Select
              value={termSeason}
              onValueChange={(val) => setTermSeason(val as TermSeason)}
              options={TERM_SEASON_OPTIONS}
              ariaLabel="Терм потоку"
            />
          </div>
        </div>

        <div className="flex flex-col gap-1 font-sans text-xs font-medium text-text-muted">
          <label htmlFor="stream-name-input">Назва *</label>
          <Input
            id="stream-name-input"
            required
            placeholder="Бізнес Економіка (Осінь 2026)"
            value={streamName}
            onChange={(e) => setStreamName(e.target.value)}
          />
        </div>

        <div className="flex flex-col gap-1 font-sans text-xs font-medium text-text-muted">
          <span>Матеріали курсу</span>
          <Select
            value={streamSlug}
            onValueChange={setStreamSlug}
            options={CONTENT_SLUG_OPTIONS}
            ariaLabel="Матеріали курсу"
          />
        </div>

        <div className="flex flex-col gap-1.5 font-sans text-xs font-medium text-text-muted">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="stream-moodle-course-input">Курс Moodle (ID)</label>
            {moodleConnected && (
              <button
                type="button"
                disabled={moodleCoursesLoading}
                onClick={() => void handleLoadMoodleCourses()}
                className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 font-mono text-[11px] font-medium text-accent transition-opacity hover:opacity-80 disabled:opacity-50"
              >
                {moodleCoursesLoading && (
                  <Loader2 size={11} strokeWidth={2} className="animate-spin" />
                )}
                <span>Обрати з моїх курсів</span>
              </button>
            )}
          </div>
          <Input
            id="stream-moodle-course-input"
            mono
            type="number"
            min="1"
            placeholder="опційно (напр. 1234)"
            value={streamMoodleCourseId}
            onChange={(e) => setStreamMoodleCourseId(e.target.value)}
          />
          {moodleCoursesError && (
            <span className="font-sans text-[11px] font-normal text-[var(--status-danger-fg)]">
              {moodleCoursesError}
            </span>
          )}
          {moodleCourses && moodleCourses.length > 0 && (
            <Select
              value={streamMoodleCourseId || '__none__'}
              onValueChange={(val) =>
                setStreamMoodleCourseId(val === '__none__' ? '' : val)
              }
              options={[
                { value: '__none__', label: 'Без курсу Moodle' },
                ...moodleCourses.map((c) => ({
                  value: String(c.id),
                  label: c.fullname || c.shortname,
                  hint: `#${c.id}`,
                })),
              ]}
              ariaLabel="Вибір курсу Moodle"
            />
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-border-subtle pt-3">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Скасувати
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={createStreamMut.isPending || updateStreamMut.isPending}
          >
            {editingStream ? 'Зберегти' : 'Створити'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
