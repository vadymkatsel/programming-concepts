import * as Collapsible from '@radix-ui/react-collapsible';
import {
  AlertCircle,
  AlertTriangle,
  ChevronRight,
  Info,
  Lightbulb,
  ShieldAlert,
} from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useIsPrinting } from './printMode';

export type CalloutVariant = 'note' | 'tip' | 'warning' | 'important' | 'caution';

export interface CalloutProps {
  variant?: string;
  title?: string;
  collapsible?: boolean;
  appearance?: 'default' | 'minimal' | string;
  children: ReactNode;
}

const VARIANT_CONFIG: Record<CalloutVariant, { label: string; Icon: typeof Info }> = {
  note: { label: 'Примітка', Icon: Info },
  tip: { label: 'Підказка', Icon: Lightbulb },
  warning: { label: 'Увага', Icon: AlertTriangle },
  important: { label: 'Важливо', Icon: AlertCircle },
  caution: { label: 'Застереження', Icon: ShieldAlert },
};

function normalizeVariant(raw?: string): CalloutVariant {
  if (raw && raw in VARIANT_CONFIG) {
    return raw as CalloutVariant;
  }
  return 'note';
}

export function Callout({
  variant,
  title,
  collapsible = false,
  appearance = 'default',
  children,
}: CalloutProps) {
  const safeVariant = normalizeVariant(variant);
  const { label, Icon } = VARIANT_CONFIG[safeVariant];
  const headingText = title?.trim() || label;
  const isMinimal = appearance === 'minimal';
  const [open, setOpen] = useState(!collapsible);
  const isPrinting = useIsPrinting();
  const isOpen = isPrinting || open;

  const rootClass = [
    'course-callout',
    `course-callout--${safeVariant}`,
    isMinimal ? 'course-callout--minimal' : '',
  ]
    .filter(Boolean)
    .join(' ');

  if (collapsible) {
    return (
      <Collapsible.Root open={isOpen} onOpenChange={setOpen} className={rootClass}>
        <Collapsible.Trigger className="course-callout__trigger" type="button">
          <span className="course-callout__header-left">
            <Icon className="course-callout__icon" size={16} strokeWidth={1.75} aria-hidden />
            <span className="course-callout__title">{headingText}</span>
          </span>
          <ChevronRight
            className={`course-callout__chevron ${isOpen ? 'is-open' : ''}`}
            size={15}
            strokeWidth={1.75}
            aria-hidden
          />
        </Collapsible.Trigger>
        <Collapsible.Content className="course-callout__body">{children}</Collapsible.Content>
      </Collapsible.Root>
    );
  }

  return (
    <aside className={rootClass} role="note">
      <div className="course-callout__header">
        <Icon className="course-callout__icon" size={16} strokeWidth={1.75} aria-hidden />
        <span className="course-callout__title">{headingText}</span>
      </div>
      <div className="course-callout__body">{children}</div>
    </aside>
  );
}
