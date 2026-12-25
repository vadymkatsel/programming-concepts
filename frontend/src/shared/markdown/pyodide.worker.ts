/// <reference lib="webworker" />

// Isolated Web Worker for client-side Python execution via Pyodide WASM.
// Runs completely off the main thread with zero access to window, document, DOM, or localStorage.

const PYODIDE_INDEX_URL = 'https://cdn.jsdelivr.net/pyodide/v0.27.4/full/';
const PYODIDE_MODULE_URL = `${PYODIDE_INDEX_URL}pyodide.mjs`;

interface PyodideRuntime {
  loadPackagesFromImports: (code: string) => Promise<void>;
  runPythonAsync: (code: string) => Promise<unknown>;
  globals: {
    set: (key: string, value: unknown) => void;
  };
}

interface RunRequest {
  type: 'run';
  id: number;
  code: string;
  stdinLines: string[];
}

type WorkerOutMessage =
  | { type: 'status'; id: number; status: 'loading-runtime' | 'loading-packages' | 'running' }
  | { type: 'result'; id: number; stdout: string; stderr: string; images: string[]; durationMs: number };

let pyodidePromise: Promise<PyodideRuntime> | null = null;

async function getPyodide(): Promise<PyodideRuntime> {
  if (!pyodidePromise) {
    pyodidePromise = (async () => {
      const mod = (await import(/* @vite-ignore */ PYODIDE_MODULE_URL)) as {
        loadPyodide: (cfg: { indexURL: string }) => Promise<PyodideRuntime>;
      };
      return mod.loadPyodide({ indexURL: PYODIDE_INDEX_URL });
    })().catch((err) => {
      pyodidePromise = null;
      throw err;
    });
  }
  return pyodidePromise;
}

const ctx: DedicatedWorkerGlobalScope = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = async (event: MessageEvent<RunRequest>) => {
  const msg = event.data;
  if (!msg || msg.type !== 'run') return;

  const { id, code, stdinLines } = msg;
  const startedAt = performance.now();

  try {
    if (!pyodidePromise) {
      ctx.postMessage({ type: 'status', id, status: 'loading-runtime' } satisfies WorkerOutMessage);
    }

    const pyodide = await getPyodide();

    if (/^\s*(?:import|from)\s+/m.test(code)) {
      ctx.postMessage({ type: 'status', id, status: 'loading-packages' } satisfies WorkerOutMessage);
      await pyodide.loadPackagesFromImports(code);
    }

    ctx.postMessage({ type: 'status', id, status: 'running' } satisfies WorkerOutMessage);

    pyodide.globals.set('__user_code__', code);
    pyodide.globals.set('__stdin_lines__', stdinLines);

    const executionOutput = await pyodide.runPythonAsync(`
import sys, io, os, builtins, traceback, base64

os.environ["MPLBACKEND"] = "Agg"

_stdout_buf = io.StringIO()
_stderr_buf = io.StringIO()
_captured_images = []
_stdin_iter = iter(list(__stdin_lines__))

_orig_stdout = sys.stdout
_orig_stderr = sys.stderr
_orig_input = builtins.input

class _MissingInputError(EOFError):
    pass

def _sandboxed_input(prompt=""):
    if prompt:
        _stdout_buf.write(str(prompt))
    try:
        val = next(_stdin_iter)
        _stdout_buf.write(str(val) + "\\n")
        return str(val)
    except StopIteration:
        raise _MissingInputError() from None

sys.stdout = _stdout_buf
sys.stderr = _stderr_buf
builtins.input = _sandboxed_input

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
    _compiled = compile(__user_code__, "main.py", "exec")
    exec(_compiled, _exec_ns)
    if _plt_mod is not None and _plt_mod.get_fignums():
        _capture_figs()
except _MissingInputError:
    _stderr_buf.write(
        "Програма очікує введення через input(). Введіть дані у поле «stdin» вище перед запуском (кожен новий input() — з нового рядка)."
    )
except SyntaxError as _e:
    _stderr_buf.write("".join(traceback.format_exception_only(type(_e), _e)))
except Exception as _e:
    _tb = traceback.extract_tb(_e.__traceback__)
    _user_frames = [f for f in _tb if f.filename == "main.py"]
    if _user_frames:
        _stderr_buf.write("Traceback (most recent call last):\\n")
        _stderr_buf.write("".join(traceback.format_list(_user_frames)))
    _stderr_buf.write("".join(traceback.format_exception_only(type(_e), _e)))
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
      const tuple = (executionOutput as { toJs: () => [string, string, string[]] }).toJs();
      stdout = String(tuple[0] ?? '');
      stderr = String(tuple[1] ?? '');
      images = Array.isArray(tuple[2]) ? tuple[2].map(String) : [];
    }

    ctx.postMessage({
      type: 'result',
      id,
      stdout,
      stderr,
      images,
      durationMs: Math.round(performance.now() - startedAt),
    } satisfies WorkerOutMessage);
  } catch (err) {
    ctx.postMessage({
      type: 'result',
      id,
      stdout: '',
      stderr: err instanceof Error ? err.message : String(err),
      images: [],
      durationMs: Math.round(performance.now() - startedAt),
    } satisfies WorkerOutMessage);
  }
};
