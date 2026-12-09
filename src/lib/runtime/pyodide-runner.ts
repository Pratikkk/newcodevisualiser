// ---------------------------------------------------------------------------
// pyodide-runner.ts — REAL in-browser Python execution via Pyodide (CPython
// compiled to WebAssembly). The program is executed with a sys.settrace
// harness that records every statement, real variable values and the real
// stdout. Nothing is simulated or inferred here; the same RawTraceDoc shape
// produced by the server-side tracer (python-trace.py) is returned, so
// buildTraceFromRealRun renders both identically.
//
// Why WASM: no server round-trip, no server load, and the run happens on the
// user's own machine. Costs: a one-time ~10 MB runtime download and slightly
// slower trace collection than native CPython.
// ---------------------------------------------------------------------------

import type { RawTraceDoc } from "@/lib/trace-graph";

const PYODIDE_VERSION = "0.26.4";
const PYODIDE_INDEX = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;

/** Thrown when the WebAssembly runtime itself cannot be fetched/started —
 * callers fall back (server sandbox or AI simulation) only on this error. */
export class WasmUnavailableError extends Error {}

type PyodideAPI = {
  globals: { set(key: string, value: unknown): void };
  runPython(code: string): unknown;
};

let pyodidePromise: Promise<PyodideAPI> | null = null;

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error(`script failed: ${src}`)), { once: true });
      if (existing.dataset.loaded === "1") resolve();
      return;
    }
    const s = document.createElement("script");
    s.src = src;
    s.async = true;
    s.onload = () => {
      s.dataset.loaded = "1";
      resolve();
    };
    s.onerror = () => reject(new Error(`script failed: ${src}`));
    document.head.appendChild(s);
  });
}

export function isPyodideReady(): boolean {
  return pyodidePromise !== null;
}

function getPyodide(): Promise<PyodideAPI> {
  if (!pyodidePromise) {
    pyodidePromise = (async () => {
      try {
        await loadScript(`${PYODIDE_INDEX}pyodide.js`);
        const load = (globalThis as { loadPyodide?: (opts: Record<string, string>) => Promise<PyodideAPI> })
          .loadPyodide;
        if (typeof load !== "function") throw new Error("loadPyodide missing after script load");
        const py = await load({ indexURL: PYODIDE_INDEX });
        py.runPython(TRACER_SOURCE);
        return py;
      } catch (e) {
        pyodidePromise = null; // allow a later retry
        const msg = e instanceof Error ? e.message : String(e);
        throw new WasmUnavailableError(`The Pyodide WebAssembly runtime could not be loaded (${msg}).`);
      }
    })();
  }
  return pyodidePromise;
}

/**
 * The tracer harness, adapted from src/lib/runtime/python-trace.py (server
 * variant): identical event shapes and limits, but the trace document is
 * returned as JSON instead of written to a file, and the 450-event cap is
 * enforced by raising CVCut — in-browser there is no SIGTERM, so this is how
 * an infinite loop is prevented from hanging the page forever.
 */
