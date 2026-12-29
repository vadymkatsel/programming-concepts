import { python } from '@codemirror/lang-python';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';
import CodeMirror, { keymap, Prec } from '@uiw/react-codemirror';
import { Loader2, Play, RotateCcw, Square } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CodeBlock } from './CodeBlock';
import { useIsPrinting } from './printMode';
import { useIsDarkTheme } from './useIsDarkTheme';

const EXECUTION_TIMEOUT_MS = 15_000;

interface WorkerStatusMessage {
  type: 'status';
  id: number;
  status: 'loading-runtime' | 'loading-packages' | 'running';
}

interface WorkerResultMessage {
  type: 'result';
  id: number;
  stdout: string;
  stderr: string;
  images: string[];
  durationMs: number;
}

type WorkerMessage = WorkerStatusMessage | WorkerResultMessage;

type ActiveStatus = 'loading-runtime' | 'loading-packages' | 'running';
type CellStatus = 'idle' | 'queued' | ActiveStatus;

interface RunResult {
  stdout: string;
  stderr: string;
  images: string[];
  durationMs: number;
}

interface QueuedJob {
  runId: number;
  code: string;
  stdinLines: string[];
  onStatus: ((status: CellStatus) => void) | null;
  onDone: ((result: RunResult) => void) | null;
}

let sharedWorker: Worker | null = null;
let nextRunId = 1;
let activeJob: QueuedJob | null = null;
let activeJobTimer: number | null = null;
let detachActiveListeners: (() => void) | null = null;
const jobQueue: QueuedJob[] = [];

function getOrCreateWorker(): Worker {
  if (!sharedWorker) {
    sharedWorker = new Worker(new URL('./pyodide.worker.ts', import.meta.url), {
      type: 'module',
    });
  }
  return sharedWorker;
}

function clearActiveJobTimer(): void {
  if (activeJobTimer !== null) {
    window.clearTimeout(activeJobTimer);
    activeJobTimer = null;
  }
}

function resetSharedWorker(): void {
  if (sharedWorker) {
    sharedWorker.terminate();
    sharedWorker = null;
  }
}

function finishActiveJob(result: RunResult, resetWorker = false): void {
  const finished = activeJob;
  clearActiveJobTimer();
  detachActiveListeners?.();
  detachActiveListeners = null;
  activeJob = null;
  if (resetWorker) {
    resetSharedWorker();
  }
  finished?.onDone?.(result);
  pumpPyodideQueue();
}

function pumpPyodideQueue(): void {
  if (activeJob || jobQueue.length === 0) return;

  const job = jobQueue.shift();
  if (!job) return;
  activeJob = job;

  const isFreshWorker = sharedWorker === null;
  job.onStatus?.(isFreshWorker ? 'loading-runtime' : 'running');

  const worker = getOrCreateWorker();

  const onMessage = (event: MessageEvent<WorkerMessage>) => {
    const msg = event.data;
    if (!msg || msg.id !== job.runId || activeJob?.runId !== job.runId) return;

    if (msg.type === 'status') {
      job.onStatus?.(msg.status);
      if (msg.status === 'running') {
        clearActiveJobTimer();
        activeJobTimer = window.setTimeout(() => {
          if (activeJob?.runId !== job.runId) return;
          finishActiveJob(
            {
              stdout: '',
              stderr: `Код виконувався довше ${EXECUTION_TIMEOUT_MS / 1000} секунд і був автоматично зупинений. Перевірте, чи немає в програмі нескінченного циклу.`,
              images: [],
              durationMs: EXECUTION_TIMEOUT_MS,
            },
            true,
          );
        }, EXECUTION_TIMEOUT_MS);
      }
      return;
    }

    finishActiveJob({
      stdout: msg.stdout,
      stderr: msg.stderr,
      images: msg.images,
      durationMs: msg.durationMs,
    });
  };

  const onError = (err: ErrorEvent) => {
    if (activeJob?.runId !== job.runId) return;
    finishActiveJob(
      {
        stdout: '',
        stderr: err.message || 'Не вдалося виконати код. Спробуйте запустити клітинку ще раз.',
        images: [],
        durationMs: 0,
      },
      true,
    );
  };

  detachActiveListeners = () => {
    worker.removeEventListener('message', onMessage);
    worker.removeEventListener('error', onError);
  };

  worker.addEventListener('message', onMessage);
  worker.addEventListener('error', onError);
  worker.postMessage({
    type: 'run',
    id: job.runId,
    code: job.code,
    stdinLines: job.stdinLines,
  });
}

