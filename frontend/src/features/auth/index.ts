export {
  type AuthActionResult,
  type AuthContextValue,
  AuthProvider,
  useAuth,
} from './AuthContext';
export { LoginCard, type LoginCardProps } from './LoginCard';
export { LoginModal, type LoginModalProps } from './LoginModal';
export {
  type OnboardingContextValue,
  OnboardingProvider,
  useOnboarding,
} from './OnboardingContext';
export {
  hasSeenOnboarding,
  markOnboardingSeen,
  ONBOARDING_STORAGE_KEY,
  OnboardingModal,
  type OnboardingModalProps,
} from './OnboardingModal';
export type {
  AuthGroup,
  AuthMe,
  AuthTeacher,
  AuthTeacherGroup,
  UserRole,
} from './types';
