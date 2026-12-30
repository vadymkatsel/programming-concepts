export type TourPlacement = 'top' | 'bottom' | 'left' | 'right' | 'auto';

export interface TourStep<TCtx = unknown> {
  id: string;
  target: string;
  title: string;
  body: string;
  placement?: TourPlacement;
  padding?: number;
  when?: (ctx: TCtx) => boolean;
}

export interface TourDefinition<TCtx = unknown> {
  id: string;
  version: number;
  label: string;
  when?: (ctx: TCtx) => boolean;
  steps: readonly TourStep<TCtx>[];
}

export interface TourStartOptions {
  force?: boolean;
  allowMobileFallback?: boolean;
}

export interface TourContextValue {
  activeTourId: string | null;
  startTour: (tourId: string, options?: TourStartOptions) => void;
  stopTour: (markSeen?: boolean) => void;
}
