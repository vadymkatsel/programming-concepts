import * as Dialog from '@radix-ui/react-dialog';
import {
  ArrowRight,
  Bug,
  ChevronLeft,
  ChevronRight,
  ChevronsLeftRight,
  Maximize2,
  X,
} from 'lucide-react';
import {
  Fragment,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { Link } from 'react-router-dom';
import { cn } from '@/shared/lib/cn';
import styles from './VersionMuseum.module.css';

type EraGlow = 'teal' | 'slate' | 'amber' | 'orange';
type ViewMode = 'compare' | 'preview';

interface MuseumPhoto {
  file: string;
  label: string;
}

interface MuseumVersion {
  id: string;
  shortLabel: string;
  title: string;
  tags: readonly string[];
  glow: EraGlow;
  summary: ReactNode;
  quest?: {
    label: string;
    text: string;
  };
  photos: readonly MuseumPhoto[];
  current?: boolean;
}

interface FlattenedPhoto {
  versionId: string;
  versionTitle: string;
  tags: readonly string[];
  file: string;
  label: string;
  url: string;
}

const MIN_SPLIT = 1;
const MAX_SPLIT = 99;

function clampSplit(value: number): number {
  return Math.min(MAX_SPLIT, Math.max(MIN_SPLIT, value));
}

function LogoMark() {
  return (
    <span className="inline-flex items-center rounded-[5px] border border-border-glass bg-bg-panel-solid px-1.5 py-0.5 align-baseline font-mono text-[11px] leading-none font-bold tracking-tight text-accent">
      {'[>]'}
    </span>
  );
}

const VERSIONS: readonly MuseumVersion[] = [
  {
    id: 'v0',
    shortLabel: 'Чернетка',
    title: 'Розробницький прототип',
    tags: ['Quarto'],
    glow: 'teal',
    summary:
      'Дефолтний Quarto, кислотний бірюзовий градієнт і кнопка з ракетою. Ним так ніхто й не скористався — це була суто розробницька проба, але саме з неї все почалося.',
    photos: [{ file: 'v0-home.webp', label: 'Головна' }],
  },
  {
    id: 'v0.5',
    shortLabel: 'Перший реліз',
    title: 'Темна тема та лого',
    tags: ['Quarto', 'Custom CSS'],
    glow: 'slate',
    summary: (
      <>
        Перший живий реліз із темною темою, оранжевим лого <LogoMark /> та візитівкою «Python
        Journey» без зайвих надмірностей. Практики вже отримали бічну навігацію й зміст праворуч.
      </>
    ),
    quest: {
      label: 'Мініквест',
      text: 'Перший Bug Hunter стався ще тут. Знайди в коді один баг і одну одруківку.',
    },
    photos: [
      { file: 'v1-home.webp', label: 'Головна' },
      { file: 'v1-lesson.webp', label: 'Практика' },
    ],
  },
  {
    id: 'v1',
    shortLabel: 'Мультикурс',
    title: 'Кілька курсів на одному хабі',
    tags: ['Quarto', '3 курси'],
    glow: 'amber',
    summary:
      'Спільна головна сторінка обʼєднала спершу Math і BE, а згодом і EBD. Сітчастий темний фон, окремі картки курсів зі статусами та перемикання напрямів прямо з навбару.',
    photos: [
      { file: 'v2-home.webp', label: 'Головна' },
      { file: 'v2-lesson.webp', label: 'Практика' },
    ],
  },
  {
    id: 'v2',
    shortLabel: 'Реліз 2.0',
    title: 'IDE-редизайн на Quarto',
    tags: ['Quarto', 'Pyodide', 'GitHub API'],
    glow: 'amber',
    summary:
      'Самописний CSS переріс у дизайн, натхненний інтерфейсами для роботи з Python: додався живий Update log, термінал із фактами, пошук і запуск коду в браузері. Останній реліз перед стелею Quarto.',
    photos: [
      { file: 'v3-home.webp', label: 'Головна' },
      { file: 'v3-lesson.webp', label: 'Практика' },
    ],
  },
  {
    id: 'v3',
    shortLabel: 'Новий рушій',
    title: 'Переїзд на React',
    tags: ['React 19', 'FastAPI', 'Supabase'],
    glow: 'orange',
    summary:
      'Коли виникла потреба перенести захисти з Google-таблиць у повноцінний інтерфейс, проєкт перейшов на React, FastAPI та Supabase: гнучка архітектура без обмежень Quarto, власна черга захистів і простір для майбутніх сервісів.',
    photos: [
      { file: 'v4-home.webp', label: 'Головна' },
      { file: 'v4-lesson.webp', label: 'Практика' },
    ],
    current: true,
  },
];

const CURRENT_VERSION = VERSIONS[VERSIONS.length - 1];

function getPhotoUrl(file: string): string {
  return `${import.meta.env.BASE_URL}museum/${file}`;
}

const ALL_PHOTOS: readonly FlattenedPhoto[] = VERSIONS.flatMap((version) =>
  version.photos.map((photo) => ({
    versionId: version.id,
    versionTitle: version.title,
    tags: version.tags,
    file: photo.file,
    label: photo.label,
    url: getPhotoUrl(photo.file),
  })),
);

function getPhotoGlobalIndex(versionId: string, file: string): number {
  return ALL_PHOTOS.findIndex((item) => item.versionId === versionId && item.file === file);
}

function getMatchingCurrentPhoto(targetLabel: string): MuseumPhoto {
  return (
    CURRENT_VERSION.photos.find((photo) => photo.label === targetLabel) ?? CURRENT_VERSION.photos[0]
  );
}

export function VersionMuseum() {
  const [activeEraIndex, setActiveEraIndex] = useState(0);
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [mode, setMode] = useState<ViewMode>('preview');
  const [split, setSplit] = useState(50);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [scrubProgress, setScrubProgress] = useState<number | null>(null);

  const timelineRef = useRef<HTMLElement>(null);
  const scrubbingRef = useRef(false);
  const compareRef = useRef<HTMLDivElement>(null);
  const sliderHandleRef = useRef<HTMLButtonElement>(null);
  const draggingRef = useRef(false);

  const activeVersion = VERSIONS[activeEraIndex] ?? VERSIONS[0];
  const photos = activeVersion.photos;
  const safePhotoIdx = activePhotoIdx < photos.length ? activePhotoIdx : 0;
  const activePhoto = photos[safePhotoIdx] ?? photos[0];
  const currentComparePhoto = getMatchingCurrentPhoto(activePhoto.label);

  const canCompare = !activeVersion.current;
  const isComparing = canCompare && mode === 'compare';

  const totalPhotos = ALL_PHOTOS.length;
  const lightboxPhoto = lightboxIndex !== null ? ALL_PHOTOS[lightboxIndex] : null;
  const snappedProgress = VERSIONS.length > 1 ? activeEraIndex / (VERSIONS.length - 1) : 0;
  const progressScale = scrubProgress ?? snappedProgress;

  const addressLabel = isComparing
    ? `${activeVersion.id} → ${CURRENT_VERSION.id} / ${activePhoto.label}`
    : `${activeVersion.id}.programming-concepts`;

  const selectEra = useCallback((index: number) => {
    setActiveEraIndex(index);
    setActivePhotoIdx(0);
  }, []);

  const updateEraFromClientX = useCallback((clientX: number) => {
    const rect = timelineRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    const trackLeft = rect.left + rect.width * 0.1;
    const trackWidth = rect.width * 0.8;
    const rawRatio = (clientX - trackLeft) / trackWidth;
    const clampedRatio = Math.min(1, Math.max(0, rawRatio));
    setScrubProgress(clampedRatio);
    const nextIndex = Math.round(clampedRatio * (VERSIONS.length - 1));
    setActiveEraIndex((prev) => {
      if (prev === nextIndex) return prev;
      setActivePhotoIdx(0);
      return nextIndex;
    });
  }, []);

  const handleTimelinePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      scrubbingRef.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      updateEraFromClientX(event.clientX);
    },
    [updateEraFromClientX],
  );

  const handleTimelinePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (!scrubbingRef.current) return;
      updateEraFromClientX(event.clientX);
    },
    [updateEraFromClientX],
  );

  const handleTimelinePointerEnd = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (!scrubbingRef.current) return;
    scrubbingRef.current = false;
    setScrubProgress(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }, []);

  const goPrevEra = useCallback(() => {
    setActiveEraIndex((prev) => {
      if (prev <= 0) return prev;
      setActivePhotoIdx(0);
      return prev - 1;
    });
  }, []);

  const goNextEra = useCallback(() => {
    setActiveEraIndex((prev) => {
      if (prev >= VERSIONS.length - 1) return prev;
      setActivePhotoIdx(0);
      return prev + 1;
    });
  }, []);

  const openLightboxForPhoto = useCallback((versionId: string, file: string) => {
    const idx = getPhotoGlobalIndex(versionId, file);
    if (idx >= 0) {
      setLightboxIndex(idx);
    }
  }, []);

  const goPrevPhoto = useCallback(() => {
    setLightboxIndex((prev) => {
      if (prev === null) return null;
      return (prev - 1 + totalPhotos) % totalPhotos;
    });
  }, [totalPhotos]);

  const goNextPhoto = useCallback(() => {
    setLightboxIndex((prev) => {
      if (prev === null) return null;
      return (prev + 1) % totalPhotos;
    });
  }, [totalPhotos]);

  const updateSplitFromClientX = useCallback((clientX: number) => {
    const rect = compareRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplit(clampSplit(pct));
  }, []);

  const handleComparePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      draggingRef.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      updateSplitFromClientX(event.clientX);
      if (event.target === sliderHandleRef.current) {
        sliderHandleRef.current?.focus({ preventScroll: true });
      }
    },
    [updateSplitFromClientX],
  );

  const handleComparePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!draggingRef.current) return;
      updateSplitFromClientX(event.clientX);
    },
    [updateSplitFromClientX],
  );

  const handleComparePointerUp = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }, []);

  const handleSliderKeyDown = useCallback((event: ReactKeyboardEvent<HTMLButtonElement>) => {
    const step = event.shiftKey ? 15 : 5;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setSplit((prev) => clampSplit(prev - step));
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      setSplit((prev) => clampSplit(prev + step));
    } else if (event.key === 'Home') {
      event.preventDefault();
      setSplit(MIN_SPLIT);
    } else if (event.key === 'End') {
      event.preventDefault();
      setSplit(MAX_SPLIT);
    }
  }, []);

  const isLightboxOpen = lightboxIndex !== null;

  useEffect(() => {
    if (!isLightboxOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        goPrevPhoto();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        goNextPhoto();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isLightboxOpen, goPrevPhoto, goNextPhoto]);

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {/* A. Interactive Scrubbable Horizontal Era Timeline */}
      <nav
        ref={timelineRef}
        aria-label="Шкала версій платформи"
        onPointerDown={handleTimelinePointerDown}
        onPointerMove={handleTimelinePointerMove}
        onPointerUp={handleTimelinePointerEnd}
        onPointerCancel={handleTimelinePointerEnd}
        onLostPointerCapture={handleTimelinePointerEnd}
        className={cn(
          styles.timelineScrub,
          scrubProgress !== null && styles.timelineScrubbing,
          'relative',
        )}
      >
        <div className={styles.timelineTrack} aria-hidden="true">
          <div
            className={cn(
              styles.timelineProgress,
              scrubProgress !== null && styles.timelineProgressScrubbing,
            )}
            style={{ transform: `scaleX(${progressScale})` }}
          />
        </div>

        <ol className="m-0 grid list-none grid-cols-5 p-0">
          {VERSIONS.map((version, index) => {
            const isActive = index === activeEraIndex;
            const isPassed = index < activeEraIndex;
            return (
              <li key={version.id} className="flex min-w-0 flex-col items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => selectEra(index)}
                  aria-pressed={isActive}
                  aria-label={`${version.id} — ${version.title}`}
                  className={cn(
                    styles.eraPill,
                    isActive && styles.eraPillActive,
                    isPassed && styles.eraPillPassed,
                  )}
                >
                  {version.id}
                </button>
                <span
                  className={cn(
                    'hidden truncate font-sans text-[11px] leading-tight transition-colors sm:block',
                    isActive ? 'font-medium text-text-main' : 'text-text-dim',
                  )}
                >
                  {version.shortLabel}
                </span>
              </li>
            );
          })}
        </ol>
      </nav>

      {/* B. Museum Stage with Clipped Adaptive Ambient Glow */}
      <div className={styles.stageShell}>
        <div className={styles.ambientGlow} data-glow={activeVersion.glow} aria-hidden="true" />

        <div className="relative z-10 grid min-w-0 grid-cols-1 items-center gap-6 p-4 sm:p-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
          {/* Left Column: Exhibit Placard */}
          <div
            key={`placard-${activeVersion.id}`}
            className={cn(styles.placardEnter, 'flex min-w-0 flex-col gap-3.5')}
          >
            <div className="flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="font-mono text-2xl leading-none font-semibold tracking-[-0.02em] text-accent tabular-nums">
                  {activeVersion.id}
                </span>
                {activeVersion.current && (
                  <span className="inline-flex h-5 items-center rounded-[6px] border border-accent-border bg-accent-soft px-2 font-mono text-[10.5px] font-medium text-accent">
                    Зараз
                  </span>
                )}
              </div>

              <h3 className="m-0 font-sans text-lg leading-snug font-semibold tracking-[-0.01em] text-text-main">
                {activeVersion.title}
              </h3>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] text-text-dim">
                {activeVersion.tags.map((tag, tagIndex) => (
                  <Fragment key={tag}>
                    {tagIndex > 0 && (
                      <span className="h-2.5 w-px bg-border-glass" aria-hidden="true" />
                    )}
                    <span>{tag}</span>
                  </Fragment>
                ))}
              </div>
            </div>

            <p className="m-0 font-sans text-[13.5px] leading-[1.68] text-text-muted">
              {activeVersion.summary}
            </p>

            {activeVersion.quest && (
              <div className="flex items-start gap-2.5 rounded-[8px] border border-accent-border/45 bg-accent-soft/45 px-3 py-2">
                <Bug
                  size={14}
                  strokeWidth={1.75}
                  className="mt-0.5 shrink-0 text-accent"
                  aria-hidden="true"
                />
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="font-mono text-[10.5px] font-semibold tracking-wide text-accent uppercase">
                    {activeVersion.quest.label}
                  </span>
                  <span className="font-sans text-xs leading-relaxed text-text-main">
                    {activeVersion.quest.text}
                  </span>
                </div>
              </div>
            )}

            {activeVersion.current && (
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-0.5">
                <Link
                  to="/"
                  className="inline-flex items-center gap-1.5 font-sans text-[13px] font-medium text-accent no-underline transition-opacity hover:opacity-80"
                >
                  <span>На головну</span>
                  <ArrowRight size={14} strokeWidth={1.75} />
                </Link>
                <Link
                  to="/courses/be"
                  className="inline-flex items-center gap-1.5 font-sans text-[13px] font-medium text-text-main no-underline transition-colors hover:text-accent"
                >
                  <span>Відкрити курс</span>
                  <ArrowRight size={14} strokeWidth={1.75} />
                </Link>
              </div>
            )}

            {/* Compact Museum Stepper */}
            <div className="flex items-center gap-2 border-t border-border-subtle pt-3.5">
              <button
                type="button"
                onClick={goPrevEra}
                disabled={activeEraIndex === 0}
                aria-label="Попередня версія"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] border border-border-glass bg-bg-panel-solid text-text-muted transition-colors hover:border-border-glass-hover hover:text-text-main disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:border-border-glass disabled:hover:text-text-muted"
              >
                <ChevronLeft size={14} strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={goNextEra}
                disabled={activeEraIndex === VERSIONS.length - 1}
                aria-label="Наступна версія"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] border border-border-glass bg-bg-panel-solid text-text-muted transition-colors hover:border-border-glass-hover hover:text-text-main disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:border-border-glass disabled:hover:text-text-muted"
              >
                <ChevronRight size={14} strokeWidth={1.75} />
              </button>
              <span className="ml-1 font-mono text-[11px] text-text-dim tabular-nums">
                {activeEraIndex + 1} / {VERSIONS.length}
              </span>
            </div>
          </div>

          {/* Right Column: Browser-Chrome Frame + Compare Slider / Single Preview */}
          <div className="flex min-w-0 flex-col gap-2.5">
            <div className="rounded-[10px] border border-border-glass bg-bg-panel-solid">
              {/* Slim 30px browser-chrome bar with ONE expand button */}
              <div className="flex h-[30px] items-center justify-between gap-2 rounded-t-[9px] border-b border-border-glass bg-bg-panel-solid px-2.5 sm:px-3">
                <div className="flex shrink-0 items-center gap-1.5" aria-hidden="true">
                  <span className="h-2 w-2 rounded-full bg-border-glass-hover" />
                  <span className="h-2 w-2 rounded-full bg-border-glass-hover" />
                  <span className="h-2 w-2 rounded-full bg-border-glass-hover" />
                </div>

                <span className="min-w-0 truncate font-mono text-[11px] text-text-dim tabular-nums">
                  {addressLabel}
                </span>

                <button
                  type="button"
                  onClick={() => openLightboxForPhoto(activeVersion.id, activePhoto.file)}
                  aria-label="Відкрити знімок у повному розмірі"
                  title="Відкрити у повному розмірі"
                  className="flex h-[22px] w-[22px] shrink-0 cursor-pointer items-center justify-center rounded-[5px] border border-transparent bg-transparent text-text-muted transition-colors hover:border-border-glass hover:bg-bg-surface-hover hover:text-accent"
                >
                  <Maximize2 size={12.5} strokeWidth={1.75} />
                </button>
              </div>

              {/* 16:10 Viewport */}
              {isComparing ? (
                <div
                  ref={compareRef}
                  className={styles.compareCanvas}
                  onPointerDown={handleComparePointerDown}
                  onPointerMove={handleComparePointerMove}
                  onPointerUp={handleComparePointerUp}
                  onPointerCancel={handleComparePointerUp}
                  onLostPointerCapture={handleComparePointerUp}
                >
                  {/* Clipped image viewport so drag handle never slices at 1% / 99% */}
                  <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-b-[9px]">
                    {/* Base right layer: current version */}
                    <img
                      src={getPhotoUrl(currentComparePhoto.file)}
                      alt={`Знімок екрана ${CURRENT_VERSION.id} (${CURRENT_VERSION.title}) — ${currentComparePhoto.label}`}
                      width={1440}
                      height={900}
                      draggable={false}
                      className="pointer-events-none absolute inset-0 h-full w-full select-none object-cover object-top"
                    />

                    {/* Clipped left layer: archive era */}
                    <div
                      className="pointer-events-none absolute inset-0"
                      style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}
                    >
                      <img
                        key={`compare-${activeVersion.id}-${activePhoto.file}`}
                        src={getPhotoUrl(activePhoto.file)}
                        alt={`Знімок екрана ${activeVersion.id} (${activeVersion.title}) — ${activePhoto.label}`}
                        width={1440}
                        height={900}
                        draggable={false}
                        className={cn(
                          styles.compareFade,
                          'pointer-events-none h-full w-full select-none object-cover object-top',
                        )}
                      />
                    </div>

                    {/* Subtle corner era badges */}
                    <span
                      className={cn(styles.cornerBadge, 'left-2.5 text-text-main')}
                      style={{ opacity: split < 18 ? 0 : 1 }}
                      aria-hidden="true"
                    >
                      {activeVersion.id}
                    </span>
                    <span
                      className={cn(styles.cornerBadge, 'right-2.5 text-accent')}
                      style={{ opacity: split > 82 ? 0 : 1 }}
                      aria-hidden="true"
                    >
                      {CURRENT_VERSION.id}
                    </span>
                  </div>

                  {/* Vertical divider line + tactile drag handle */}
                  <div
                    className={styles.compareDivider}
                    style={{ left: `${split}%` }}
                    aria-hidden="true"
                  />
                  <button
                    ref={sliderHandleRef}
                    type="button"
                    role="slider"
                    tabIndex={0}
                    aria-label="Порівняння версій"
                    aria-valuemin={MIN_SPLIT}
                    aria-valuemax={MAX_SPLIT}
                    aria-valuenow={Math.round(split)}
                    aria-valuetext={`${activeVersion.id} проти ${CURRENT_VERSION.id} (${Math.round(split)}%)`}
                    onKeyDown={handleSliderKeyDown}
                    className={styles.compareHandle}
                    style={{ left: `${split}%` }}
                  >
                    <ChevronsLeftRight
                      size={13}
                      strokeWidth={1.75}
                      className="pointer-events-none"
                    />
                  </button>
                </div>
              ) : (
                <div className="relative aspect-[16/10] w-full overflow-hidden rounded-b-[9px] bg-code-bg">
                  <img
                    key={`preview-${activeVersion.id}-${activePhoto.file}`}
                    src={getPhotoUrl(activePhoto.file)}
                    alt={`Знімок екрана ${activeVersion.id} (${activeVersion.title}) — ${activePhoto.label}`}
                    width={1440}
                    height={900}
                    draggable={false}
                    className={cn(
                      styles.frameEnter,
                      'block h-full w-full select-none object-cover object-top',
                    )}
                  />
                </div>
              )}
            </div>

            {/* Single-row compact control bar below the browser frame */}
            <div className="flex min-h-[28px] flex-wrap items-center justify-between gap-2 px-0.5">
              {canCompare ? (
                <fieldset
                  aria-label="Режим перегляду"
                  className="m-0 inline-flex min-w-0 items-center gap-0.5 rounded-[7px] border border-border-glass bg-bg-panel-solid p-0.5"
                >
                  <button
                    type="button"
                    onClick={() => setMode('preview')}
                    aria-pressed={mode === 'preview'}
                    className={cn(
                      'inline-flex h-6 cursor-pointer items-center rounded-[5px] border-0 px-2.5 font-sans text-xs transition-colors',
                      mode === 'preview'
                        ? 'bg-accent-soft font-medium text-accent'
                        : 'bg-transparent text-text-muted hover:text-text-main',
                    )}
                  >
                    Огляд
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('compare')}
                    aria-pressed={mode === 'compare'}
                    className={cn(
                      'inline-flex h-6 cursor-pointer items-center rounded-[5px] border-0 px-2.5 font-sans text-xs transition-colors',
                      mode === 'compare'
                        ? 'bg-accent-soft font-medium text-accent'
                        : 'bg-transparent text-text-muted hover:text-text-main',
                    )}
                  >
                    Порівняти
                  </button>
                </fieldset>
              ) : (
                <span className="font-mono text-[11px] text-text-dim">Поточний інтерфейс</span>
              )}

              {photos.length > 1 ? (
                <div className="flex items-center gap-1">
                  {photos.map((photo, idx) => {
                    const isSelected = idx === safePhotoIdx;
                    return (
                      <button
                        key={photo.file}
                        type="button"
                        onClick={() => setActivePhotoIdx(idx)}
                        aria-pressed={isSelected}
                        className={cn(
                          'inline-flex h-6 cursor-pointer items-center rounded-[6px] border px-2.5 font-sans text-xs transition-colors',
                          isSelected
                            ? 'border-accent-border bg-accent-soft font-medium text-accent'
                            : 'border-transparent bg-transparent text-text-muted hover:bg-bg-surface-hover hover:text-text-main',
                        )}
                      >
                        {photo.label}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <span className="font-sans text-xs text-text-dim">{activePhoto.label}</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* C. Full-screen Radix Dialog Lightbox (wraps across all 9 photos) */}
      <Dialog.Root
        open={lightboxIndex !== null}
        onOpenChange={(open) => {
          if (!open) setLightboxIndex(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay
            className={cn(
              styles.lightboxOverlay,
              'fixed inset-0 z-50 bg-black/75 backdrop-blur-[4px]',
            )}
          />
          <Dialog.Content
            className={cn(
              styles.lightboxContent,
              'fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100vh-24px)] w-[calc(100vw-24px)] max-w-5xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[12px] border border-border-glass bg-bg-panel-solid text-text-main outline-none',
            )}
          >
            {lightboxPhoto && lightboxIndex !== null && (
              <>
                {/* Top slim header */}
                <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border-glass px-4 py-2.5 sm:px-5">
                  <div className="min-w-0">
                    <Dialog.Title className="m-0 flex min-w-0 items-center gap-2 font-sans text-sm font-semibold text-text-main">
                      <span className="shrink-0 font-mono text-xs text-accent">
                        {lightboxPhoto.versionId}
                      </span>
                      <span className="h-3 w-px shrink-0 bg-border-glass" aria-hidden="true" />
                      <span className="truncate">
                        {lightboxPhoto.versionTitle} — {lightboxPhoto.label}
                      </span>
                    </Dialog.Title>
                    <Dialog.Description className="m-0 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] text-text-dim">
                      {lightboxPhoto.tags.map((tag, tagIndex) => (
                        <Fragment key={tag}>
                          {tagIndex > 0 && (
                            <span className="h-2.5 w-px bg-border-glass" aria-hidden="true" />
                          )}
                          <span>{tag}</span>
                        </Fragment>
                      ))}
                    </Dialog.Description>
                  </div>

                  <Dialog.Close asChild>
                    <button
                      type="button"
                      aria-label="Закрити перегляд"
                      className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border border-transparent bg-transparent text-text-muted transition-colors hover:border-border-glass hover:bg-bg-surface-hover hover:text-text-main"
                    >
                      <X size={15} strokeWidth={1.75} />
                    </button>
                  </Dialog.Close>
                </div>

                {/* Image viewport */}
                <div className="flex min-h-0 flex-1 items-center justify-center bg-code-bg p-2 sm:p-4">
                  <img
                    src={lightboxPhoto.url}
                    alt={`Знімок екрана ${lightboxPhoto.versionId} (${lightboxPhoto.versionTitle}) — ${lightboxPhoto.label}`}
                    className="max-h-[72vh] w-full rounded-[6px] object-contain"
                  />
                </div>

                {/* Bottom navigation bar */}
                <div className="flex shrink-0 items-center justify-between gap-3 border-t border-border-glass px-4 py-2 sm:px-5">
                  <span className="font-mono text-xs text-text-muted tabular-nums">
                    {lightboxIndex + 1} / {totalPhotos}
                  </span>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={goPrevPhoto}
                      aria-label="Попередній знімок"
                      className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[6px] border border-border-glass bg-bg-surface text-text-muted transition-colors hover:border-border-glass-hover hover:bg-bg-surface-hover hover:text-text-main"
                    >
                      <ChevronLeft size={16} strokeWidth={1.75} />
                    </button>
                    <button
                      type="button"
                      onClick={goNextPhoto}
                      aria-label="Наступний знімок"
                      className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[6px] border border-border-glass bg-bg-surface text-text-muted transition-colors hover:border-border-glass-hover hover:bg-bg-surface-hover hover:text-text-main"
                    >
                      <ChevronRight size={16} strokeWidth={1.75} />
                    </button>
                  </div>
                </div>
              </>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
