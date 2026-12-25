// ---------------------------------------------------------------------------
// In-memory job store for AI step-trace generation.
//
// Why jobs? The preview gateway in front of this server gives up after
// roughly 60 s and answers with an HTML error page — the browser then gets
// the cryptic "Unexpected token '<' … is not valid JSON" instead of a result.
// Real AI step-trace generation for the hybrid languages (C++ / Java / Go)
// routinely takes 25–60 s for recursion-heavy programs — right at that cliff
// — so a single-shot request either answers in time or the whole response is
// destroyed by the gateway.
//
// Instead, /api/execute performs the real compile+run, kicks off the AI trace
// as a background job and answers immediately with a jobId. The client polls
// GET /api/trace-ai?id=… every few seconds; every HTTP round-trip is short,
// so no gateway timeout and no truncated JSON is ever possible. Traces for
// slow programs simply take longer to appear, with live progress in the UI.
//
// Jobs live in local process memory (no external cache), expire after 10
// minutes and are cleaned up lazily on every create/poll.
// ---------------------------------------------------------------------------

import { randomUUID } from "crypto";
import { analyzeTraceAi, AiAnalyzeResult } from "@/lib/ai-analyze";
import { getAiClientForUser } from "@/lib/ai-client";

export interface AiJobState {
  id: string;
  status: "pending" | "done" | "error";
  createdAt: number;
  /** Present only when status === "done" and the trace was usable. */
  trace?: unknown;
  /** AI-inferred output vs real stdout token comparison. */
  diverged?: boolean;
  /** Human-readable reason when status === "error". */
  aiError?: string;
}

// Next.js bundles each route handler separately, so a plain module-level Map
// would live in a different instance inside /api/execute than inside
// /api/trace-ai and the job would "vanish" between create and poll. Anchoring
// the store on globalThis guarantees one shared instance per server process.
const GLOBAL_KEY = "__cvAiTraceJobs";
const globalStore = globalThis as unknown as { [GLOBAL_KEY]?: Map<string, AiJobState> };
const JOBS: Map<string, AiJobState> = globalStore[GLOBAL_KEY] ?? new Map();
globalStore[GLOBAL_KEY] = JOBS;

/** Generous wall-clock cap for the WHOLE job. There is no gateway window to
 *  respect here (each poll response is tiny), so slow recursion-heavy
 *  programs get the time they actually need — measured AI generations run
 *  ~40–70 s, so two attempts must fit into this budget. */
const AI_ATTEMPT_CAP_MS = 150_000;

/** Wall-clock cap for the FIRST AI attempt. Keeping it below the total job
 *  cap guarantees the escalated retry (when needed) gets a usable slice of
 *  the remaining budget instead of being starved. */
const ATTEMPT_1_CAP_MS = 70_000;

/** Do not even start the escalated retry unless at least this much of the
 *  job budget remains — a retry that would be killed almost immediately is
 *  worth less than keeping the (clamped) first attempt. */
const RETRY_MIN_BUDGET_MS = 15_000;

const JOB_TTL_MS = 10 * 60 * 1000;
const JOB_MAX_COUNT = 40;

function purgeExpired() {
  const now = Date.now();
  for (const [id, job] of JOBS) {
    if (now - job.createdAt > JOB_TTL_MS) JOBS.delete(id);
  }
  // hard cap: drop the oldest jobs beyond the limit
  if (JOBS.size >= JOB_MAX_COUNT) {
    const sorted = [...JOBS.values()].sort((a, b) => a.createdAt - b.createdAt);
    for (const job of sorted.slice(0, JOBS.size - JOB_MAX_COUNT + 1)) JOBS.delete(job.id);
  }
}

/** Reject if the promise has not settled within `ms`. The underlying AI
 *  request is abandoned rather than aborted (the SDK exposes no signal);
 *  its result is simply no longer used. */
function raceTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} timed out after ${Math.round(ms / 1000)}s`)), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

/** An AI trace is usable only when it has both nodes and execution steps and
 *  no error object — anything else means the simulation attempt failed. A
 *  trace whose steps carry NO output strings is still usable: the divergence
 *  check flags it and the UI points the learner at the real stdout, which
 *  beats throwing the whole (otherwise good) flowchart away. */
export function traceUsable(t: unknown): boolean {
  const tr = t as { nodes?: unknown; steps?: unknown; error?: unknown } | null;
  if (!tr || typeof tr !== "object" || tr.error) return false;
  if (!Array.isArray(tr.nodes) || tr.nodes.length === 0) return false;
  if (!Array.isArray(tr.steps) || tr.steps.length === 0) return false;
  return true;
}

interface AiStepLite {
  output?: string;
}

/** Token-based divergence check: whitespace-collapsed token sequences are
 *  robust to endl-vs-accumulating-cout line-split variants while still
 *  catching wrong values, missing lines and invented output. */
function divergenceOf(trace: unknown, realStdout: string): boolean {
  const steps = ((trace as { steps?: AiStepLite[] })?.steps ?? []) as AiStepLite[];
  const tokens = (s: string) => s.split(/\s+/).filter((t) => t.length > 0);
  const realTokens = tokens(realStdout);
  const realTokStr = realTokens.join(" ");
  const aiOut = steps
    .map((s) => s.output)
    .filter((o): o is string => typeof o === "string" && o.length > 0)
    .join("\n");
  // a single inferred output that reproduces the entire real stdout (the
  // accumulated final line of an accumulating cout loop) also counts as
  // faithful — the AI sometimes emits both fragments and the complete line
  const wholeLineMatch = steps.some((s) => s.output && tokens(s.output).join(" ") === realTokStr);
  if (wholeLineMatch) return false;
  const aiTokens = tokens(aiOut);
  return aiTokens.length !== realTokens.length || aiTokens.some((t, i) => t !== realTokens[i]);
}

export interface AiJobInput {
  code: string;
  language: string;
  /** Verified real stdout from the sandbox run — grounds the AI's output. */
  stdout?: string;
  /** Signed-in user id — used to resolve their BYOK key for this job. */
  userId?: string;
}

/** Kick off an AI step-trace build in the background and return its id at
 *  once. The job settles asynchronously; poll with getAiJob(). */
export function createAiTraceJob(input: AiJobInput): string {
  purgeExpired();
  const id = randomUUID();
  JOBS.set(id, { id, status: "pending", createdAt: Date.now() });
  void runJob(id, input);
  return id;
}

export function getAiJob(id: string): AiJobState | undefined {
  return JOBS.get(id);
}

/** Score an attempt result: lower is better. An unusable trace scores
 *  Infinity (never chosen over a usable one); among usable traces, fewer
 *  pre-clamp steps means the model respected the budget better and the
 *  clamped result preserves more structure. */
function attemptScore(r: AiAnalyzeResult | null): number {
  if (!r || !traceUsable(r.trace)) return Infinity;
  return r.preClampSteps;
}

async function runJob(id: string, input: AiJobInput) {
  const job = JOBS.get(id);
  if (!job) return;
  try {
    const startedAt = Date.now();
    let best: AiAnalyzeResult | null = null;

    // Resolve the user's BYOK key (or ZAI fallback) once for this job.
    const aiClient = input.userId ? await getAiClientForUser(input.userId) : undefined;
    try {
      best = await raceTimeout(
        analyzeTraceAi(input.code, input.language, input.stdout, false, aiClient),
        ATTEMPT_1_CAP_MS,
        "AI trace",
      );
    } catch (e) {
      console.error("AI trace attempt 1 failed:", e instanceof Error ? e.message : e);
    }

    // Escalated retry: when the first attempt blew the step budget (the model
    // unrolled loops / recursion into 40+ steps, which the clamp then flattens
    // into a structureless graph) or was unusable, ask once more with a strict
    // budget correction. Chosen only if it scores better than attempt 1.
    if (best === null || best.oversized || !traceUsable(best.trace)) {
      const remaining = AI_ATTEMPT_CAP_MS - (Date.now() - startedAt);
      if (remaining >= RETRY_MIN_BUDGET_MS) {
        try {
          const retry = await raceTimeout(
            analyzeTraceAi(input.code, input.language, input.stdout, true, aiClient),
            remaining,
            "AI trace retry",
          );
          if (attemptScore(retry) <= attemptScore(best)) best = retry;
        } catch (e) {
          console.error("AI trace retry failed:", e instanceof Error ? e.message : e);
        }
      }
    }

    const trace = best?.trace;
    if (!traceUsable(trace)) {
      const tr = trace as { nodes?: unknown[]; steps?: unknown[]; error?: unknown } | null;
      console.error(
        "AI trace unusable:",
        JSON.stringify({
          nodes: Array.isArray(tr?.nodes) ? tr.nodes.length : typeof tr?.nodes,
          steps: Array.isArray(tr?.steps) ? tr.steps.length : typeof tr?.steps,
          err: tr?.error ?? null,
        }),
      );
      job.status = "error";
      job.aiError = "the AI returned an incomplete trace";
      return;
    }
    job.status = "done";
    job.trace = trace;
    job.diverged = divergenceOf(trace, input.stdout ?? "");
  } catch (e) {
    job.status = "error";
    job.aiError = e instanceof Error ? e.message : "AI trace failed";
    console.error("AI trace job failed:", job.aiError);
  }
}
