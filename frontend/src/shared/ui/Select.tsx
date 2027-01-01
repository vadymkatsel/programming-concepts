import * as SelectPrimitive from '@radix-ui/react-select';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '@/shared/lib/cn';

export interface SelectOption {
  value: string;
  label: string;
  hint?: string;
  disabled?: boolean;
}

export interface SelectProps {
  value: string;
  onValueChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
  size?: 'sm' | 'md';
}

export function Select({
  value,
  onValueChange,
  options,
  placeholder = 'Оберіть...',
  disabled = false,
  className,
  ariaLabel,
  size = 'md',
}: SelectProps) {
  return (
    <SelectPrimitive.Root value={value} onValueChange={onValueChange} disabled={disabled}>
      <SelectPrimitive.Trigger
        aria-label={ariaLabel}
        className={cn(
          'inline-flex w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-[6px] border border-border-glass bg-bg-surface px-2.5 font-sans text-xs text-text-main transition-colors duration-150 hover:border-border-glass-hover focus:border-accent-border focus:outline-none disabled:cursor-not-allowed disabled:opacity-45 data-[placeholder]:text-text-dim',
          size === 'sm' ? 'h-7 px-2 text-[11px]' : 'h-8.5',
          className,
        )}
      >
        <span className="min-w-0 truncate">
          <SelectPrimitive.Value placeholder={placeholder} />
        </span>
        <SelectPrimitive.Icon className="shrink-0 text-text-dim">
          <ChevronDown size={size === 'sm' ? 12 : 13} strokeWidth={1.75} />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>

      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={4}
          className="pc-popover-content z-[60] max-h-64 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-[8px] border border-border-glass bg-bg-panel-solid text-text-main shadow-[0_12px_36px_rgba(0,0,0,0.32)]"
        >
          <SelectPrimitive.Viewport className="p-1">
            {options.map((opt) => (
              <SelectPrimitive.Item
                key={opt.value}
                value={opt.value}
                disabled={opt.disabled}
                className="relative flex cursor-pointer select-none items-center justify-between gap-2 rounded-[6px] px-2.5 py-1.5 text-xs text-text-main outline-none transition-colors hover:bg-bg-surface-hover data-[disabled]:pointer-events-none data-[disabled]:opacity-40 data-[highlighted]:bg-bg-surface-hover data-[state=checked]:text-accent"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <SelectPrimitive.ItemText>
                    <span className="truncate">{opt.label}</span>
                  </SelectPrimitive.ItemText>
                  {opt.hint && (
                    <span className="shrink-0 font-mono text-[10px] text-text-dim">{opt.hint}</span>
                  )}
                </div>
                <SelectPrimitive.ItemIndicator className="shrink-0 text-accent">
                  <Check size={12} strokeWidth={2.25} />
                </SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