function enqueuePyodideJob(job: QueuedJob): void {
  if (activeJob) {
    job.onStatus?.('queued');
  }
  jobQueue.push(job);
  pumpPyodideQueue();
}

function cancelPyodideJob(runId: number, options?: { terminateIfActive?: boolean }): void {
  const queueIdx = jobQueue.findIndex((item) => item.runId === runId);
  if (queueIdx !== -1) {
    jobQueue.splice(queueIdx, 1);
    return;
  }

  if (activeJob?.runId !== runId) return;

  if (options?.terminateIfActive) {
    finishActiveJob(
      {
        stdout: '',
        stderr: 'Виконання коду зупинено.',
        images: [],
        durationMs: 0,
      },
      true,
    );
    return;
  }

  // Unmount cleanup: detach callbacks so no state updates hit an unmounted cell.
  activeJob.onStatus = null;
  activeJob.onDone = null;
}

// UX-02: Unified GitHub Dark / Light CodeMirror themes matching Shiki github-dark-default / github-light-default
const githubDarkEditorTheme = EditorView.theme(
  {
    '&': {
      backgroundColor: 'transparent',
      color: '#e6edf3',
    },
    '.cm-content': {
      caretColor: 'var(--accent-color)',
    },
    '.cm-cursor, .cm-dropCursor': {
      borderLeftColor: 'var(--accent-color)',
    },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection':
      {
        backgroundColor: 'rgba(56, 139, 253, 0.28)',
      },
    '.cm-activeLine': {
      backgroundColor: 'rgba(255, 255, 255, 0.035)',
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'rgba(255, 255, 255, 0.035)',
      color: '#e6edf3',
    },
    '.cm-gutters': {
      backgroundColor: 'transparent',
      color: '#8b949e',
      borderRight: '1px solid var(--border-glass)',
    },
    '.cm-matchingBracket, .cm-nonmatchingBracket': {
      backgroundColor: 'rgba(121, 192, 255, 0.18)',
      outline: '1px solid rgba(121, 192, 255, 0.45)',
    },
  },
  { dark: true },
);

const githubDarkHighlight = HighlightStyle.define([
  {
    tag: [
      t.keyword,
      t.controlKeyword,
      t.operatorKeyword,
      t.definitionKeyword,
      t.moduleKeyword,
      t.modifier,
    ],
    color: '#ff7b72',
  },
  {
    tag: [
      t.number,
      t.bool,
      t.null,
      t.atom,
      t.operator,
      t.self,
      t.standard(t.variableName),
      t.special(t.variableName),
      t.constant(t.variableName),
      t.propertyName,
    ],
    color: '#79c0ff',
  },
  {
    tag: [t.string, t.special(t.string), t.regexp, t.escape],
    color: '#a5d6ff',
  },
  {
    tag: [
      t.function(t.variableName),
      t.function(t.propertyName),
      t.definition(t.function(t.variableName)),
    ],
    color: '#d2a8ff',
  },
  {
    tag: [t.className, t.typeName, t.definition(t.className)],
    color: '#ffa657',
  },
  {
    tag: [t.comment, t.lineComment, t.blockComment, t.docComment],
    color: '#8b949e',
    fontStyle: 'italic',
  },
  {
    tag: [t.variableName, t.punctuation, t.bracket, t.separator],
    color: '#e6edf3',
  },
]);

const githubLightEditorTheme = EditorView.theme(
  {
    '&': {
      backgroundColor: 'transparent',
      color: '#1f2328',
    },
    '.cm-content': {
      caretColor: 'var(--accent-color)',
    },
    '.cm-cursor, .cm-dropCursor': {
      borderLeftColor: 'var(--accent-color)',
    },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection':
      {
        backgroundColor: 'rgba(9, 105, 218, 0.16)',
      },
    '.cm-activeLine': {
      backgroundColor: 'rgba(65, 60, 58, 0.04)',
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'rgba(65, 60, 58, 0.04)',
      color: '#1f2328',
    },
    '.cm-gutters': {
      backgroundColor: 'transparent',
      color: '#6e7781',
      borderRight: '1px solid var(--border-glass)',
    },
    '.cm-matchingBracket, .cm-nonmatchingBracket': {
      backgroundColor: 'rgba(5, 80, 174, 0.12)',
      outline: '1px solid rgba(5, 80, 174, 0.35)',
    },
  },
  { dark: false },
);

