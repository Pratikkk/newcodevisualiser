#!/usr/bin/env python3
"""
Real-execution tracer for the Code Visualizer.

Runs an arbitrary Python program and records what ACTUALLY happens using
sys.settrace: every executed statement (line events), every function call /
return, real variable values at each step and the real stdout the program
produced. Nothing is simulated or inferred here.

Output: a JSON document written to EVENTS_PATH:
{
  "events":  [ {t, fn, depth, line, vars, del, ...}, ... ],
  "outputs": [ {"at": <event index>, "text": "..."} ],
  "truncated": bool,
  "error":   {"message": str, "line": int} | null,
  "version": "CPython 3.12.16"
}

Event shapes (t):
  call : entering a user-defined function   {fn, depth, args:[{name,value}]}
  line : a statement executed               {fn, depth, line, vars, del}
  ret  : a function frame returning         {fn, depth, line, value}
  exc  : an exception raised in a frame     {fn, depth, line, msg}
  end  : the program finished normally      {}

`fn` is None for module-level code, otherwise the function/class name.
"""

import io
import json
import os
import signal
import sys

CODE_PATH = sys.argv[1]
EVENTS_PATH = sys.argv[2]
MAX_EVENTS = 450
MAX_VAL = 90
MAX_VARS = 24

# frames we deliberately do not trace (noise: comprehensions, lambdas)
SKIP_NAMES = {"<listcomp>", "<dictcomp>", "<setcomp>", "<genexpr>", "<lambda>"}

events = []
outputs = []
truncated = False
depth = 0
PREV_SNAPSHOTS = {}


def serialize(v, budget=None):
    """Compact, JSON-safe, truncated repr close to the AI trace conventions:
    numbers plain, strings quoted, booleans true/false, lists like [1, 2]."""
    n = MAX_VAL if budget is None else budget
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
            shown = [serialize(x, budget=18) for x in items[:8]]
            s = "[" + ", ".join(shown) + (", …" if len(items) > 8 else "") + "]"
            if isinstance(v, tuple):
                s = "(" + s[1:-1] + ")"
            elif isinstance(v, (set, frozenset)):
                s = "{" + s[1:-1] + "}"
        elif isinstance(v, dict):
            items = list(v.items())
            shown = [f"{serialize(k, budget=14)}: {serialize(x, budget=18)}" for k, x in items[:6]]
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


def snapshot(frame):
    """Serializable view of a frame's locals (module frame -> globals)."""
    try:
        loc = dict(frame.f_locals)
    except Exception:
        return {}
    out = {}
    for k, v in list(loc.items())[:64]:
        if k.startswith("__") and k.endswith("__"):
            continue
        out[k] = serialize(v)
    return out


class Capture(io.TextIOBase):
    """stdout replacement: records every chunk with the current event index.
    Bounded — an infinite loop must not blow up the sandbox memory."""

    MAX_CHUNKS = 2000

    def write(self, s):
        if s and len(outputs) < self.MAX_CHUNKS:
            outputs.append({"at": len(events), "text": s[:4000]})
        return len(s)


def record(ev):
    global truncated
    if len(events) >= MAX_EVENTS:
        if not truncated:
            truncated = True
            # safe point: the trace is complete for visualization purposes —
            # flush it now so even a hard kill later still yields a trace
            write_doc()
        return False
    events.append(ev)
    return True


def module_tracer(frame, event, arg):
    """Global tracer: the first 'call' of every new frame lands here — record
    it via local_tracer, which also installs itself as the local trace."""
    if frame.f_code.co_filename != CODE_PATH:
        return None
    if frame.f_code.co_name in SKIP_NAMES:
        return None
    if event == "call":
        return local_tracer(frame, "call", arg)
    return local_tracer


