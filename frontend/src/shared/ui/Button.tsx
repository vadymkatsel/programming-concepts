import type { ButtonHTMLAttributes } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/shared/lib/cn';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 font-mono text-xs font-medium tracking-tight rounded-[6px] border transition-[color,background-color,border-color,opacity,transform,scale] duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent disabled:pointer-events-none disabled:opacity-45 cursor-pointer select-none whitespace-nowrap',
  {
    variants: {
      variant: {
        primary:
          'bg-accent text-accent-fg border-accent hover:opacity-90 font-semibold',
        secondary:
          'bg-bg-surface text-text-main border-border-glass hover:bg-bg-surface-hover hover:border-border-glass-hover',
        ghost:
          'bg-transparent text-text-muted border-transparent hover:bg-bg-surface hover:text-text-main',
        outline:
          'bg-transparent text-text-main border-border-glass hover:border-accent-border hover:text-accent',
      },
      size: {
        sm: 'h-7 px-2.5 text-[11px]',
        md: 'h-8 px-3 text-xs',
        lg: 'h-9 px-4 text-xs',
        icon: 'h-8 w-8 p-0',
      },
    },
    defaultVariants: {
      variant: 'secondary',
      size: 'md',
    },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export function Button({ className, variant, size, type = 'button', ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}
