import { python } from '@codemirror/lang-python';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';
import CodeMirror, { keymap, Prec } from '@uiw/react-codemirror';
import { Loader2, Play, RotateCcw, Terminal } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useIsDarkTheme } from './useIsDarkTheme';

const PYODIDE_INDEX_URL = 'https://cdn.jsdelivr.net/pyodide/v0.27.4/full/';
const PYODIDE_SCRIPT_URL = `${PYODIDE_INDEX_URL}pyodide.js`;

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

interface PyodideInstance {
  loadPackagesFromImports: (code: string) => Promise<void>;
  runPythonAsync: (code: string) => Promise<unknown>;
  globals: {
    set: (key: string, value: unknown) => void;
    get: (key: string) => unknown;
    delete?: (key: string) => void;
  };
}

declare global {
  interface Window {
    loadPyodide?: (config: { indexURL: string }) => Promise<PyodideInstance>;
  }
}

let pyodideSingletonPromise: Promise<PyodideInstance> | null = null;

function loadPyodideScript(): Promise<void> {
  if (typeof window.loadPyodide === 'function') {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${PYODIDE_SCRIPT_URL}"]`,
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => reject(new Error('Failed to load Pyodide runtime script')),
        { once: true },
      );
      return;
    }

    const script = document.createElement('script');
    script.src = PYODIDE_SCRIPT_URL;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Pyodide runtime script'));
    document.head.appendChild(script);
  });
}

async function getPyodideRuntime(): Promise<PyodideInstance> {
  if (!pyodideSingletonPromise) {
    pyodideSingletonPromise = (async () => {
      await loadPyodideScript();
      if (typeof window.loadPyodide !== 'function') {
        throw new Error('Pyodide loader not available on window');
      }
      return window.loadPyodide({ indexURL: PYODIDE_INDEX_URL });
    })().catch((err) => {
      pyodideSingletonPromise = null;
      throw err;
    });
  }
  return pyodideSingletonPromise;
}

export interface PyodideCellProps {
  initialCode: string;
}

interface RunResult {
  stdout: string;
  stderr: string;
  images: string[];
  durationMs: number;
}

type CellStatus = 'idle' | 'loading-runtime' | 'loading-packages' | 'running';