def local_tracer(frame, event, arg):
    global depth, truncated
    if frame.f_code.co_filename != CODE_PATH:
        return None
    name = frame.f_code.co_name
    is_module = name == "<module>"
    fn = None if is_module else name
    fdepth = depth

    if event == "call":
        if is_module:
            PREV_SNAPSHOTS[id(frame)] = snapshot(frame)
            return local_tracer
        depth += 1
        args = []
        try:
            for k, v in list(frame.f_locals.items())[:8]:
                if k.startswith("__"):
                    continue
                args.append({"name": k, "value": serialize(v)})
        except Exception:
            pass
        caller = None
        back = frame.f_back
        if back is not None and back.f_code.co_filename == CODE_PATH and back.f_code.co_name not in SKIP_NAMES:
            caller = [None if back.f_code.co_name == "<module>" else back.f_code.co_name, back.f_lineno]
        if not record({"t": "call", "fn": fn, "depth": fdepth, "args": args, "caller": caller}):
            sys.settrace(None)
            return None
        PREV_SNAPSHOTS[id(frame)] = snapshot(frame)
        return local_tracer

    if event == "line":
        if truncated:
            sys.settrace(None)
            return None
        cur = snapshot(frame)
        prev = PREV_SNAPSHOTS.get(id(frame), {})
        changed = []
        deleted = []
        for k, v in cur.items():
            if k not in prev or prev[k] != v:
                changed.append({"name": k, "value": v, "scope": fn or "global"})
        for k in prev:
            if k not in cur:
                deleted.append({"name": k, "scope": fn or "global"})
        PREV_SNAPSHOTS[id(frame)] = cur
        ok = record({
            "t": "line",
            "fn": fn,
            "depth": fdepth,
            "line": frame.f_lineno,
            "vars": changed[:MAX_VARS],
            "del": deleted[:MAX_VARS],
        })
        if not ok:
            sys.settrace(None)
        return local_tracer

    if event == "return":
        depth = max(0, depth - 1)
        PREV_SNAPSHOTS.pop(id(frame), None)
        if not is_module:
            # module-frame return is just script end; "end" handles that
            record({"t": "ret", "fn": fn, "depth": fdepth, "line": frame.f_lineno,
                    "value": serialize(arg, budget=60)})
        return None

    if event == "exception":
        exc_type, exc_val, _ = arg
        msg = f"{exc_type.__name__}: {exc_val}"
        record({"t": "exc", "fn": fn, "depth": fdepth, "line": frame.f_lineno, "msg": msg[:200]})
        return local_tracer

    return local_tracer


# ---------------------------------------------------------------------------
# main
# ---------------------------------------------------------------------------

version = f"CPython {sys.version.split()[0]}"
error = None
events = []
outputs = []
truncated = False


def write_doc():
    doc = {
        "events": events,
        "outputs": outputs,
        "truncated": truncated,
        "version": version,
        "error": error,
    }
    tmp_path = EVENTS_PATH + ".tmp"
    with open(tmp_path, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=True)
    os.replace(tmp_path, EVENTS_PATH)


# `timeout` sends SIGTERM when the wall-clock budget is exhausted — flush
# whatever trace we have collected instead of dying empty-handed
def _on_sigterm(signum, frame):
    write_doc()
    sys.exit(0)


signal.signal(signal.SIGTERM, _on_sigterm)
signal.signal(signal.SIGINT, _on_sigterm)


try:
    with open(CODE_PATH, "r", encoding="utf-8", errors="replace") as f:
        source = f.read()
except OSError as e:
    error = {"message": f"cannot read code: {e}", "line": 0}
    write_doc()
    sys.exit(0)

try:
    code_obj = compile(source, CODE_PATH, "exec")
except SyntaxError as e:
    error = {"message": f"SyntaxError: {e.msg}", "line": e.lineno or 0}
    write_doc()
    sys.exit(0)
except (ValueError, OverflowError, MemoryError, RecursionError) as e:
    error = {"message": f"compile failed: {e}", "line": 0}
    write_doc()
    sys.exit(0)

real_stdout = sys.stdout
sys.stdout = Capture()
sys.settrace(module_tracer)

g = {"__name__": "__main__", "__file__": CODE_PATH}

try:
    exec(code_obj, g)
    record({"t": "end"})
except SystemExit as e:
    record({"t": "end", "code": serialize(e.code, budget=40)})
except BaseException as e:
    # top-level uncaught exception: the deepest user-frame exc event captured
    # where it was raised; surface a friendly summary
    line = 0
    msg = None
    for ev in reversed(events):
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

write_doc()
print(json.dumps({"ok": True}))