const githubLightHighlight = HighlightStyle.define([
  {
    tag: [
      t.keyword,
      t.controlKeyword,
      t.operatorKeyword,
      t.definitionKeyword,
      t.moduleKeyword,
      t.modifier,
    ],
    color: '#cf222e',
  },
  {
    tag: [
      t.number,
      t.bool,
      t.null,
      t.atom,
      t.operator,
      t.self,
      t.standard(t.variableName),
      t.special(t.variableName),
      t.constant(t.variableName),
      t.propertyName,
    ],
    color: '#0550ae',
  },
  {
    tag: [t.string, t.special(t.string), t.regexp, t.escape],
    color: '#0a3069',
  },
  {
    tag: [
      t.function(t.variableName),
      t.function(t.propertyName),
      t.definition(t.function(t.variableName)),
    ],
    color: '#8250df',
  },
  {
    tag: [t.className, t.typeName, t.definition(t.className)],
    color: '#953800',
  },
  {
    tag: [t.comment, t.lineComment, t.blockComment, t.docComment],
    color: '#6e7781',
    fontStyle: 'italic',
  },
  {
    tag: [t.variableName, t.punctuation, t.bracket, t.separator],
    color: '#1f2328',
  },
]);

const githubDarkTheme = [githubDarkEditorTheme, syntaxHighlighting(githubDarkHighlight)];
const githubLightTheme = [githubLightEditorTheme, syntaxHighlighting(githubLightHighlight)];

export interface PyodideCellProps {
  initialCode: string;
  autoRun?: boolean;
}

