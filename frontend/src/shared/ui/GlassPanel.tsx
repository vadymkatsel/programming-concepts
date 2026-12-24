import type { HTMLAttributes } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/shared/lib/cn';

const glassPanelVariants = cva(
  'bg-bg-panel border border-border-glass backdrop-blur-md transition-colors duration-200',
  {
    variants: {
      variant: {
        default: '',
        interactive: 'hover:border-border-glass-hover',
        subtle: 'bg-bg-surface backdrop-blur-sm',
      },
      padding: {
        none: 'p-0',
        sm: 'p-3.5',
        md: 'p-5',
        lg: 'p-6',
      },
      radius: {
        md: 'rounded-[10px]',
        lg: 'rounded-[14px]',
      },
    },
    defaultVariants: {
      variant: 'default',
      padding: 'md',
      radius: 'lg',
    },
  },
);

export interface GlassPanelProps
  extends HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof glassPanelVariants> {}

export function GlassPanel({
  className,
  variant,
  padding,
  radius,
  ...props
}: GlassPanelProps) {
  return (
    <div
      className={cn(glassPanelVariants({ variant, padding, radius }), className)}
      {...props}
    />
  );
}
