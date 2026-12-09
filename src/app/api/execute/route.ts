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
//   go/ruby: no runtime in this environment → mode "unavailable" so the
//            client can fall back to pure AI simulation and label it as such.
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
): Promise<RunResult> {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin",
    HOME: tmp,
    TMPDIR: tmp,
    LANG: "C.UTF-8",
    PYTHONDONTWRITEBYTECODE: "1",
    PYTHONUNBUFFERED: "1",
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

interface AiStepLite {
  output?: string;
}

async function versionOf(cmd: string, args: string[]): Promise<string | null> {
  try {
    const r = await runCmd(cmd, args, { cwd: os.tmpdir(), timeoutMs: 8000 });
    const line = (r.stdout || r.stderr).split("\n")[0]?.trim();
    return line || null;
  } catch {
    return null;
  }
}

let runtimesCache: Promise<Record<string, string | null>> | null = null;
function detectRuntimes() {
  if (!runtimesCache) {
    runtimesCache = Promise.all([
      versionOf("python3", ["--version"]),
      versionOf("g++", ["-dumpfullversion", "-dumpversion"]),
      versionOf("java", ["--version"]),
      versionOf("go", ["version"]),
      versionOf("ruby", ["--version"]),
    ]).then(([python, cpp, java, go, ruby]) => ({ python, cpp, java, go, ruby }));
  }
  return runtimesCache;
}

const PY_LIMITS = "-v 2097152 -t 10 -f 51200";
const NATIVE_RUN_LIMITS = "-v 2097152 -t 8 -f 51200";

export async function POST(req: NextRequest) {
  let tmp: string | null = null;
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
      return finishHybrid({ lang, code, runtimes, run, tmp });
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
      return finishHybrid({ lang, code, runtimes, run, tmp });
    }

    // --------------------------------------------- go / ruby: unavailable ---
    const label = lang === "go" ? "Go" : "Ruby";
    return NextResponse.json({
      mode: "unavailable",
      language: lang,
      limitations: [
        `No ${label} runtime is installed in this environment, so the program cannot be executed for real.`,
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
}: {
  lang: string;
  code: string;
  runtimes: Record<string, string | null>;
  run: RunResult;
  tmp: string;
}) {
  const runtimeLabel =
    lang === "cpp"
      ? `g++ ${runtimes.cpp} (compiled + ran)`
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

  let trace: unknown;
  try {
    trace = (await analyzeTraceAi(code, lang)).trace;
  } catch (e) {
    // real run succeeded but AI inference failed — still return the real output
    const message = e instanceof Error ? e.message : "AI trace failed";
    return NextResponse.json({
      ...base,
      trace: null,
      aiError: message,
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
  const diverged = normOut(aiOut) !== normOut(run.stdout);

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