export function PyodideCell({ initialCode, autoRun = false }: PyodideCellProps) {
  const cleanInitial = initialCode.replace(/^\n+|\n+$/g, '');
  const [code, setCode] = useState(cleanInitial);
  const [stdinText, setStdinText] = useState('');
  const [status, setStatus] = useState<CellStatus>('idle');
  const [result, setResult] = useState<RunResult | null>(null);
  const isDark = useIsDarkTheme();
  const isPrinting = useIsPrinting();

  const containerRef = useRef<HTMLDivElement | null>(null);
  const hasAutoRunRef = useRef(false);
  const codeRef = useRef(code);
  codeRef.current = code;
  const stdinRef = useRef(stdinText);
  stdinRef.current = stdinText;
  const statusRef = useRef(status);
  statusRef.current = status;
  const activeRunIdRef = useRef<number | null>(null);

  const usesInput = /\binput\s*\(/.test(code);

  const handleStop = () => {
    const runId = activeRunIdRef.current;
    activeRunIdRef.current = null;
    if (runId !== null) {
      cancelPyodideJob(runId, { terminateIfActive: true });
    }
    setStatus('idle');
    setResult({
      stdout: '',
      stderr: 'Виконання коду зупинено.',
      images: [],
      durationMs: 0,
    });
  };

  const handleRun = () => {
    if (statusRef.current !== 'idle') return;

    const runId = nextRunId++;
    activeRunIdRef.current = runId;
    const stdinLines = stdinRef.current.length > 0 ? stdinRef.current.split('\n') : [];

    enqueuePyodideJob({
      runId,
      code: codeRef.current,
      stdinLines,
      onStatus: (nextStatus) => {
        if (activeRunIdRef.current !== runId) return;
        setStatus(nextStatus);
      },
      onDone: (nextResult) => {
        if (activeRunIdRef.current !== runId) return;
        activeRunIdRef.current = null;
        setStatus('idle');
        setResult(nextResult);
      },
    });
  };

  const runHandlerRef = useRef(handleRun);
  runHandlerRef.current = handleRun;

  useEffect(() => {
    if (!autoRun || hasAutoRunRef.current || isPrinting || usesInput) return;
    if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') return;

    const el = containerRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        if (hasAutoRunRef.current) return;
        hasAutoRunRef.current = true;
        observer.disconnect();
        runHandlerRef.current();
      },
      { rootMargin: '120px 0px', threshold: 0.05 },
    );

    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [autoRun, isPrinting, usesInput]);

  useEffect(() => {
    return () => {
      if (activeRunIdRef.current !== null) {
        cancelPyodideJob(activeRunIdRef.current, { terminateIfActive: false });
        activeRunIdRef.current = null;
      }
    };
  }, []);

  const extensions = useMemo(
    () => [
      python(),
      Prec.highest(
        keymap.of([
          {
            key: 'Mod-Enter',
            run: () => {
              runHandlerRef.current();
              return true;
            },
          },
        ]),
      ),
    ],
    [],
  );

  const handleReset = () => {
    setCode(cleanInitial);
    setStdinText('');
    setResult(null);
  };

  const isModified = code !== cleanInitial;

  const statusLabel =
    status === 'queued'
      ? 'У черзі...'
      : status === 'loading-runtime'
        ? 'Python...'
        : status === 'loading-packages'
          ? 'Пакети...'
          : 'Виконання...';

  if (isPrinting) {
    const hasOutput = Boolean(
      result && (result.stdout || result.stderr || result.images.length > 0),
    );
    return (
      <div className="course-pyodide-print">
        <CodeBlock code={code} language="python" />
        {hasOutput && result && (
          <div className="course-pyodide__output course-pyodide__output--print">
            <div className="course-pyodide__output-bar">
              <span>output</span>
            </div>
            {result.stdout && <pre className="course-pyodide__stdout">{result.stdout}</pre>}
            {result.images.length > 0 && (
              <div className="flex flex-col gap-3 p-3">
                {result.images.map((src, idx) => (
                  <img
                    key={idx}
                    src={src}
                    alt={`Matplotlib plot ${idx + 1}`}
                    className="max-w-full rounded-[8px] border border-border-glass bg-white"
                  />
                ))}
              </div>
            )}
            {result.stderr && <pre className="course-pyodide__stderr">{result.stderr}</pre>}
          </div>
        )}
      </div>
    );
  }

  return (
    <div ref={containerRef} className="course-pyodide">
      <div className="course-pyodide__header">
        <div className="course-pyodide__meta">
          <span className="course-pyodide__dot" aria-hidden="true" />
          <span className="course-pyodide__badge">python</span>
          <span className="course-pyodide__hint">Ctrl+Enter</span>
        </div>
        <div className="course-pyodide__actions">
          <button
            type="button"
            onClick={handleReset}
            disabled={status !== 'idle' || (!isModified && result === null && stdinText === '')}
            className="course-pyodide__btn course-pyodide__btn--ghost"
            title="Скинути код і вивід до початкового стану"
          >
            <RotateCcw size={12} strokeWidth={1.75} aria-hidden />
            <span>Reset</span>
          </button>
          {status !== 'idle' ? (
            <button
              type="button"
              onClick={handleStop}
              className="course-pyodide__btn course-pyodide__btn--stop"
              title="Зупинити виконання"
            >
              <Loader2 size={12} strokeWidth={2} className="course-spin" aria-hidden />
              <span>{statusLabel}</span>
              <Square size={9} fill="currentColor" aria-hidden />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleRun}
              className="course-pyodide__btn course-pyodide__btn--run"
            >
              <Play size={11} strokeWidth={2.2} fill="currentColor" aria-hidden />
              <span>Run</span>
            </button>
          )}
        </div>
      </div>

      <div className="course-pyodide__cm-wrap">
        <CodeMirror
          value={code}
          onChange={(val) => setCode(val)}
          extensions={extensions}
          theme={isDark ? githubDarkTheme : githubLightTheme}
          basicSetup={{
            lineNumbers: true,
            highlightActiveLineGutter: true,
            highlightActiveLine: true,
            foldGutter: false,
            autocompletion: true,
            bracketMatching: true,
            indentOnInput: true,
            tabSize: 4,
          }}
        />
      </div>

      {usesInput && (
        <div className="course-pyodide__stdin">
          <label className="course-pyodide__stdin-label">
            <span>stdin</span>
            <textarea
              rows={Math.min(4, Math.max(1, stdinText.split('\n').length))}
              value={stdinText}
              onChange={(e) => setStdinText(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleRun();
                }
              }}
              placeholder="Вхідні дані для input() перед запуском (Enter — новий рядок)"
              className="course-pyodide__stdin-input"
            />
          </label>
        </div>
      )}

      {result && (
        <div className="course-pyodide__output">
          <div className="course-pyodide__output-bar">
            <span>output</span>
            <span className="course-pyodide__timing">{result.durationMs} ms</span>
          </div>
          {result.stdout && <pre className="course-pyodide__stdout">{result.stdout}</pre>}
          {result.images.length > 0 && (
            <div className="flex flex-col gap-3 p-3">
              {result.images.map((src, idx) => (
                <img
                  key={idx}
                  src={src}
                  alt={`Matplotlib plot ${idx + 1}`}
                  className="max-w-full rounded-[8px] border border-border-glass bg-white"
                />
              ))}
            </div>
          )}
          {result.stderr && <pre className="course-pyodide__stderr">{result.stderr}</pre>}
          {!result.stdout && !result.stderr && result.images.length === 0 && (
            <div className="course-pyodide__empty">(no output)</div>
          )}
        </div>
      )}
    </div>
  );
}
