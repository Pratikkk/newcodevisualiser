// ---------------------------------------------------------------------------
// ruby-wasm-runner.ts — REAL in-browser Ruby execution via ruby.wasm (the
// official Ruby interpreter compiled to WebAssembly/WASI). A TracePoint
// harness records every executed line, method call/return, raised exceptions
// and the real stdout, producing the same RawTraceDoc shape as the Python
// tracers — so buildTraceFromRealRun renders it identically.
//
// Nothing is simulated: steps, values and output come from the actual Ruby
// VM running in the user's browser. AI is not involved anywhere on this path.
// ---------------------------------------------------------------------------

import type { RawTraceDoc } from "@/lib/trace-graph";

const RUBY_PKG = "@ruby/3.2-wasm-wasi@2.10.1";
const RUBY_DIST = `https://cdn.jsdelivr.net/npm/${RUBY_PKG}/dist/`;

export class WasmUnavailableError extends Error {}

type RubyVM = { eval(code: string): unknown };

let vmPromise: Promise<RubyVM> | null = null;

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === "1") return resolve();
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error(`script failed: ${src}`)), { once: true });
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

/**
 * Trace harness in pure Ruby (no stdlib requires — the minimal ruby.wasm
 * build ships core classes only). Event shapes mirror the Python tracer:
 *   call {t, fn, depth, args} · line {t, fn, depth, line, vars, del} ·
 *   ret {t, fn, depth, line, value} · exc {t, fn, depth, line, msg} · end
 * The 450-event cap is enforced by raising CVLimitError (< Exception, so user
 * rescue clauses cannot swallow it) — in-browser there is no SIGTERM and this
 * is what stops an infinite loop from hanging the page forever.
 */