const TRACER_SOURCE = `
import io, json, sys

MAX_EVENTS = 450
MAX_VAL = 90
MAX_VARS = 24
SKIP_NAMES = {"<listcomp>", "<dictcomp>", "<setcomp>", "<genexpr>", "<lambda>"}

class CVCut(Exception):
    pass

_events = []
_outputs = []
_state = {"truncated": False, "depth": 0}
_prev = {}

def _ser(v, n=None):
    n = MAX_VAL if n is None else n
    try:
        if v is None:
            s = "None"
        elif isinstance(v, bool):
            s = "true" if v else "false"
        elif isinstance(v, int):
            s = str(v)
        elif isinstance(v, float):
            s = repr(v)
        elif isinstance(v, str):
            s = repr(v) if len(v) <= n else repr(v[: n - 4])[:-1] + "…'"
        elif isinstance(v, (list, tuple, set, frozenset)):
            items = list(v)
            shown = [_ser(x, 18) for x in items[:8]]
            s = "[" + ", ".join(shown) + (", …" if len(items) > 8 else "") + "]"
            if isinstance(v, tuple):
                s = "(" + s[1:-1] + ")"
            elif isinstance(v, (set, frozenset)):
                s = "{" + s[1:-1] + "}"
        elif isinstance(v, dict):
            items = list(v.items())
            shown = [f"{_ser(k, 14)}: {_ser(x, 18)}" for k, x in items[:6]]
            s = "{" + ", ".join(shown) + (", …" if len(items) > 6 else "") + "}"
        elif isinstance(v, (bytes, bytearray)):
            s = repr(v[: n // 2]) + ("…" if len(v) > n // 2 else "")
        elif callable(v):
            s = f"<{type(v).__name__} {getattr(v, '__name__', '')}>"
        else:
            s = f"<{type(v).__name__}>"
    except Exception:
        s = "<unrepr>"
    if len(s) > n:
        s = s[: n - 1] + "…"
    return s

def _snap(frame):
    try:
        loc = dict(frame.f_locals)
    except Exception:
        return {}
    out = {}
    for k, v in list(loc.items())[:64]:
        if k.startswith("__") and k.endswith("__"):
            continue
        out[k] = _ser(v)
    return out

class _Capture(io.TextIOBase):
    MAX_CHUNKS = 2000
    def write(self, s):
        if s and len(_outputs) < self.MAX_CHUNKS:
            _outputs.append({"at": len(_events), "text": s[:4000]})
        return len(s)

def _rec(ev):
    if len(_events) >= MAX_EVENTS:
        if not _state["truncated"]:
            _state["truncated"] = True
        raise CVCut()
    _events.append(ev)

def _module_tracer(frame, event, arg):
    if frame.f_code.co_filename != "(user)":
        return None
    if frame.f_code.co_name in SKIP_NAMES:
        return None
    if event == "call":
        return _local_tracer(frame, "call", arg)
    return _local_tracer

def _local_tracer(frame, event, arg):
    depth = _state["depth"]
    name = frame.f_code.co_name
    is_module = name == "<module>"
    fn = None if is_module else name

    if event == "call":
        if is_module:
            _prev[id(frame)] = _snap(frame)
            return _local_tracer
        _state["depth"] += 1
        args = []
        try:
            for k, v in list(frame.f_locals.items())[:8]:
                if k.startswith("__"):
                    continue
                args.append({"name": k, "value": _ser(v)})
        except Exception:
            pass
        caller = None
        back = frame.f_back
        if back is not None and back.f_code.co_filename == "(user)" and back.f_code.co_name not in SKIP_NAMES:
            caller = [None if back.f_code.co_name == "<module>" else back.f_code.co_name, back.f_lineno]
        _rec({"t": "call", "fn": fn, "depth": depth, "args": args, "caller": caller})
        _prev[id(frame)] = _snap(frame)
        return _local_tracer

    if event == "line":
        cur = _snap(frame)
        prev = _prev.get(id(frame), {})
        changed = []
        deleted = []
        for k, v in cur.items():
            if k not in prev or prev[k] != v:
                changed.append({"name": k, "value": v, "scope": fn or "global"})
        for k in prev:
            if k not in cur:
                deleted.append({"name": k, "scope": fn or "global"})
        _prev[id(frame)] = cur
        _rec({
            "t": "line", "fn": fn, "depth": depth, "line": frame.f_lineno,
            "vars": changed[:MAX_VARS], "del": deleted[:MAX_VARS],
        })
        return _local_tracer

    if event == "return":
        _state["depth"] = max(0, _state["depth"] - 1)
        _prev.pop(id(frame), None)
        if not is_module:
            _rec({"t": "ret", "fn": fn, "depth": depth, "line": frame.f_lineno, "value": _ser(arg, 60)})
        return None

    if event == "exception":
        exc_type, exc_val, _tb = arg
        _rec({"t": "exc", "fn": fn, "depth": depth, "line": frame.f_lineno,
              "msg": f"{exc_type.__name__}: {exc_val}"[:200]})
        return _local_tracer

    return _local_tracer

def cv_run(src):
    del _events[:]
    del _outputs[:]
    _prev.clear()
    _state["truncated"] = False
    _state["depth"] = 0
    error = None
    try:
        code_obj = compile(src, "(user)", "exec")
    except SyntaxError as e:
        return json.dumps({"events": [], "outputs": [], "truncated": False,
            "version": "CPython " + sys.version.split()[0] + " (WebAssembly)",
            "error": {"message": f"SyntaxError: {e.msg}", "line": e.lineno or 0}})
    except (ValueError, OverflowError, MemoryError, RecursionError) as e:
        return json.dumps({"events": [], "outputs": [], "truncated": False,
            "version": "CPython " + sys.version.split()[0] + " (WebAssembly)",
            "error": {"message": f"compile failed: {e}", "line": 0}})

    real_stdout = sys.stdout
    sys.stdout = _Capture()
    sys.settrace(_module_tracer)
    g = {"__name__": "__main__"}
    try:
        exec(code_obj, g)
        _rec({"t": "end"})
    except CVCut:
        pass  # trace cap reached — keep what we have; the program stopped
    except SystemExit as e:
        _events.append({"t": "end", "code": _ser(e.code, 40)})
    except BaseException as e:
        line = 0
        msg = None
        for ev in reversed(_events):
            if ev.get("t") == "exc":
                line = ev.get("line", 0)
                msg = ev.get("msg")
                break
        if msg is None:
            msg = f"{type(e).__name__}: {e}"
        error = {"message": str(msg)[:300], "line": line}
    finally:
        sys.settrace(None)
        sys.stdout = real_stdout

    return json.dumps({
        "events": _events,
        "outputs": _outputs,
        "truncated": _state["truncated"],
        "version": "CPython " + sys.version.split()[0] + " (WebAssembly)",
        "error": error,
    })
`;

export function pyodideVersion(): string {
  return `CPython ${PYODIDE_VERSION} (WebAssembly)`;
}

/** Execute user code in the in-browser Pyodide runtime and return the real
 * trace document. Throws WasmUnavailableError if the runtime can't load;
 * program errors are reported inside the document (doc.error), not thrown. */
export async function runPythonWasm(code: string): Promise<RawTraceDoc> {
  const py = await getPyodide();
  py.globals.set("cv_src", code);
  let json: unknown;
  try {
    json = py.runPython("cv_run(cv_src)");
  } catch (e) {
    // tracer itself failed — do not mask it as "user program error"
    throw new WasmUnavailableError(`Pyodide tracer failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (typeof json !== "string") throw new WasmUnavailableError("Pyodide returned no trace document");
  return JSON.parse(json) as RawTraceDoc;
}
