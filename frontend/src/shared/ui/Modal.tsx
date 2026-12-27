import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';

export interface ModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
}

export function Modal({ open, onOpenChange, title, description, children, className }: ModalProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[4px]" />
        <Dialog.Content
          {...(description ? {} : { 'aria-describedby': undefined })}
          className={cn(
            'fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100vh-2rem)] w-[calc(100vw-2rem)] max-w-[460px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[14px] border border-border-glass bg-bg-panel-solid text-text-main shadow-[0_20px_56px_rgba(0,0,0,0.42)] outline-none',
            className,
          )}
        >
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border-glass px-4 py-3">
            <div className="min-w-0">
              <Dialog.Title className="m-0 font-mono text-[13px] font-bold tracking-tight text-text-main">
                {title}
              </Dialog.Title>
              {description && (
                <Dialog.Description className="m-0 mt-0.5 font-sans text-xs text-text-muted">
                  {description}
                </Dialog.Description>
              )}
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Закрити вікно"
                className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border border-transparent bg-transparent text-text-muted transition-colors hover:border-border-glass hover:bg-bg-surface-hover hover:text-text-main"
              >
                <X size={14} strokeWidth={1.75} />
              </button>
            </Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3.5">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