export function PyodideCell({ initialCode }: PyodideCellProps) {
  const cleanInitial = initialCode.replace(/^\n+|\n+$/g, '');
  const [code, setCode] = useState(cleanInitial);
  const [status, setStatus] = useState<CellStatus>('idle');
  const [result, setResult] = useState<RunResult | null>(null);
  const isDark = useIsDarkTheme();

  const codeRef = useRef(code);
  codeRef.current = code;
  const statusRef = useRef(status);
  statusRef.current = status;

  const handleRun = async () => {
    if (statusRef.current !== 'idle') return;

    const currentCode = codeRef.current;
    const isFirstLoad = pyodideSingletonPromise === null;
    setStatus(isFirstLoad ? 'loading-runtime' : 'running');

    const startedAt = performance.now();

    try {
      const pyodide = await getPyodideRuntime();

      // Auto-load imported packages (numpy, pandas, matplotlib, etc.)
      if (/^\s*(?:import|from)\s+/m.test(currentCode)) {
        setStatus('loading-packages');
        await pyodide.loadPackagesFromImports(currentCode);
      }

      setStatus('running');

      pyodide.globals.set('__user_code__', currentCode);
      pyodide.globals.set('__browser_input__', (promptText?: string) => {
        const answer = window.prompt(promptText || 'Python input():');
        return answer ?? '';
      });

      const executionOutput = await pyodide.runPythonAsync(`
import sys, io, os, builtins, traceback, base64

os.environ["MPLBACKEND"] = "Agg"

_stdout_buf = io.StringIO()
_stderr_buf = io.StringIO()
_captured_images = []
_orig_stdout = sys.stdout
_orig_stderr = sys.stderr
_orig_input = builtins.input

sys.stdout = _stdout_buf
sys.stderr = _stderr_buf
builtins.input = lambda prompt="": str(__browser_input__(str(prompt)))

_orig_plt_show = None
_plt_mod = None
try:
    import matplotlib
    matplotlib.use("Agg", force=True)
    import matplotlib.pyplot as _plt_mod
    _orig_plt_show = _plt_mod.show

    def _capture_figs(*args, **kwargs):
        for _num in list(_plt_mod.get_fignums()):
            _fig = _plt_mod.figure(_num)
            _buf = io.BytesIO()
            _fig.savefig(_buf, format="png", dpi=140, bbox_inches="tight", facecolor="white")
            _buf.seek(0)
            _captured_images.append("data:image/png;base64," + base64.b64encode(_buf.read()).decode("ascii"))
        _plt_mod.close("all")

    _plt_mod.show = _capture_figs
except Exception:
    _plt_mod = None

_exec_ns = {"__name__": "__main__"}
try:
    exec(__user_code__, _exec_ns)
    if _plt_mod is not None and _plt_mod.get_fignums():
        _capture_figs()
except Exception:
    traceback.print_exc(file=_stderr_buf)
finally:
    sys.stdout = _orig_stdout
    sys.stderr = _orig_stderr
    builtins.input = _orig_input
    if _plt_mod is not None and _orig_plt_show is not None:
        _plt_mod.show = _orig_plt_show

(_stdout_buf.getvalue(), _stderr_buf.getvalue(), _captured_images)
`);

      let stdout = '';
      let stderr = '';
      let images: string[] = [];
      if (
        executionOutput &&
        typeof (executionOutput as { toJs?: () => unknown }).toJs === 'function'
      ) {
        const tuple = (
          executionOutput as { toJs: () => [string, string, string[]] }
        ).toJs();
        stdout = String(tuple[0] ?? '');
        stderr = String(tuple[1] ?? '');
        images = Array.isArray(tuple[2]) ? tuple[2].map(String) : [];
      }

      setResult({
        stdout,
        stderr,
        images,
        durationMs: Math.round(performance.now() - startedAt),
      });
    } catch (err) {
      setResult({
        stdout: '',
        stderr: err instanceof Error ? err.message : String(err),
        images: [],
        durationMs: Math.round(performance.now() - startedAt),
      });
    } finally {
      setStatus('idle');
    }
  };

  const runHandlerRef = useRef(handleRun);
  runHandlerRef.current = handleRun;

  const extensions = useMemo(
    () => [
      python(),
      Prec.highest(
        keymap.of([
          {
            key: 'Mod-Enter',
            run: () => {
              void runHandlerRef.current();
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
    setResult(null);
  };

  const isModified = code !== cleanInitial;

  const statusLabel =
    status === 'loading-runtime'
      ? 'LOADING WASM...'
      : status === 'loading-packages'
        ? 'LOADING PKGS...'
        : 'RUNNING...';

  return (
    <div className="course-pyodide">
      <div className="course-pyodide__header">
        <div className="course-pyodide__meta">
          <Terminal size={13} strokeWidth={1.75} aria-hidden />
          <span className="course-pyodide__badge">PYTHON / PYODIDE</span>
          <span className="course-pyodide__hint">Ctrl+Enter</span>
        </div>
        <div className="course-pyodide__actions">
          {(isModified || result !== null) && (
            <button
              type="button"
              onClick={handleReset}
              className="course-pyodide__btn course-pyodide__btn--ghost"
              disabled={status !== 'idle'}
            >
              <RotateCcw size={13} strokeWidth={1.75} aria-hidden />
              <span>RESET</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleRun()}
            className="course-pyodide__btn course-pyodide__btn--run"
            disabled={status !== 'idle'}
          >
            {status === 'idle' ? (
              <>
                <Play size={13} strokeWidth={2} aria-hidden />
                <span>RUN</span>
              </>
            ) : (
              <>
                <Loader2 size={13} strokeWidth={2} className="course-spin" aria-hidden />
                <span>{statusLabel}</span>
              </>
            )}
          </button>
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

      {result && (
        <div className="course-pyodide__output">
          <div className="course-pyodide__output-bar">
            <span>OUTPUT</span>
            <span className="course-pyodide__timing">{result.durationMs} ms</span>
          </div>
          {result.stdout && (
            <pre className="course-pyodide__stdout">{result.stdout}</pre>
          )}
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
          {result.stderr && (
            <pre className="course-pyodide__stderr">{result.stderr}</pre>
          )}
          {!result.stdout && !result.stderr && result.images.length === 0 && (
            <div className="course-pyodide__empty">(no output)</div>
          )}
        </div>
      )}
    </div>
  );
}
