import { cva, type VariantProps } from 'class-variance-authority';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';

const alertBannerVariants = cva(
  'flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-[8px] border px-3 py-2 font-sans text-xs leading-relaxed',
  {
    variants: {
      variant: {
        danger:
          'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]',
        warning:
          'border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--status-warn-fg)]',
        success:
          'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-fg)]',
        info: 'border-border-glass bg-bg-surface text-text-muted',
      },
    },
    defaultVariants: {
      variant: 'danger',
    },
  },
);

export type AlertBannerVariant = NonNullable<VariantProps<typeof alertBannerVariants>['variant']>;

export interface AlertBannerProps
  extends Omit<HTMLAttributes<HTMLDivElement>, 'role'>,
    VariantProps<typeof alertBannerVariants> {
  /** Custom icon node, or `false` to hide the default icon. */
  icon?: ReactNode | false;
  /** Optional right-aligned slot for inline action/retry/dismiss buttons. */
  action?: ReactNode;
  /** ARIA live role override. Defaults to `'alert'` for danger/warning and `'status'` for success/info. */
  role?: 'alert' | 'status';
}

function getDefaultIcon(variant: AlertBannerVariant): ReactNode {
  if (variant === 'success') {
    return <CheckCircle2 size={14} strokeWidth={1.75} className="mt-0.5 shrink-0" />;
  }
  if (variant === 'info') {
    return null;
  }
  return <AlertCircle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0" />;
}

export function AlertBanner({
  variant = 'danger',
  icon,
  action,
  role,
  className,
  children,
  ...props
}: AlertBannerProps) {
  const resolvedVariant: AlertBannerVariant = variant ?? 'danger';
  const resolvedRole =
    role ?? (resolvedVariant === 'success' || resolvedVariant === 'info' ? 'status' : 'alert');
  const renderedIcon = icon === false ? null : icon !== undefined ? icon : getDefaultIcon(resolvedVariant);

  return (
    <div
      role={resolvedRole}
      className={cn(
        alertBannerVariants({ variant: resolvedVariant }),
        action && 'flex-col items-start sm:flex-row sm:items-center',
        className,
      )}
      {...props}
    >
      <div className="flex w-full min-w-0 flex-1 items-start gap-2 sm:w-auto">
        {renderedIcon}
        <div className="min-w-0 flex-1 break-words">{children}</div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
