import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { useAuth } from './AuthContext';
import { OnboardingModal } from './OnboardingModal';

export interface OnboardingContextValue {
  openOnboarding: () => void;
}

const OnboardingContext = createContext<OnboardingContextValue | null>(null);

export function OnboardingProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);

  const openOnboarding = useCallback(() => {
    setOpen(true);
  }, []);

  // Close modal if user signs out; auto-open is deferred until Wave 2 defenses are live.
  useEffect(() => {
    if (!user) {
      setOpen(false);
    }
  }, [user]);

  return (
    <OnboardingContext.Provider value={{ openOnboarding }}>
      {children}
      <OnboardingModal open={open} onOpenChange={setOpen} groupName={user?.group?.name ?? null} />
    </OnboardingContext.Provider>
  );
}

export function useOnboarding(): OnboardingContextValue {
  const ctx = useContext(OnboardingContext);
  if (!ctx) {
    throw new Error('useOnboarding must be used inside OnboardingProvider');
  }
  return ctx;
}
