"use client";

// ---------------------------------------------------------------------------
// VizStatusStrip — the at-a-glance visual clue for "did the code visualize
// successfully or not", for EVERY language. Rendered right under the
// Visualize button so the outcome of each run is unmistakable:
//
//   emerald ✓  Successfully visualized  (steps · flowchart nodes · output)
//   amber  !  Visualized with a runtime error / truncated trace / AI caveat
//   rose   ✗  Could not visualize       (parse / compile / analysis error)
//   neutral …  run in progress
//
// Each strip also carries an "engine chip" naming exactly what produced the
// trace for the current language (built-in interpreter, Pyodide, ruby.wasm,
// g++ hybrid, AI simulation, SQL engine …) so learners always know how much
// to trust what they see.
// ---------------------------------------------------------------------------

import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  CircleDot,
  Database,
  FlaskConical,
  Loader2,
  Network,
  XCircle,
} from "lucide-react";

export type ExecMode = "real" | "hybrid" | "simulated";

export interface StripExecInfo {
  mode: ExecMode;
  runtime?: string;
  diverged?: boolean;
  timedOut?: boolean;
  truncated?: boolean;
}

export interface StripResult {
  parseError?: { message: string; line: number };
  runtimeError?: { message: string; line: number };
  steps?: unknown[];
  flow?: { nodes: { size: number } } | null;
}

export interface VizStatusStripProps {
  analyzing: boolean;
  statusText: string | null; // wasm/compile progress line while analyzing
  language: string;
  result: StripResult | null;
  hasResult: boolean;
  execInfo: StripExecInfo | null;
  isSql: boolean;
  hasDom: boolean;
  outputCount: number;
}

/** Human label for whatever produced the trace of this language. */
function engineChip(
  language: string,
  isSql: boolean,
  execInfo: StripExecInfo | null,
): { label: string; tone: "real" | "hybrid" | "sim" } {
  if (isSql) return { label: "Built-in SQL engine", tone: "real" };
  if (language === "javascript") return { label: "Built-in JS interpreter", tone: "real" };
  const mode = execInfo?.mode ?? "real";
  if (language === "python") {
    if (mode === "simulated") return { label: "AI simulation", tone: "sim" };
    return { label: `Real CPython${execInfo?.runtime ? ` · ${execInfo.runtime}` : " (Pyodide)"}`, tone: "real" };
  }
  if (language === "ruby") {
    if (mode === "simulated") return { label: "AI simulation", tone: "sim" };
    return { label: `Real Ruby VM${execInfo?.runtime ? ` · ${execInfo.runtime}` : " (ruby.wasm)"}`, tone: "real" };
  }
  if (language === "cpp") {
    return mode === "hybrid"
      ? { label: `Real g++ run + AI steps${execInfo?.runtime ? ` · ${execInfo.runtime}` : ""}`, tone: "hybrid" }
      : mode === "simulated"
        ? { label: "AI simulation", tone: "sim" }
        : { label: `Real g++${execInfo?.runtime ? ` · ${execInfo.runtime}` : ""}`, tone: "real" };
  }
  if (language === "java") {
    return mode === "hybrid"
      ? { label: "Real OpenJDK run + AI steps", tone: "hybrid" }
      : mode === "simulated"
        ? { label: "AI simulation", tone: "sim" }
        : { label: "Real OpenJDK run", tone: "real" };
  }
  if (language === "go") {
    return mode === "hybrid"
      ? { label: "Real Go run + AI steps", tone: "hybrid" }
      : mode === "simulated"
        ? { label: "AI simulation", tone: "sim" }
        : { label: "Real Go run", tone: "real" };
  }
  return { label: mode === "simulated" ? "AI simulation" : "Real run", tone: mode === "simulated" ? "sim" : mode };
}

function chipTone(tone: "real" | "hybrid" | "sim"): string {
  if (tone === "real") return "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200";
  if (tone === "hybrid") return "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200";
  return "bg-zinc-200 text-zinc-600 dark:bg-zinc-700 dark:text-zinc-300";
}

const SHELL =
  "flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border px-3 py-2 text-xs font-medium";

