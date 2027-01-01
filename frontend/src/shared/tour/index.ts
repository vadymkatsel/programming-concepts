export {
  computePopoverPosition,
  findTourTargetElement,
  type PopoverPosition,
  type RectLike,
  type ResolvedTourPlacement,
  resolveAvailableSteps,
  type SizeLike,
} from './engine';
export { SpotlightOverlay, type SpotlightOverlayProps, type SpotlightStep } from './SpotlightOverlay';
export { getSeenTours, isTourSeen, markTourSeen, resetTourSeen } from './storage';
export {
  TourProvider,
  type TourProviderProps,
  useAutoTour,
  useTour,
} from './TourContext';
export {
  WelcomeCurtain,
  type WelcomeCurtainProps,
} from './WelcomeCurtain';
export type {
  TourContextValue,
  TourDefinition,
  TourPlacement,
  TourStartOptions,
  TourStep,
} from './types';
