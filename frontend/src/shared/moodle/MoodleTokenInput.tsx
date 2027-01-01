import { Eye, EyeOff } from 'lucide-react';
import { type ReactNode, useMemo } from 'react';
import { Input } from '@/shared/ui';
import { parseMoodleTokenInput } from './api';

export interface MoodleTokenInputProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  showToken: boolean;
  onToggleShowToken: () => void;
  disabled?: boolean;
  footer?: ReactNode;
}

export function MoodleTokenInput({
  id,
  value,
  onChange,
  showToken,
  onToggleShowToken,
  disabled = false,
  footer,
}: MoodleTokenInputProps) {
  const parsedPreview = useMemo(() => parseMoodleTokenInput(value), [value]);

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-sans text-xs font-medium text-text-muted">
        Moodle Web Services token (<span className="font-mono">wstoken</span>)
      </label>
      <div className="relative flex w-full items-center">
        <Input
          id={id}
          type={showToken ? 'text' : 'password'}
          mono
          autoComplete="off"
          placeholder="32-символьний wstoken або moodlemobile://token=..."
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          className="w-full pr-9"
        />
        <button
          type="button"
          onClick={onToggleShowToken}
          disabled={disabled}
          aria-label={showToken ? 'Сховати токен' : 'Показати токен'}
          className="absolute right-2 flex h-6 w-6 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-text-dim transition-colors hover:text-text-main disabled:cursor-not-allowed disabled:opacity-50"
        >
          {showToken ? (
            <EyeOff size={14} strokeWidth={1.75} />
          ) : (
            <Eye size={14} strokeWidth={1.75} />
          )}
        </button>
      </div>
      {parsedPreview.extractedFromLaunchUri && (
        <span className="font-mono text-[10.5px] text-[var(--status-success-fg)] tabular-nums">
          Розпізнано launch-токен: локально буде витягнуто wstoken ({parsedPreview.token.length}{' '}
          симв.).
        </span>
      )}
      {parsedPreview.invalidLaunchUri && (
        <span className="font-sans text-[11px] text-[var(--status-danger-fg)]">
          Не вдалося витягти токен із цього посилання — скопіюй повний рядок{' '}
          <span className="font-mono">moodlemobile://token=...</span> або сам 32-символьний токен.
        </span>
      )}
      {footer}
    </div>
  );
}