const PRELUDE = `
$cv_events = []
$cv_outputs = []
$cv_trunc = false
$cv_depth = 0
$cv_max = 450
$cv_main_prev = {}
$cv_frame_prev = []
$cv_fn_stack = []
$cv_last_exc_line = nil
$cv_last_exc_idx = nil

class CVLimitError < Exception; end

class CVOut
  def write(s)
    if s && !s.to_s.empty? && $cv_outputs.size < 2000
      $cv_outputs << {"at" => $cv_events.size, "text" => s.to_s[0, 4000]}
    end
    s.to_s.length
  end
  def <<(s); write(s); self; end
  def flush; self; end
  def tty?; false; end
  def isatty; false; end
  def sync; true; end
  def sync=(v); v; end
end

def cv_inspect_str(v)
  out = +'"'
  v.each_char do |c|
    case c
    when '"' then out << '\\\\"'
    when '\\\\' then out << '\\\\\\\\'
    when "\\n" then out << "\\\\n"
    when "\\r" then out << "\\\\r"
    when "\\t" then out << "\\\\t"
    else out << c
    end
  end
  out + '"'
end

def cv_ser(v, n = 90)
  s =
    case v
    when NilClass then "nil"
    when TrueClass then "true"
    when FalseClass then "false"
    when Integer, Float then v.to_s
    when Symbol then ":#{v}"
    when String
      if v.length <= n
        cv_inspect_str(v)
      else
        cv_inspect_str(v[0, n - 4]) + '…"'
      end
    when Array
      items = v.first(8).map { |x| cv_ser(x, 18) }
      "[" + items.join(", ") + (v.size > 8 ? ", …" : "") + "]"
    when Hash
      items = v.first(6).map { |k, x| "#{cv_ser(k, 14)}: #{cv_ser(x, 18)}" }
      "{" + items.join(", ") + (v.size > 6 ? ", …" : "") + "}"
    else "<#{v.class}>"
    end
  s = s[0, n - 1] + "…" if s.length > n
  s
end

def cv_jesc(s)
  out = +'"'
  s.to_s.each_char do |c|
    o = c.ord
    case c
    when '"' then out << '\\\\"'
    when '\\\\' then out << '\\\\\\\\'
    when "\\n" then out << "\\\\n"
    when "\\r" then out << "\\\\r"
    when "\\t" then out << "\\\\t"
    else out << (o < 32 ? format("\\\\u%04x", o) : c)
    end
  end
  out + '"'
end

def cv_var(name, value, scope)
  '{"name":' + cv_jesc(name) + ',"value":' + cv_jesc(value) + ',"scope":' + cv_jesc(scope) + '}'
end

def cv_del(name, scope)
  '{"name":' + cv_jesc(name) + ',"scope":' + cv_jesc(scope) + '}'
end

def cv_rec(json)
  if $cv_events.size < $cv_max
    $cv_events << json
  else
    $cv_trunc = true
    raise CVLimitError, "trace limit reached"
  end
end

def cv_snap(b)
  out = {}
  b.local_variables.first(64).each do |sym|
    next if sym.to_s.start_with?("__")
    begin
      out[sym.to_s] = cv_ser(b.local_variable_get(sym), 60)
    rescue StandardError
    end
  end
  out
end

def cv_line(tp)
  fn = $cv_fn_stack.last
  b = tp.binding
  cur = cv_snap(b)
  if fn.nil?
    if $cv_main_prev.nil?
      # first observed line: swallow whatever locals a previous run left in
      # the persistent top-level binding so they don't show as "changed"
      $cv_main_prev = cur
      return
    end
    prev = $cv_main_prev
  else
    prev = $cv_frame_prev.last || {}
  end
  changed = []
  cur.each do |k, v|
    changed << cv_var(k, v, fn || "global") if prev[k].nil? || prev[k] != v
  end
  deleted = []
  prev.each_key do |k|
    deleted << cv_del(k, fn || "global") unless cur.key?(k)
  end
  if fn.nil?
    $cv_main_prev = cur
  else
    $cv_frame_prev[$cv_frame_prev.size - 1] = cur
  end
  changed = changed.first(24)
  deleted = deleted.first(24)
  cv_rec('{"t":"line","fn":' + (fn ? cv_jesc(fn) : "null") + ',"depth":' + $cv_depth.to_s +
    ',"line":' + tp.lineno.to_s + ',"vars":[' + changed.join(",") + '],"del":[' + deleted.join(",") + ']}')
end

def cv_call(tp)
  fn = tp.method_id.to_s
  b = tp.binding
  args = []
  b.local_variables.first(8).each do |sym|
    s = sym.to_s
    next if s.start_with?("__")
    begin
      args << cv_var(s, cv_ser(b.local_variable_get(sym), 60), fn)
    rescue StandardError
    end
  end
  d = $cv_depth
  $cv_depth = d + 1
  cv_rec('{"t":"call","fn":' + cv_jesc(fn) + ',"depth":' + d.to_s + ',"args":[' + args.join(",") +
    '],"caller":null}')
  $cv_fn_stack << fn
  $cv_frame_prev << cv_snap(b)
end

def cv_ret(tp)
  d = $cv_depth
  $cv_depth = [d - 1, 0].max
  fn = $cv_fn_stack.pop
  $cv_frame_prev.pop
  val = cv_ser(tp.return_value, 60)
  cv_rec('{"t":"ret","fn":' + (fn ? cv_jesc(fn) : "null") + ',"depth":' + d.to_s +
    ',"line":' + tp.lineno.to_s + ',"value":' + cv_jesc(val) + '}')
end

def cv_raise(tp)
  fn = $cv_fn_stack.last
  # this wasm build exposes no exception object on :raise events — record the
  # line now; cv_run fills in the real message from its outer rescue
  $cv_last_exc_line = tp.lineno
  $cv_last_exc_idx = $cv_events.size
  cv_rec('{"t":"exc","fn":' + (fn ? cv_jesc(fn) : "null") + ',"depth":' + $cv_depth.to_s +
    ',"line":' + tp.lineno.to_s + ',"msg":"exception raised"}')
  $cv_last_exc_idx = $cv_events.size - 1
end

def cv_dispatch(t)
  case t.event
  when :line then cv_line(t)
  when :call then cv_call(t)
  when :return then cv_ret(t)
  when :raise then cv_raise(t)
  end
end

def cv_run(src)
  $cv_events = []
  $cv_outputs = []
  $cv_trunc = false
  $cv_depth = 0
  $cv_main_prev = nil
  $cv_frame_prev = []
  $cv_fn_stack = []
  $cv_last_exc_line = nil
  $cv_last_exc_idx = nil

  state = :ok
  last_err_msg = nil
  old_stdout = $stdout
  $stdout = CVOut.new

  tp = TracePoint.new(:line, :call, :return, :raise) do |t|
    next unless t.path == "(user)"
    begin
      cv_dispatch(t)
    rescue CVLimitError
      t.disable
      raise
    end
  end

  begin
    tp.enable
    begin
      eval(src, TOPLEVEL_BINDING, "(user)")
    ensure
      tp.disable
    end
    cv_rec('{"t":"end"}')
  rescue CVLimitError
    state = :trunc
  rescue StandardError, ScriptError, SystemExit, SystemStackError, NoMemoryError => e
    state = :error
    last_err_msg = ("#{e.class}: #{e.message}")[0, 300]
  ensure
    $stdout = old_stdout
  end

  # surface the true error in both the doc and the last exc event in the flow
  if state == :error && last_err_msg && $cv_last_exc_idx && $cv_events[$cv_last_exc_idx]
    $cv_events[$cv_last_exc_idx] =
      $cv_events[$cv_last_exc_idx].sub('"msg":"exception raised"', '"msg":' + cv_jesc(last_err_msg))
  end

  err = "null"
  if state == :error
    line = $cv_last_exc_line || 0
    err = '{"message":' + cv_jesc(last_err_msg || "unhandled error") + ',"line":' + line.to_s + '}'
  end

  outputs = $cv_outputs.map do |o|
    '{"at":' + o["at"].to_s + ',"text":' + cv_jesc(o["text"]) + '}'
  end
  '{"events":[' + $cv_events.join(",") + '],"outputs":[' + outputs.join(",") +
    '],"truncated":' + ($cv_trunc ? "true" : "false") +
    ',"version":"Ruby ' + RUBY_VERSION + ' (WebAssembly)","error":' + err + '}'
end
`;