export function VizStatusStrip({
  analyzing,
  statusText,
  language,
  result,
  hasResult,
  execInfo,
  isSql,
  hasDom,
  outputCount,
}: VizStatusStripProps) {
  // running — neutral progress clue
  if (analyzing) {
    return (
      <div className={`${SHELL} border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900/60 dark:text-zinc-300`} role="status" aria-live="polite">
        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-emerald-600 dark:text-emerald-400" aria-hidden />
        <span>{statusText ?? `Visualizing your ${language}…`}</span>
      </div>
    );
  }

  const chip = engineChip(language, isSql, execInfo);

  // failure — parse / compile / analysis error: nothing was visualized
  if (result?.parseError) {
    // a runtime label ending in "(compiled + ran)" proves the program itself
    // was fine — the parseError then came from building the AI step trace,
    // not from the compiler, so don't blame the compiler for it
    const ranForReal = !!execInfo?.runtime?.includes("(compiled + ran)");
    const what = ranForReal
      ? "Your program compiled & ran successfully (its real output is in the Output tab), but the AI step-trace failed"
      : isSql
        ? "SQL engine rejected the script"
        : language === "cpp" || language === "java" || language === "go"
          ? "The real compiler rejected this program"
          : "The parser could not read this code";
    return (
      <div className={`${SHELL} border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300`} role="alert" aria-live="assertive">
        <XCircle className="h-4 w-4 shrink-0" aria-hidden />
        <span>
          <strong>Not visualized.</strong> {what}
          {result.parseError.line > 0 ? ` — line ${result.parseError.line}: ` : " — "}
          {result.parseError.message}
          {ranForReal ? " Press Visualize to try building the trace again." : ""}
        </span>
      </div>
    );
  }

  // failure — the run finished but produced zero steps to visualize
  if (hasResult && !result?.runtimeError && (result?.steps?.length ?? 0) === 0) {
    return (
      <div className={`${SHELL} border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300`} role="alert">
        <XCircle className="h-4 w-4 shrink-0" aria-hidden />
        <span>
          <strong>Not visualized.</strong> The {chip.label.toLowerCase()} ran but produced no steps to visualize.
        </span>
      </div>
    );
  }

  // partial — steps exist but a runtime error stopped the run midway
  if (result?.runtimeError) {
    const n = result.steps?.length ?? 0;
    return (
      <div className={`${SHELL} border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300`} role="status">
        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
        <span>
          <strong>Visualized with a runtime error.</strong> {n} step{n === 1 ? "" : "s"} traced, then it crashed
          {result.runtimeError.line > 0 ? ` at line ${result.runtimeError.line}` : ""}: {result.runtimeError.message}
        </span>
      </div>
    );
  }

  // success — full flowchart + steps (also the SQL "tables + steps" case)
  if (hasResult && (result?.steps?.length ?? 0) > 0) {
    const nodeCount = result?.flow?.nodes?.size ?? 0;
    const warnings: string[] = [];
    if (execInfo?.mode === "simulated") warnings.push("AI-simulated trace — may deviate from exact semantics");
    if (execInfo?.mode === "hybrid") warnings.push("steps are AI-inferred");
    if (execInfo?.diverged) warnings.push("AI output diverged — trust the Output tab");
    if (execInfo?.timedOut) warnings.push("run hit the time limit");
    if (execInfo?.truncated) warnings.push("trace truncated");

    return (
      <div
        className={`${SHELL} ${
          warnings.length > 0
            ? "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
            : "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
        }`}
        role="status"
        aria-live="polite"
        data-testid="viz-status"
      >
        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
        <span>
          <strong>Successfully visualized.</strong> {result?.steps?.length ?? 0} steps
          {!isSql && nodeCount > 0 && (
            <>
              {" · "}
              <Network className="inline h-3 w-3" aria-hidden /> {nodeCount} flowchart nodes
            </>
          )}
          {outputCount > 0 && (
            <>
              {" · "}
              <CircleDot className="inline h-3 w-3" aria-hidden /> {outputCount} output line{outputCount === 1 ? "" : "s"}
            </>
          )}
          {hasDom && " · DOM tracked"}
        </span>
        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${chipTone(chip.tone)}`}>
          {isSql ? <Database className="h-3 w-3" aria-hidden /> : chip.tone === "real" ? <CheckCircle2 className="h-3 w-3" aria-hidden /> : chip.tone === "hybrid" ? <FlaskConical className="h-3 w-3" aria-hidden /> : <Bot className="h-3 w-3" aria-hidden />}
          {chip.label}
        </span>
        {warnings.map((w) => (
          <span key={w} className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-900/60 dark:text-amber-200">
            <AlertTriangle className="h-3 w-3" aria-hidden />
            {w}
          </span>
        ))}
      </div>
    );
  }

  return null;
}
