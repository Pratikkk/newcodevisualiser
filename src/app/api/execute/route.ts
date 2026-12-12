// ---------------------------------------------------------------------------
// /api/execute — real, sandboxed server-side execution for Python, C++ and
// Java, with honest fallbacks:
//
//   python : REAL execution. A sys.settrace harness records every executed
//            statement, real variable values and the real stdout. No AI.
//   cpp    : REAL compile (g++) + run for genuine output/exit code; the
//            step-by-step flowchart is AI-inferred and verified against the
//            real output (divergence check).
//   java   : REAL run (OpenJDK single-file source mode) for genuine output;
//            AI-inferred steps, verified the same way.
//   go     : REAL compile (Go toolchain) + run for genuine output; AI-inferred
//            steps, verified the same way. No step instrumentation exists for
//            Go, so AI is used only where a runtime cannot provide a trace.
//   ruby   : no server runtime (the browser runs Ruby itself via ruby.wasm,
//            a real WebAssembly interpreter — see ruby-wasm-runner.ts) → mode
//            "unavailable" so the client falls back appropriately.
//
// Sandboxing: each run gets a fresh temp dir, a stripped environment, CPU /
// virtual-memory / file-size ulimits and hard wall-clock timeouts.
// ---------------------------------------------------------------------------

import { NextRequest, NextResponse } from "next/server";
import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { spawn } from "child_process";
import { analyzeTraceAi, AI_LANGUAGES } from "@/lib/ai-analyze";
import { buildTraceFromRealRun, RawTraceDoc } from "@/lib/trace-graph";

export const runtime = "nodejs";
export const maxDuration = 120;

const MAX_CODE_CHARS = 64_000;
const RUNNER = path.join(process.cwd(), "src", "lib", "runtime", "python-trace.py");

interface RunResult {
  stdout: string;
  stderr: string;
  code: number;
  timedOut: boolean;
}

function runCmd(
  cmd: string,
  args: string[],
  opts: { cwd: string; env?: NodeJS.ProcessEnv; timeoutMs: number },
): Promise<RunResult> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: opts.cwd, env: opts.env });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const cap = (s: string) => (s.length > 60_000 ? s.slice(0, 60_000) + "…" : s);
    child.stdout?.on("data", (d) => {
      stdout += d;
    });
    child.stderr?.on("data", (d) => {
      stderr += d;
    });
    const killer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, opts.timeoutMs);
    child.on("close", (code) => {
      clearTimeout(killer);
      resolve({ stdout: cap(stdout), stderr: cap(stderr), code: code ?? -1, timedOut });
    });
    child.on("error", (e) => {
      clearTimeout(killer);
      resolve({ stdout: cap(stdout), stderr: cap(String(e)), code: -1, timedOut });
    });
  });
}

/** Run a bash script inside a per-run temp dir with resource limits. */
async function sandbox(
  tmp: string,
  script: string,
  timeoutMs: number,
  ulimit: string,
  extraEnv?: NodeJS.ProcessEnv,
): Promise<RunResult> {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin",
    HOME: tmp,
    TMPDIR: tmp,
    LANG: "C.UTF-8",
    PYTHONDONTWRITEBYTECODE: "1",
    PYTHONUNBUFFERED: "1",
    ...extraEnv,
  };
  const inner = ulimit ? `ulimit ${ulimit}; exec ${script}` : script;
  return runCmd("timeout", ["--signal=TERM", `${Math.ceil(timeoutMs / 1000) - 1}s`, "bash", "-c", inner], {
    cwd: tmp,
    env,
    timeoutMs,
  });
}

const normOut = (s: string) =>
  s
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.trimEnd())
    .join("\n")
    .replace(/\n+$/, "");

/** An AI trace is usable only when it has both nodes and execution steps and
 *  no error object — anything else means the simulation attempt failed. A
 *  trace whose steps carry NO output strings is still usable: the divergence
 *  check below will flag it and the UI points the learner at the real stdout,
 *  which beats throwing the whole (otherwise good) flowchart away. */
function traceUsable(t: unknown, _realStdout: string): boolean {
  const tr = t as { nodes?: unknown; steps?: unknown; error?: unknown } | null;
  if (!tr || typeof tr !== "object" || tr.error) return false;
  if (!Array.isArray(tr.nodes) || tr.nodes.length === 0) return false;
  if (!Array.isArray(tr.steps) || tr.steps.length === 0) return false;
  return true;
}

