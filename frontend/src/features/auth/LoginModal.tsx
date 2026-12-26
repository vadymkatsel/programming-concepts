import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useEffect } from 'react';
import { useAuth } from './AuthContext';
import { LoginCard } from './LoginCard';

export interface LoginModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function LoginModal({ open, onOpenChange }: LoginModalProps) {
  const { session } = useAuth();

  // Auto-close modal as soon as sign-in succeeds
  useEffect(() => {
    if (session && open) {
      onOpenChange(false);
    }
  }, [session, open, onOpenChange]);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[4px]" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed top-1/2 left-1/2 z-50 w-[calc(100vw-2rem)] max-w-[420px] -translate-x-1/2 -translate-y-1/2 outline-none"
        >
          <Dialog.Title className="sr-only">Вхід до кабінету</Dialog.Title>
          <div className="relative">
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Закрити вікно входу"
                className="absolute top-3.5 right-3.5 z-10 flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] border border-transparent bg-transparent text-text-muted transition-colors hover:border-border-glass hover:bg-bg-surface-hover hover:text-text-main"
              >
                <X size={15} strokeWidth={1.75} />
              </button>
            </Dialog.Close>

            <LoginCard
              showCoursesLink={false}
              className="max-w-none shadow-[0_20px_60px_rgba(0,0,0,0.45)]"
            />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
