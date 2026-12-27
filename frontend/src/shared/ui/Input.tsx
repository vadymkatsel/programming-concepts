import type { InputHTMLAttributes, Ref } from 'react';
import { cn } from '@/shared/lib/cn';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  mono?: boolean;
  ref?: Ref<HTMLInputElement>;
}

export function Input({ className, mono = false, type = 'text', ref, ...props }: InputProps) {
  return (
    <input
      ref={ref}
      type={type}
      className={cn(
        'h-8.5 w-full min-w-0 rounded-[6px] border border-border-glass bg-bg-surface px-2.5 text-xs text-text-main placeholder:text-text-dim transition-colors duration-150 hover:border-border-glass-hover focus:border-accent-border focus:outline-none disabled:cursor-not-allowed disabled:opacity-45',
        mono ? 'font-mono tabular-nums' : 'font-sans',
        className,
      )}
      {...props}
    />
  );
}