interface AiStepLite {
  output?: string;
}

async function versionOf(cmd: string, args: string[]): Promise<string | null> {
  try {
    const r = await runCmd(cmd, args, { cwd: os.tmpdir(), timeoutMs: 8000 });
    if (r.code !== 0) return null; // spawn errors / missing binaries must not
    // leak their stderr in as a fake "version" string
    const line = (r.stdout || r.stderr).split("\n")[0]?.trim();
    return line || null;
  } catch {
    return null;
  }
}

interface Runtimes {
  python: string | null;
  cpp: string | null;
  java: string | null;
  go: string | null;
  goBin: string; // absolute path when only the fallback location has Go
  ruby: string | null;
}

const GO_FALLBACK_BIN = "/home/z/toolchains/go/bin/go";

let runtimesCache: Promise<Runtimes> | null = null;
function detectRuntimes(): Promise<Runtimes> {
  if (!runtimesCache) {
    runtimesCache = Promise.all([
      versionOf("python3", ["--version"]),
      versionOf("g++", ["-dumpfullversion", "-dumpversion"]),
      versionOf("java", ["--version"]),
      versionOf("ruby", ["--version"]),
      // Go may live in a local toolchain dir rather than the system PATH
      (async () => {
        const sys = await versionOf("go", ["version"]);
        if (sys) return { version: sys, bin: "go" };
        const local = await versionOf(GO_FALLBACK_BIN, ["version"]);
        return local ? { version: local, bin: GO_FALLBACK_BIN } : { version: null, bin: "" };
      })(),
    ]).then(([python, cpp, java, ruby, go]) => ({
      python,
      cpp,
      java,
      ruby,
      go: go.version,
      goBin: go.bin,
    }));
  }
  return runtimesCache;
}

const PY_LIMITS = "-v 2097152 -t 10 -f 51200";
const NATIVE_RUN_LIMITS = "-v 2097152 -t 8 -f 51200";

// The preview gateway in front of this server gives up after roughly 60 s and
// answers with an HTML error page; a browser that then calls res.json() gets
// the cryptic "Unexpected token '<' … is not valid JSON" instead of a real
// result. The AI trace therefore shares one dynamic budget measured from the
// START of the request (compile + run time already spent is subtracted), so
// the whole hybrid (cpp/java/go) response always lands well inside the
// gateway's window. 45 s leaves real headroom for response transmission and
// gateway bookkeeping on top of the worst-case AI wait.
const AI_TOTAL_BUDGET_MS = 45_000;
const AI_ATTEMPT_CAP_MS = 42_000;

/** Reject if the promise has not settled within `ms`. The underlying request
 *  is abandoned rather than aborted (the SDK exposes no signal), which is
 *  fine — its result is simply no longer used. */
function raceTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} timed out after ${Math.round(ms / 1000)}s`)), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

export async function POST(req: NextRequest) {
  let tmp: string | null = null;
  const reqStart = Date.now();
  try {
    const body = (await req.json()) as { code?: string; language?: string };
    const lang = body?.language ?? "";
    const code = body?.code ?? "";
    if (!code || typeof code !== "string") {
      return NextResponse.json({ error: "Missing code" }, { status: 400 });
    }
    if (!AI_LANGUAGES[lang]) {
      return NextResponse.json({ error: "Unsupported language" }, { status: 400 });
    }
    if (code.length > MAX_CODE_CHARS) {
      return NextResponse.json({ error: "Program too large for the sandbox (64 KB max)" }, { status: 413 });
    }

    const runtimes = await detectRuntimes();
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), "cvexec-"));

    // ------------------------------------------------ python: fully real ---
    if (lang === "python") {
      if (!runtimes.python) {
        return NextResponse.json({
          mode: "unavailable",
          language: "python",
          limitations: [
            "No Python runtime is installed on the server, so nothing can be executed here.",
            "The trace below is AI-simulated and may be inaccurate.",
          ],
        });
      }
      const codePath = path.join(tmp, "code.py");
      const eventsPath = path.join(tmp, "events.json");
      await fs.writeFile(codePath, code, "utf8");
      const run = await sandbox(
        tmp,
        `python3 ${JSON.stringify(RUNNER)} ${JSON.stringify(codePath)} ${JSON.stringify(eventsPath)}`,
        16_000,
        PY_LIMITS,
      );
      let doc: RawTraceDoc | null = null;
      try {
        doc = JSON.parse(await fs.readFile(eventsPath, "utf8")) as RawTraceDoc;
      } catch {
        // tracer died before flushing (hard OOM etc.)
      }
      if (!doc) {
        return NextResponse.json(
          {
            error: run.timedOut
              ? "The Python sandbox was terminated before producing a trace (time or memory limit)."
              : "The Python tracer failed to produce a trace.",
            stderr: run.stderr,
          },
          { status: 500 },
        );
      }
      const stdout = (doc.outputs ?? []).map((o) => o.text).join("");
      return NextResponse.json({
        mode: "real",
        language: "python",
        runtime: doc.version ?? runtimes.python,
        stdout,
        stderr: run.stderr,
        exitCode: run.code,
        timedOut: run.timedOut,
        truncated: !!doc.truncated,
        trace: buildTraceFromRealRun(doc, code),
        limitations: [
          "Steps, variable values and console output come from a real CPython run in a sandboxed server process.",
          "The flowchart is reconstructed from the observed run: only paths actually executed appear, and true/false branch labels follow the first/second observed successor.",
          "Traces are capped at 450 events and runs at ~15 s; longer programs are truncated for visualization but the program itself keeps running to completion.",
          "stdin is not connected — input() raises EOFError. File writes are confined to the sandbox directory.",
        ],
      });
    }

    // ------------------------------------------------------ cpp: hybrid ---
    if (lang === "cpp") {
      if (!runtimes.cpp) {
        return NextResponse.json({
          mode: "unavailable",
          language: "cpp",
          limitations: [
            "No C++ compiler is installed on the server, so nothing can be executed here.",
            "The trace below is AI-simulated and may be inaccurate.",
          ],
        });
      }
      await fs.writeFile(path.join(tmp, "main.cpp"), code, "utf8");
      const compile = await sandbox(tmp, "g++ -O0 -std=c++17 -fdiagnostics-color=never -o main main.cpp", 35_000, "");
      if (compile.code !== 0 || compile.stderr.trim()) {
        const firstErr =
          compile.stderr.split("\n").find((l) => /error/i.test(l)) ??
          compile.stderr.split("\n")[0] ??
          "compilation failed";
        const lineMatch = /main\.cpp:(\d+)/.exec(compile.stderr);
        return NextResponse.json({
          mode: "real",
          stage: "compile",
          language: "cpp",
          runtime: `g++ ${runtimes.cpp}`,
          error: { message: firstErr.trim().slice(0, 400), line: lineMatch ? Number(lineMatch[1]) : 0 },
          stderr: compile.stderr,
        });
      }
      const run = await sandbox(tmp, "./main", 12_000, NATIVE_RUN_LIMITS);
      return finishHybrid({ lang, code, runtimes, run, tmp, reqStart });
    }

    // ----------------------------------------------------- java: hybrid ---
    if (lang === "java") {
      if (!runtimes.java) {
        return NextResponse.json({
          mode: "unavailable",
          language: "java",
          limitations: [
            "No Java runtime is installed on the server, so nothing can be executed here.",
            "The trace below is AI-simulated and may be inaccurate.",
          ],
        });
      }
      const clsMatch = /(?:public\s+|final\s+|abstract\s+)*(?:class|interface|enum)\s+([A-Za-z_$][\w$]*)/.exec(code);
      const cls = clsMatch?.[1] ?? "Main";
      await fs.writeFile(path.join(tmp, `${cls}.java`), code, "utf8");
      const run = await sandbox(tmp, `java ${cls}.java`, 22_000, "-t 12");
      if (run.code !== 0 && /error:/i.test(run.stderr)) {
        const firstErr =
          run.stderr.split("\n").find((l) => /error:/i.test(l)) ?? run.stderr.split("\n")[0] ?? "compile failed";
        const lineMatch = new RegExp(`${cls}\\.java:(\\d+)`).exec(run.stderr);
        return NextResponse.json({
          mode: "real",
          stage: "compile",
          language: "java",
          runtime: `OpenJDK ${runtimes.java.split(" ").slice(1, 2).join("")}`,
          error: { message: firstErr.trim().slice(0, 400), line: lineMatch ? Number(lineMatch[1]) : 0 },
          stderr: run.stderr,
        });
      }
      return finishHybrid({ lang, code, runtimes, run, tmp, reqStart });
    }

    // ------------------------------------------------------ go: hybrid ---
    if (lang === "go") {
      if (!runtimes.go) {
        return NextResponse.json({
          mode: "unavailable",
          language: "go",
          limitations: [
            "No Go toolchain is installed on the server, so nothing can be executed here.",
            "The trace below is AI-simulated and may be inaccurate.",
          ],
        });
      }
      await fs.writeFile(path.join(tmp, "main.go"), code, "utf8");
      // a persistent build cache keeps repeat compiles fast; the sandbox tmp
      // dir is deleted after every run, so GOCACHE must live outside of it
      const goRoot = runtimes.goBin.endsWith("/bin/go") ? runtimes.goBin.replace(/\/bin\/go$/, "") : "";
      const compile = await sandbox(
        tmp,
        `${JSON.stringify(runtimes.goBin)} build -o main main.go`,
        75_000,
        "",
        {
          GOCACHE: "/home/z/.cache/cv-go-build",
          GOPATH: "/home/z/.cache/cv-gopath",
          GO111MODULE: "off",
          GOPROXY: "off",
          GOTOOLCHAIN: "local",
          ...(goRoot ? { GOROOT: goRoot } : {}),
        },
      );
      if (compile.code !== 0 || compile.stderr.trim()) {
        const firstErr =
          compile.stderr.split("\n").find((l) => /error|\.go:/i.test(l)) ??
          compile.stderr.split("\n")[0] ??
          "compilation failed";
        const lineMatch = /main\.go:(\d+)/.exec(compile.stderr);
        return NextResponse.json({
          mode: "real",
          stage: "compile",
          language: "go",
          runtime: `Go ${((runtimes.go.match(/go(\d+[\w.]*)/) ?? ["", runtimes.go])[1] ?? runtimes.go)}`,
          error: { message: firstErr.trim().slice(0, 400), line: lineMatch ? Number(lineMatch[1]) : 0 },
          stderr: compile.stderr,
        });
      }
      const run = await sandbox(tmp, "./main", 12_000, "-t 10 -f 51200");
      return finishHybrid({ lang, code, runtimes, run, tmp, reqStart });
    }

    // ------------------------------------------------ ruby: unavailable ---
    return NextResponse.json({
      mode: "unavailable",
      language: "ruby",
      limitations: [
        "No Ruby runtime is installed on the server. The browser normally runs Ruby itself via ruby.wasm (a real WebAssembly interpreter); that runtime could not be loaded.",
        "The trace below is AI-simulated and may deviate from exact language semantics.",
      ],
    });
  } catch (err) {
    console.error("execute error:", err);
    return NextResponse.json({ error: "Execution failed. Please try again." }, { status: 500 });
  } finally {
    if (tmp) {
      fs.rm(tmp, { recursive: true, force: true }).catch(() => {});
    }
  }
}

/** Shared tail for cpp/java: real run done → fetch AI-inferred steps and
 * verify them against the real stdout. */
async function finishHybrid({
  lang,
  code,
  runtimes,
  run,
  tmp,
  reqStart,
}: {
  lang: string;
  code: string;
  runtimes: Runtimes;
  run: RunResult;
  tmp: string;
  reqStart: number;
}) {
  const runtimeLabel =
    lang === "cpp"
      ? `g++ ${runtimes.cpp} (compiled + ran)`
      : lang === "go"
        ? `Go ${((runtimes.go ?? "").match(/go(\d+[\w.]*)/) ?? ["", runtimes.go ?? ""])[1] || runtimes.go} (compiled + ran)`
        : `OpenJDK ${(runtimes.java.match(/(\d+[\d._]*)/) ?? [""])[0] || runtimes.java} (single-file mode)`;
  const base = {
    mode: "hybrid",
    language: lang,
    runtime: runtimeLabel,
    stdout: run.stdout,
    stderr: run.stderr,
    exitCode: run.code,
    timedOut: run.timedOut,
  };

  // build the AI step trace, grounded in the verified stdout. The AI can
  // fail transiently (malformed JSON, truncated response, a flowchart with
  // no steps) even though the program compiled & ran fine. One single
  // attempt is made (NOT parallel retries — measured evidence shows two
  // concurrent generations get throttled and truncate, failing BOTH, while
  // a lone generation almost always completes) with a cap measured from the
  // start of the REQUEST (see AI_TOTAL_BUDGET_MS), so the whole hybrid
  // response always lands well inside the gateway's timeout no matter how
  // long compile + run took. When the attempt fails, the real run's output
  // and exit code are still returned — the UI degrades gracefully instead
  // of surfacing a JSON/gateway error.
  const attemptMs = Math.min(AI_ATTEMPT_CAP_MS, AI_TOTAL_BUDGET_MS - (Date.now() - reqStart));
  let trace: unknown;
  let aiFailure = "AI trace failed";
  if (attemptMs >= 8_000) {
    try {
      // hand the AI the verified stdout so its inferred console lines match
      // the real run instead of drifting
      const attemptRes = await raceTimeout(analyzeTraceAi(code, lang, run.stdout), attemptMs, "AI trace");
      trace = attemptRes.trace;
      if (traceUsable(trace, run.stdout)) {
        aiFailure = null;
      } else {
        const tr = trace as { nodes?: unknown[]; steps?: unknown[]; error?: unknown } | null;
        console.error(
          "AI trace unusable:",
          JSON.stringify({
            nodes: Array.isArray(tr?.nodes) ? tr.nodes.length : typeof tr?.nodes,
            steps: Array.isArray(tr?.steps) ? tr.steps.length : typeof tr?.steps,
            err: tr?.error ?? null,
          }),
        );
        aiFailure = "the AI returned an incomplete trace";
        trace = undefined;
      }
    } catch (e) {
      aiFailure = e instanceof Error ? e.message : "AI trace failed";
      trace = undefined;
    }
  }
  if (!traceUsable(trace, run.stdout)) {
    // real run succeeded but the AI trace could not be built — still return
    // the real output
    return NextResponse.json({
      ...base,
      trace: null,
      aiError: aiFailure,
      limitations: [
        "The program genuinely compiled and ran in a sandbox; its console output and exit code are real.",
        "The AI failed to build a step-by-step trace for this program, so only the real output is available.",
      ],
    });
  }

  // divergence check: compare AI-inferred console output with the real stdout
  const aiOut = ((trace as { steps?: AiStepLite[] })?.steps ?? [])
    .map((s) => s.output)
    .filter((o): o is string => typeof o === "string" && o.length > 0)
    .join("\n");
  // divergence check: compare AI-inferred console output with the real stdout.
  // Faithful traces split real output lines differently depending on print
  // style — endl-style prints produce one inferred output per real line,
  // while cout WITHOUT endl accumulates (partial text per printing step, or
  // one fragment per cout call). Comparing whitespace-collapsed TOKEN
  // sequences is robust to all of those line-splitting variants while still
  // catching wrong values, missing lines and invented output.
  const tokens = (s: string) => s.split(/\s+/).filter((t) => t.length > 0);
  const realTokStr = tokens(run.stdout).join(" ");
  const aiTokens = tokens(aiOut);
  const realTokens = tokens(run.stdout);
  // a single inferred output that reproduces the entire real stdout (the
  // accumulated final line of an accumulating cout loop) also counts as a
  // faithful trace — the AI sometimes emits both the partial fragments and
  // the complete line, which would double-count tokens across steps
  const wholeLineMatch = ((trace as { steps?: AiStepLite[] })?.steps ?? []).some(
    (s) => s.output && tokens(s.output).join(" ") === realTokStr,
  );
  const diverged =
    !wholeLineMatch &&
    (aiTokens.length !== realTokens.length ||
      aiTokens.some((t, i) => t !== realTokens[i]));

  return NextResponse.json({
    ...base,
    trace,
    diverged,
    limitations: [
      "The program genuinely compiled and ran in a sandbox; its console output and exit code are real.",
      diverged
        ? "The AI-inferred output DIVERGED from the real run — trust the real stdout shown in the Output tab."
        : "The AI-inferred step trace matched the real run's stdout.",
      "Step-by-step variable values and the flowchart are inferred, not instrumented — they may deviate from exact language semantics.",
    ],
  });
}