const CODE_MARKER = "CV_EOF_9X3";

function getRubyVM(): Promise<RubyVM> {
  if (!vmPromise) {
    vmPromise = (async () => {
      try {
        await loadScript(`${RUBY_DIST}browser.umd.js`);
        const mod = (globalThis as unknown as Record<string, { DefaultRubyVM?: unknown; }>)["ruby-wasm-wasi"];
        if (typeof mod?.DefaultRubyVM !== "function") {
          throw new Error("ruby-wasm global missing after script load");
        }
        const resp = await fetch(`${RUBY_DIST}ruby.wasm`, { cache: "force-cache" });
        if (!resp.ok) throw new Error(`ruby.wasm fetch failed: ${resp.status}`);
        let wasmModule: WebAssembly.Module;
        if (typeof WebAssembly.compileStreaming === "function") {
          wasmModule = await WebAssembly.compileStreaming(resp);
        } else {
          wasmModule = await WebAssembly.compile(await resp.arrayBuffer());
        }
        const { vm } = await (mod.DefaultRubyVM as (m: WebAssembly.Module) => Promise<{ vm: RubyVM }>)(
          wasmModule,
        );
        vm.eval(PRELUDE);
        return vm;
      } catch (e) {
        vmPromise = null; // allow a later retry
        const msg = e instanceof Error ? e.message : String(e);
        throw new WasmUnavailableError(`The ruby.wasm WebAssembly runtime could not be loaded (${msg}).`);
      }
    })();
  }
  return vmPromise;
}

/** Execute user code in the in-browser Ruby VM and return the real trace
 * document. Throws WasmUnavailableError if the runtime can't load; program
 * errors are reported inside the document (doc.error), not thrown. */
export async function runRubyWasm(code: string): Promise<RawTraceDoc> {
  const vm = await getRubyVM();
  if (code.split("\n").some((l) => l === CODE_MARKER)) {
    throw new Error("Program contains a reserved marker line; rename it and try again.");
  }
  // single-quoted heredoc: byte-exact embedding, no Ruby escaping needed
  const script = `$cv_code = <<'${CODE_MARKER}'\n${code}\n${CODE_MARKER}\ncv_run($cv_code)`;
  let out: unknown;
  try {
    out = vm.eval(script);
  } catch (e) {
    throw new WasmUnavailableError(`ruby.wasm tracer failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  // ruby.wasm may hand back the Ruby String as a boxed object rather than a
  // JS primitive — String() yields the underlying text in both cases
  const jsonText = typeof out === "string" ? out : String(out);
  if (!jsonText.startsWith("{")) {
    throw new WasmUnavailableError(
      `ruby.wasm returned an unexpected trace document (${typeof out})`,
    );
  }
  const doc = JSON.parse(jsonText) as RawTraceDoc;
  // SyntaxError has no traceable frames; recover the line from the message
  // ("(user):2: syntax error…") so the editor can point at it
  if (doc.error && doc.error.line === 0) {
    const m = /\(user\):(\d+):/.exec(doc.error.message);
    if (m) doc.error.line = Number(m[1]);
  }
  return doc;
}
