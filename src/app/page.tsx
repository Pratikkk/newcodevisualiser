"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { compileAndTrace, CompileResult, ExecStep } from "@/lib/interpreter";
import { sqlToCompileResult, SqlRunResult } from "@/lib/sql-engine";
import { aiTraceToResult } from "@/lib/ai-trace";
import { buildTraceFromRealRun, RawTraceDoc } from "@/lib/trace-graph";
import {
  runPythonWasm,
  WasmUnavailableError as PythonWasmUnavailableError,
} from "@/lib/runtime/pyodide-runner";
import {
  runRubyWasm,
  WasmUnavailableError as RubyWasmUnavailableError,
} from "@/lib/runtime/ruby-wasm-runner";
import { SAMPLES, LANGUAGES } from "@/lib/samples";
import { detectLanguage, confidenceLabel } from "@/lib/detect-language";
import { makePrediction, PredictQuestion } from "@/lib/predict";
import { buildShareUrl, decodeShare } from "@/lib/share";
import { buildReportMarkdown, downloadMarkdown } from "@/lib/report";
import { analyzeComplexity, ComplexityReport } from "@/lib/complexity";
import { computeVisualState } from "@/lib/visual-state";
import { STEP_FILTERS, StepFilterKey, applyStepFilter, nearestFiltered } from "@/lib/graph-scale";
import { classifyStepSound, sfx } from "@/lib/sounds";
import { copyText, downloadText } from "@/lib/csv";
import { loadSrs, reviewStats } from "@/lib/srs";
import {
  addRecentSnippet,
  loadRecentSnippets,
  persistRecentSnippets,
  removeRecentSnippet,
  type RecentSnippet,
} from "@/lib/recent-snippets";
import { Bug, Key } from "lucide-react";
import { VarHistory } from "@/components/visualizer/VarHistory";
import { useToast } from "@/hooks/use-toast";
import { FlowChartCanvas } from "@/components/visualizer/FlowChartCanvas";
import { CodeEditor } from "@/components/visualizer/CodeEditor";
import { AiTutorPanel } from "@/components/visualizer/AiTutorPanel";
import { CallStackPanel } from "@/components/visualizer/CallStackPanel";
import { RecursionTreePanel } from "@/components/visualizer/RecursionTreePanel";
import { MemoryPanel } from "@/components/visualizer/MemoryPanel";
import { DataStructuresPanel } from "@/components/visualizer/DataStructuresPanel";
import { DomPanel } from "@/components/visualizer/DomPanel";
import { VizStatusStrip } from "@/components/visualizer/VizStatusStrip";
import { PredictionOverlay } from "@/components/visualizer/PredictionOverlay";
import { QuizPanel } from "@/components/visualizer/QuizPanel";
import { BugHuntPanel } from "@/components/visualizer/BugHuntPanel";
import { SqlTablesView } from "@/components/visualizer/SqlTablesView";
import { ComplexityPanel } from "@/components/visualizer/ComplexityPanel";
import { TimelineScrubber } from "@/components/visualizer/TimelineScrubber";
import { StepCompareDialog } from "@/components/visualizer/StepCompareDialog";
import { ChartsPanel } from "@/components/visualizer/ChartsPanel";
import { SchemaDesigner } from "@/components/visualizer/SchemaDesigner";
import { SqlOutputPanel } from "@/components/visualizer/SqlOutputPanel";
import { SqlLearnPanel } from "@/components/visualizer/SqlLearnPanel";
import { ProgressPanel } from "@/components/visualizer/ProgressPanel";
import { CommandPalette, type PaletteCommand } from "@/components/visualizer/CommandPalette";
import { RecentSnippets } from "@/components/visualizer/RecentSnippets";
import { ThemeToggle } from "@/components/theme-toggle";
import {
  applyEvents,
  getDailyChallenge,
  levelForXp,
  loadLearning,
  saveLearning,
  todayISO,
  EMPTY_LEARNING,
  type LearningState,
  type XpEvent,
} from "@/lib/learning";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  ChevronsRight,
  RotateCcw,
  Workflow,
  Sparkles,
  MousePointerClick,
  AlertTriangle,
  AudioLines,
  Code2,
  Loader2,
  Target,
  Check,
  X,
  Flame,
  CircleDot,
  HelpCircle,
  History,
  Keyboard,
  Share2,
  BarChart3,
  FileDown,
  Repeat,
  Layers,
  Volume2,
  VolumeX,
  Gauge,
  Wand2,
  Table2,
  GraduationCap,
  Flag,
  Clock,
  ClipboardCopy,
  Download,
  Eraser,
  Maximize2,
  Minimize2,
  ChevronLeft,
  ChevronRight,
  WrapText,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  PanelTopClose,
  PanelTopOpen,
  Command as CommandIcon,
  ChevronFirst,
  ChevronLast,
  Sun,
  SunMoon,
  Moon,
  Terminal,
  Brain,
  Eye,
  ListTree,
  Timer,
  LineChart,
  Languages as LanguagesIcon,
  CircleCheck,
  FlaskConical,
  Bot,
  Bookmark,
  ArrowLeftRight,
} from "lucide-react";
import { useTheme } from "next-themes";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

const SPEEDS = [
  { value: "900", label: "0.5x" },
  { value: "420", label: "1x" },
  { value: "180", label: "2x" },
  { value: "70", label: "5x" },
];

// binary-search helpers over the sorted per-step output indices: O(log k)
// instead of a full scan (long traces can hold thousands of print steps)
function hasIndexAfter(sorted: number[], v: number): boolean {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] <= v) lo = mid + 1;
    else hi = mid;
  }
  return lo < sorted.length;
}

function hasIndexBefore(sorted: number[], v: number): boolean {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < v) lo = mid + 1;
    else hi = mid;
  }
  return lo > 0;
}


const SHORTCUTS = [
  { keys: "Ctrl/⌘ + K", label: "Command palette" },
  { keys: "Space", label: "Play / pause" },
  { keys: "→", label: "Next step" },
  { keys: "←", label: "Previous step" },
  { keys: "Shift + →", label: "Jump 5 steps forward" },
  { keys: "Shift + ←", label: "Jump 5 steps back" },
  { keys: "Home", label: "Jump to first step" },
  { keys: "End", label: "Jump to last step" },
  { keys: "[", label: "Previous console output" },
  { keys: "]", label: "Next console output" },
  { keys: "B", label: "Toggle breakpoint at current line" },
  { keys: "L", label: "Toggle loop playback" },
  { keys: "N", label: "Toggle voice narration" },
  { keys: "S", label: "Toggle sound effects" },
  { keys: "F", label: "Toggle focus mode" },
  { keys: "M", label: "Bookmark / unbookmark current step" },
  { keys: "H", label: "Toggle execution heatmap" },
  { keys: "C", label: "Compare two steps (variable diff)" },
  { keys: "- / +", label: "Slower / faster playback" },
  { keys: "Ctrl/⌘ + Enter", label: "Visualize code" },
  { keys: "?", label: "Show this help" },
];

const LANG_HINTS: Record<string, string> = {
  javascript: "Supports let/const, if/else, while/for, functions, arrays, console.log",
  python: "Real runtime: executed by CPython (WebAssembly) in your browser — real steps, values & output",
  cpp: "Hybrid: real g++ compile + run (genuine output), AI-inferred step trace",
  java: "Hybrid: real OpenJDK run (genuine output), AI-inferred step trace",
  go: "Hybrid: real Go compile + run (genuine output), AI-inferred step trace",
  ruby: "Real runtime: executed by the Ruby VM (WebAssembly) in your browser — real steps, values & output",
  sql: "Runs in a mini in-browser database: CREATE TABLE, INSERT, SELECT, UPDATE, DELETE, DROP",
};

/** How the last visualization for a non-JS/SQL language was produced. */
type ExecMode = "real" | "hybrid" | "simulated";
interface ExecInfo {
  mode: ExecMode;
  language?: string;
  runtime?: string;
  limitations?: string[];
  diverged?: boolean;
  stdout?: string;
  timedOut?: boolean;
  truncated?: boolean;
}

// collapsed-pane grid templates, keyed by `${left}${center}${right}` (1 = collapsed)
const PANE_GRID: Record<string, string> = {
  "000": "xl:grid-cols-[360px_minmax(0,1fr)_420px]",
  "001": "xl:grid-cols-[360px_minmax(0,1fr)_44px]",
  "010": "xl:grid-cols-[360px_44px_420px]",
  "011": "xl:grid-cols-[360px_44px_44px]",
  "100": "xl:grid-cols-[44px_minmax(0,1fr)_420px]",
  "101": "xl:grid-cols-[44px_minmax(0,1fr)_44px]",
  "110": "xl:grid-cols-[44px_44px_420px]",
  "111": "xl:grid-cols-[44px_44px_44px]",
};

// slim collapsed pane: horizontal bar on mobile, full-height vertical rail on xl
function PaneRail({
  side,
  label,
  icon,
  onExpand,
}: {
  side: "left" | "center" | "right";
  label: string;
  icon: ReactNode;
  onExpand: () => void;
}) {
  const ExpandIcon =
    side === "left" ? PanelLeftOpen : side === "right" ? PanelRightOpen : PanelTopOpen;
  return (
    <div className="flex flex-row items-center gap-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-2 shadow-sm xl:h-[calc(100vh-8.5rem)] xl:flex-col xl:items-center xl:gap-3 xl:px-0 xl:py-3">
      <Button
        variant="ghost"
        size="icon"
        className="h-8 w-8 shrink-0 text-zinc-500 dark:text-zinc-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 hover:text-emerald-700 dark:hover:text-emerald-300"
        onClick={onExpand}
        aria-label={`Expand ${label} pane`}
        title={`Expand ${label} pane`}
      >
        <ExpandIcon className="h-4 w-4" />
      </Button>
      <span className="shrink-0 text-zinc-400 dark:text-zinc-500" aria-hidden>
        {icon}
      </span>
      <button
        onClick={onExpand}
        className="text-[11px] font-semibold uppercase tracking-widest text-zinc-400 dark:text-zinc-500 transition-colors hover:text-emerald-600 dark:hover:text-emerald-400 xl:rotate-180 xl:[writing-mode:vertical-rl]"
        aria-label={`Expand ${label} pane`}
        title={`Expand ${label} pane`}
      >
        {label}
      </button>
    </div>
  );
}

const CODE_EXT: Record<string, string> = {
  javascript: "js",
  python: "py",
  cpp: "cpp",
  java: "java",
  go: "go",
  ruby: "rb",
  sql: "sql",
};

const KNOWN_LANGS = new Set(LANGUAGES.map((l) => l.id));
const langLabel = (id: string) => LANGUAGES.find((l) => l.id === id)?.label ?? id;

/** zero-state review stats used before mount (keeps SSR and client match) */
const EMPTY_REVIEW = { total: 0, dueNow: 0, mastered: 0, learning: 0, nextDueInDays: -1 };

/** summary of one completed visualization, used for the run-to-run diff */
type RunStats = {
  language: string;
  steps: number;
  outputLines: number;
  outputText: string;
  estimate: string | null;
  at: number;
};

/** Reply shape shared by /api/execute and /api/analyze. Loose on purpose —
 *  the two endpoints return several mutually exclusive variants. */
interface SandboxReply {
  mode?: string;
  stage?: string;
  error?: unknown;
  runtime?: string;
  limitations?: string[];
  diverged?: boolean;
  stdout?: string;
  timedOut?: boolean;
  truncated?: boolean;
  trace?: unknown;
  aiError?: string;
  /** Hybrid languages (C++/Java/Go): the AI step trace is built in the
   *  background; poll /api/trace-ai?id=… until it settles. */
  traceJobId?: string;
}

/** Settled snapshot of an AI trace job, as polled from GET /api/trace-ai. */
interface AiTraceJobReply {
  status: "pending" | "done" | "error" | "missing";
  trace?: unknown;
  diverged?: boolean;
  aiError?: string;
}

/** Poll a background AI trace job until it settles. Every poll is a short
 *  GET, so the preview gateway's ~60 s window is never at risk no matter how
 *  long the AI generation actually takes (recursion-heavy programs need
 *  25–60 s — impossible to fit in a single request). A transient poll
 *  failure (hiccup, HTML error page from a proxy) is retried — only the job
 *  lifecycle itself or the overall deadline end the loop. */
async function pollAiTraceJob(
  jobId: string,
  signal?: AbortSignal,
): Promise<AiTraceJobReply> {
  const deadline = Date.now() + 240_000;
  while (Date.now() < deadline) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    await new Promise((r) => setTimeout(r, 2_500));
    try {
      const res = await fetch(`/api/trace-ai?id=${encodeURIComponent(jobId)}`, { signal });
      const data = (await res.json()) as AiTraceJobReply | null;
      if (data && (data.status === "done" || data.status === "error" || data.status === "missing")) {
        return data;
      }
    } catch (e) {
      // aborted — propagate; any other poll hiccup just delays the next try
      if (e instanceof DOMException && e.name === "AbortError") throw e;
    }
  }
  return { status: "error", aiError: "AI trace timed out" };
}

/** POST JSON and parse the reply defensively. When a sandbox request outlives
 *  the preview gateway's ~60 s window, the gateway answers with an HTML error
 *  page — a naive res.json() then throws the cryptic "Unexpected token '<' …
 *  is not valid JSON". Parsing the text ourselves lets us surface a clear,
 *  actionable message instead. */
async function postSandboxJson(
  url: string,
  payload: { code: string; language: string },
  signal?: AbortSignal,
): Promise<{ ok: boolean; data: SandboxReply }> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  });
  const text = await res.text();
  let data: SandboxReply;
  try {
    data = JSON.parse(text) as SandboxReply;
  } catch {
    throw new Error(
      "The request did not finish in time — the server returned an error page instead of a result. Press Retry to run it again; the first run of a program is the slowest because the step trace must be built from scratch.",
    );
  }
  return { ok: res.ok, data };
}

export default function Home() {
  const [language, setLanguage] = useState<string>("javascript");
  // start with the user's own code (empty editor); examples are one click away
  const [code, setCode] = useState<string>("");
  const [result, setResult] = useState<CompileResult | null>(null);
  const [sqlRun, setSqlRun] = useState<SqlRunResult | null>(null);
  const [vizCode, setVizCode] = useState<string>("");
  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speedMs, setSpeedMs] = useState(420);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  // status line while a WebAssembly runtime is downloading/starting
  const [wasmStatus, setWasmStatus] = useState<string | null>(null);
  const [analyzeError, setAnalyzeError] = useState("");
  const [execInfo, setExecInfo] = useState<ExecInfo | null>(null);
  // in-flight execution control: re-clicking Visualize cancels the current run
  // and starts the new one; the Stop button cancels without restarting
  const execAbortRef = useRef<AbortController | null>(null);
  const lastRunRef = useRef<{ src: string; lang: string } | null>(null);
  // run-to-run comparison: stats of the previous and current successful run
  const [prevRunStats, setPrevRunStats] = useState<RunStats | null>(null);
  const [lastRunStats, setLastRunStats] = useState<RunStats | null>(null);
  const isSql = language === "sql";
  const runsLocally = language === "javascript" || isSql;
  const [predictMode, setPredictMode] = useState(false);
  const [pendingQ, setPendingQ] = useState<PredictQuestion | null>(null);
  const [predScore, setPredScore] = useState({ correct: 0, wrong: 0, streak: 0, best: 0 });
  const [breakpoints, setBreakpoints] = useState<Set<number>>(new Set());
  const [pausedByBreakpoint, setPausedByBreakpoint] = useState(false);
  // trace filter: which kinds of steps next/prev/play land on ("all" = every step)
  const [stepFilter, setStepFilter] = useState<StepFilterKey>("all");
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const { setTheme } = useTheme();
  const [schemaOpen, setSchemaOpen] = useState(false);
  // query history: last SQL scripts that were actually run (persisted)
  const [sqlHistory, setSqlHistory] = useState<string[]>([]);
  const [recentSnips, setRecentSnips] = useState<RecentSnippet[]>([]);
  const [loop, setLoop] = useState(false);
  const [narrate, setNarrate] = useState(false);
  const [sfxOn, setSfxOn] = useState(true);
  const [focusMode, setFocusMode] = useState(false);
  const [wrapOutput, setWrapOutput] = useState(true);
  const [restored, setRestored] = useState(false);
  // execution heatmap: per-line execution frequency, drawn in the editor gutter
  const [showHeat, setShowHeat] = useState(false);
  // step bookmarks: user-pinned steps (amber markers on the timeline)
  const [bookmarks, setBookmarks] = useState<Set<number>>(new Set());
  const [compareOpen, setCompareOpen] = useState(false);

  // ------------------------- collapsible panes -------------------------
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [centerCollapsed, setCenterCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  useEffect(() => {
    try {
      const read = (k: string) => localStorage.getItem(k) === "1";
      setLeftCollapsed(read("cv-pane-left"));
      setCenterCollapsed(read("cv-pane-center"));
      setRightCollapsed(read("cv-pane-right"));
    } catch {}
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem("cv-pane-left", leftCollapsed ? "1" : "0");
    } catch {}
  }, [leftCollapsed]);
  useEffect(() => {
    try {
      localStorage.setItem("cv-pane-center", centerCollapsed ? "1" : "0");
    } catch {}
  }, [centerCollapsed]);
  useEffect(() => {
    try {
      localStorage.setItem("cv-pane-right", rightCollapsed ? "1" : "0");
    } catch {}
  }, [rightCollapsed]);
  const outputRef = useRef<HTMLDivElement>(null);
  const { toast } = useToast();

  // ------------------------- learning & engagement -------------------------
  const [sideTab, setSideTab] = useState("vars");
  // attention dot on the Learn tab: shown until the user opens it once (SQL mode)
  const [learnUnseen, setLearnUnseen] = useState(false);
  useEffect(() => {
    setLearnUnseen(
      typeof window !== "undefined" &&
        window.localStorage.getItem("cv_sqllearn_seen") !== "1"
    );
  }, []);
  useEffect(() => {
    if (sideTab === "sqllearn" && learnUnseen) {
      setLearnUnseen(false);
      window.localStorage.setItem("cv_sqllearn_seen", "1");
    }
  }, [sideTab, learnUnseen]);
  const [learning, setLearning] = useState<LearningState>(EMPTY_LEARNING);
  const learningRef = useRef(learning);
  learningRef.current = learning;

  // spaced-repetition stats: bumped whenever a review lands or after mount
  // (cards live in localStorage, so they are read client-side only — gated
  // behind `srsMounted` so the first client render matches the server HTML)
  const [srsMounted, setSrsMounted] = useState(false);
  const [srsTick, setSrsTick] = useState(0);
  const refreshSrs = useCallback(() => setSrsTick((t) => t + 1), []);
  const review = useMemo(
    () => (srsMounted ? reviewStats(loadSrs()) : EMPTY_REVIEW),
    [srsMounted, srsTick],
  );
  useEffect(() => {
    setSrsMounted(true);
  }, []);

  // apply XP events, persist progress and toast achievements / level ups
  const award = useCallback(
    (events: XpEvent[]) => {
      if (events.length === 0) return;
      const res = applyEvents(learningRef.current, events);
      learningRef.current = res.state;
      setLearning(res.state);
      saveLearning(res.state);
      if (res.unlockedAchievements.length > 0) {
        toast({
          title:
            res.unlockedAchievements.length === 1
              ? `Achievement unlocked: ${res.unlockedAchievements[0].title}`
              : `${res.unlockedAchievements.length} achievements unlocked!`,
          description: res.unlockedAchievements.map((a) => a.title).join(" · "),
        });
      } else if (res.leveledUpTo) {
        toast({
          title: `Level up — you are now level ${res.leveledUpTo}`,
          description: `+${res.gainedXp} XP earned. Keep exploring to level up again.`,
        });
      }
    },
    [toast],
  );

  // restore saved learning progress after mount (no SSR data, so no
  // hydration mismatch). The ref is updated synchronously here because the
  // draft-restore effect below may call visualize() → award() before the
  // setLearning state update has re-rendered.
  useEffect(() => {
    const loaded = loadLearning();
    learningRef.current = loaded;
    setLearning(loaded);
    try {
      const saved = JSON.parse(localStorage.getItem("codelens-sql-history") ?? "[]");
      if (Array.isArray(saved)) setSqlHistory(saved.filter((s) => typeof s === "string").slice(0, 10));
    } catch {
      /* corrupted history — start fresh */
    }
    setRecentSnips(loadRecentSnippets());
    try {
      const tab = localStorage.getItem("cv-side-tab");
      if (typeof tab === "string" && tab) setSideTab(tab);
    } catch {
      /* storage unavailable */
    }
  }, []);

  const steps = useMemo(() => result?.steps ?? [], [result]);
  const flow = result?.flow;
  // trace-filter navigation: indices of the steps the filter lets through
  // (memoized per [steps, filter, flow] — never recomputed per playback step)
  const filteredStepIdxs = useMemo(
    () => applyStepFilter(steps, stepFilter, flow ?? undefined),
    [steps, stepFilter, flow],
  );
  const currentStep = steps.length > 0 ? steps[Math.min(stepIdx, steps.length - 1)] : null;

  /** Render a RawTraceDoc captured by a real (WASM or server) run. */
  const applyRealTrace = useCallback((doc: RawTraceDoc, src: string, lang: string) => {
    setResult(aiTraceToResult(buildTraceFromRealRun(doc, src)));
    const isPy = lang === "python";
    setExecInfo({
      mode: "real",
      language: lang,
      runtime: doc.version,
      limitations: [
        isPy
          ? "Steps, variable values and console output come from a real CPython (Pyodide) run inside your browser via WebAssembly."
          : "Steps, variable values and console output come from a real Ruby VM (ruby.wasm) run inside your browser via WebAssembly.",
        "The flowchart is reconstructed from the observed run: only paths actually executed appear, and true/false branch labels follow the first/second observed successor.",
        ...(isPy
          ? ["Traces are capped at 450 events; stdin is not connected, so input() raises EOFError."]
          : [
              "Execution runs synchronously in the page: a truly endless loop stops at the 450-event trace cap instead of hanging forever.",
              "stdin is not connected (gets returns nil) and the Ruby standard library is not bundled.",
            ]),
      ],
      stdout: doc.outputs.map((o) => o.text).join(""),
      truncated: doc.truncated,
    });
  }, []);

  /** Map a background AI trace failure to a learner-appropriate message. */
  const aiTraceFailureMessage = useCallback((raw: string, ranOk: boolean): string => {
    return /401|403|token|auth/i.test(raw)
      ? "The program compiled and ran successfully, but the AI step-trace service is temporarily unavailable, so the flowchart could not be built. Press Retry in a moment, or switch to JavaScript / Python / Ruby (they trace without AI) while it recovers."
      : /timeout/i.test(raw) && ranOk
        ? "Your program compiled and ran successfully — its real output is in the Output tab. Building the step trace took longer than the server's time budget, so it was cut off. Press Retry to try again."
        : /network|fetch|timeout/i.test(raw)
          ? "The AI step-trace service could not be reached. Press Retry to try building the flowchart again."
          : ranOk
            ? `Your program compiled and ran successfully — its real output is in the Output tab. Only the AI step-trace failed (${raw}). Press Retry to try building the flowchart again.`
            : raw || "The runtime executed the program, but no step trace was produced";
  }, []);

  /** C++ / Java / Go: real compile + run in the sandboxed server runtime
   *  (step traces are AI-inferred there and verified against real output);
   *  the same endpoint doubles as the Python fallback if Pyodide cannot load. */
  const runServerSandbox = useCallback(
    async (src: string, lang: string, signal?: AbortSignal) => {
      const { ok, data } = await postSandboxJson("/api/execute", { code: src, language: lang }, signal);
      if (data.mode === "unavailable") {
        // AI fallback — the UI clearly labels this as a simulation
        const aiRes = await postSandboxJson("/api/analyze", { code: src, language: lang }, signal);
        if (!aiRes.ok) {
          throw new Error(typeof aiRes.data.error === "string" ? aiRes.data.error : "Analysis failed");
        }
        setResult(aiTraceToResult(aiRes.data.trace));
        setExecInfo({ mode: "simulated", language: lang, limitations: data.limitations });
      } else if (data.stage === "compile" && data.error && typeof data.error === "object") {
        // the real compiler rejected the program — show its exact message
        const compileErr = data.error as { message?: string; line?: number };
        setExecInfo({
          mode: "real",
          language: lang,
          runtime: data.runtime,
          limitations: [
            `The real ${lang === "cpp" ? "g++" : lang === "go" ? "Go" : "OpenJDK"} compiler rejected this program — the error below is the compiler's own message, not a guess.`,
          ],
        });
        setResult({ parseError: { message: compileErr.message ?? "Compile error", line: compileErr.line ?? 0 } });
      } else {
        if (!ok) {
          throw new Error(typeof data.error === "string" ? data.error : "Execution failed");
        }
        const ranOk = String(data.runtime || "").includes("(compiled + ran)");
        if (data.traceJobId && !data.trace) {
          // hybrid mode: the real output is already verified — show it right
          // away so the learner is not left waiting on the AI; the step trace
          // is built in the background and polled — each poll is a short GET,
          // so slow recursion-heavy traces never hit the gateway's window
          setExecInfo({
            mode: data.mode === "hybrid" ? "hybrid" : "real",
            language: lang,
            runtime: data.runtime,
            limitations: data.limitations,
            stdout: data.stdout ?? "",
            timedOut: !!data.timedOut,
            truncated: !!data.truncated,
          });
          setWasmStatus("Building the step-by-step flowchart (AI) — recursion-heavy programs can take a couple of minutes…");
          const job = await pollAiTraceJob(data.traceJobId, signal);
          if (job.status === "missing") {
            throw new Error(
              ranOk
                ? "Your program compiled and ran successfully — its real output is in the Output tab. The AI step-trace job expired before it was fetched. Press Retry to build the flowchart again."
                : "The AI step-trace job could not be found. Press Retry.",
            );
          }
          if (job.status === "error" || !job.trace) {
            // execInfo stays as set above: the real output remains visible
            // while the flowchart could not be built
            throw new Error(aiTraceFailureMessage(String(job.aiError || ""), ranOk));
          }
          setExecInfo({
            mode: data.mode === "hybrid" ? "hybrid" : "real",
            language: lang,
            runtime: data.runtime,
            limitations: [
              ...(data.limitations ?? []),
              job.diverged
                ? "The AI-inferred output DIVERGED from the real run — trust the real stdout shown in the Output tab."
                : "The AI-inferred step trace matched the real run's stdout.",
            ],
            diverged: !!job.diverged,
            stdout: data.stdout ?? "",
            timedOut: !!data.timedOut,
            truncated: !!data.truncated,
          });
          setResult(aiTraceToResult(job.trace));
          return;
        }
        setExecInfo({
          mode: data.mode === "hybrid" ? "hybrid" : "real",
          language: lang,
          runtime: data.runtime,
          limitations: data.limitations,
          diverged: !!data.diverged,
          stdout: data.stdout ?? "",
          timedOut: !!data.timedOut,
          truncated: !!data.truncated,
        });
        if (data.trace) {
          setResult(aiTraceToResult(data.trace));
        } else {
          // the real run succeeded but the AI step trace failed (outage, auth,
          // rate limit, or cut off by the time budget) — the raw SDK error is
          // useless to a learner, so explain what actually happened and what
          // a retry will do
          const raw = String(data.aiError || "");
          throw new Error(aiTraceFailureMessage(raw, ranOk));
        }
      }
    },
    [aiTraceFailureMessage],
  );

  const visualize = useCallback(async (src: string, lang: string) => {
    // restart semantics: cancel any in-flight run, then start this one fresh
    execAbortRef.current?.abort();
    const ctrl = new AbortController();
    execAbortRef.current = ctrl;
    const signal = ctrl.signal;
    lastRunRef.current = { src, lang };
    setAnalyzing(true);
    setWasmStatus(null);
    setAnalyzeError("");
    setStepIdx(0);
    setPlaying(false);
    setSelectedNodeId(null);
    setPendingQ(null);
    setPredScore({ correct: 0, wrong: 0, streak: 0, best: 0 });
    setBreakpoints(new Set());
    setBookmarks(new Set());
    setPausedByBreakpoint(false);
    setSqlRun(null);
    setExecInfo(null);
    // drop the previous program's result immediately — keeping it would show
    // the old flowchart/output/error underneath the new code while this run
    // is still executing, which reads as "my code produced this old result"
    setResult(null);
    try {
      if (lang === "javascript") {
        setResult(compileAndTrace(src));
      } else if (lang === "sql") {
        const { result: sqlResult, run } = sqlToCompileResult(src);
        setSqlRun(run);
        setResult(sqlResult);
        // remember this script in query history (most recent first, no dupes)
        if (src.trim()) {
          setSqlHistory((h) => {
            const next = [src, ...h.filter((x) => x !== src)].slice(0, 10);
            try {
              localStorage.setItem("codelens-sql-history", JSON.stringify(next));
            } catch {
              /* storage full or blocked — history just won't persist */
            }
            return next;
          });
        }
      } else if (lang === "python") {
        // Primary path: real CPython compiled to WebAssembly, running in the
        // user's browser via Pyodide with sys.settrace instrumentation.
        let doc: RawTraceDoc | null = null;
        try {
          setWasmStatus("Loading the Python WebAssembly runtime (Pyodide) — a one-time ~10 MB download…");
          doc = await runPythonWasm(src);
        } catch (e) {
          if (!(e instanceof PythonWasmUnavailableError)) throw e;
          console.warn("Python WASM unavailable:", e.message);
          doc = null;
        }
        if (doc) {
          applyRealTrace(doc, src, lang);
        } else {
          // Pyodide could not load (CDN blocked?) — the server sandbox runs
          // the very same real tracer natively
          setWasmStatus("WebAssembly runtime unavailable — falling back to the server sandbox…");
          await runServerSandbox(src, lang, signal);
        }
      } else if (lang === "ruby") {
        // Real Ruby VM compiled to WebAssembly (ruby.wasm), traced with
        // TracePoint — no AI involved anywhere on this path.
        try {
          setWasmStatus("Loading the Ruby WebAssembly runtime (ruby.wasm) — a one-time ~11 MB download…");
          const doc = await runRubyWasm(src);
          applyRealTrace(doc, src, lang);
        } catch (e) {
          if (e instanceof RubyWasmUnavailableError) {
            console.warn("Ruby WASM unavailable:", e.message);
            // no runtime anywhere (WASM blocked, server has no Ruby either):
            // AI simulation, clearly labeled as such
            const aiRes = await postSandboxJson("/api/analyze", { code: src, language: lang }, signal);
            if (!aiRes.ok) {
              throw new Error(typeof aiRes.data.error === "string" ? aiRes.data.error : "Analysis failed");
            }
            setResult(aiTraceToResult(aiRes.data.trace));
            setExecInfo({
              mode: "simulated",
              language: lang,
              limitations: [
                "The ruby.wasm WebAssembly runtime could not be loaded, and no Ruby runtime is installed on the server.",
                "The trace below is AI-simulated and may deviate from exact Ruby semantics — treat values and branch behavior as approximations.",
              ],
            });
          } else {
            throw e;
          }
        }
      } else {
        // C++ / Java / Go: real compile + run in the sandboxed server runtime
        await runServerSandbox(src, lang, signal);
      }
      setVizCode(src);
      award([{ type: "visualize", language: lang }]);
    } catch (e) {
      // superseded by a newer run or cancelled — stay silent, the newer run
      // owns the UI state now
      if (signal.aborted || execAbortRef.current !== ctrl) return;
      if (e instanceof DOMException && e.name === "AbortError") return;
      const raw = e instanceof Error ? e.message : "Something went wrong";
      setAnalyzeError(
        /fetch|network|Failed to fetch/i.test(raw)
          ? "Could not reach the code-execution server. Check your connection and retry — your code is kept in the editor."
          : raw,
      );
    } finally {
      // only the most recent run may touch the shared UI state
      if (execAbortRef.current === ctrl) {
        setAnalyzing(false);
        setWasmStatus(null);
      }
    }
  }, [award, applyRealTrace, runServerSandbox]);

  /** Stop the in-flight run without starting a new one. */
  const cancelVisualize = useCallback(() => {
    execAbortRef.current?.abort();
    execAbortRef.current = null;
    setAnalyzing(false);
    setWasmStatus(null);
    setAnalyzeError("");
  }, []);

  /** Re-run whatever the last visualization attempt was (used by the Retry
   *  button on the error box). */
  const retryLastRun = useCallback(() => {
    const last = lastRunRef.current;
    if (!last) return;
    visualize(last.src, last.lang);
  }, [visualize]);

  // share links can carry playback state (step + breakpoints) that only makes
  // sense once the restored program has been traced — keep them in refs and
  // apply below when `steps` first becomes non-empty
  const pendingStepRef = useRef<number | null>(null);
  const pendingBreakpointsRef = useRef<number[] | null>(null);

  useEffect(() => {
    if (steps.length === 0) return;
    if (pendingBreakpointsRef.current) {
      const lines = pendingBreakpointsRef.current;
      pendingBreakpointsRef.current = null;
      setBreakpoints(
        new Set(lines.filter((l) => Number.isFinite(l) && steps.some((s) => s.line === l))),
      );
    }
    if (pendingStepRef.current != null) {
      const target = pendingStepRef.current;
      pendingStepRef.current = null;
      setStepIdx(Math.min(Math.max(0, Math.floor(target)), steps.length - 1));
    }
  }, [steps]);

  // restore a shared link (#s=...) or the locally saved draft on first mount
  useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (hash.startsWith("s=")) {
      const payload = decodeShare(hash.slice(2));
      if (payload?.c) {
        const lang =
          typeof payload.l === "string" && KNOWN_LANGS.has(payload.l) ? payload.l : "javascript";
        pendingStepRef.current =
          typeof payload.st === "number" && Number.isFinite(payload.st) ? payload.st : null;
        pendingBreakpointsRef.current =
          Array.isArray(payload.bd) && payload.bd.length > 0
            ? payload.bd.filter((n) => typeof n === "number")
            : null;
        setLanguage(lang);
        setCode(payload.c);
        visualize(payload.c, lang);
        toast({
          title: "Shared program loaded",
          description:
            pendingStepRef.current != null || pendingBreakpointsRef.current
              ? "Code, playback position and breakpoints restored from your share link."
              : "The code from your share link is ready to visualize.",
        });
        setRestored(true);
        return;
      }
    }
    try {
      const saved = localStorage.getItem("cv-draft");
      if (saved) {
        const payload = JSON.parse(saved) as { l?: string; c?: string };
        if (payload.c && typeof payload.c === "string") {
          const lang =
            typeof payload.l === "string" && KNOWN_LANGS.has(payload.l) ? payload.l : "javascript";
          setLanguage(lang);
          setCode(payload.c);
          // visualize the restored draft so the canvas matches the editor
          if (lang === "javascript" || lang === "sql") {
            visualize(payload.c, lang);
          }
        }
      }
    } catch {
      // ignore malformed drafts
    }
    setRestored(true);
  }, []);

  // autosave the editor draft so a refresh never loses work
  useEffect(() => {
    if (!restored) return;
    try {
      localStorage.setItem("cv-draft", JSON.stringify({ l: language, c: code }));
    } catch {
      // storage may be unavailable (private mode)
    }
  }, [code, language, restored]);

  // remember which inspector tab was last open
  useEffect(() => {
    if (!restored) return;
    try {
      localStorage.setItem("cv-side-tab", sideTab);
    } catch {
      /* storage unavailable (private mode) */
    }
  }, [sideTab, restored]);

  // restore saved playback preferences after mount (lazily, so the server
  // render matches the first client render — no hydration mismatch)
  const prefsRestoredRef = useRef(false);
  useEffect(() => {
    try {
      const savedSpeed = Number(localStorage.getItem("cv-speed"));
      if (SPEEDS.some((s) => s.value === String(savedSpeed))) setSpeedMs(savedSpeed);
      setNarrate(localStorage.getItem("cv-narrate") === "1");
      setLoop(localStorage.getItem("cv-loop") === "1");
      setSfxOn(localStorage.getItem("cv-sfx") !== "0");
    } catch {
      /* storage unavailable (private mode) */
    }
    prefsRestoredRef.current = true;
  }, []);

  // playback (paused while a prediction is pending or predict mode is on;
  // pauses automatically when the next step hits a breakpoint; restarts
  // from step 0 when loop playback is enabled; respects the trace filter)
  useEffect(() => {
    if (!playing || predictMode || steps.length === 0) return;
    const t = setTimeout(() => {
      const filteredNext = nearestFiltered(filteredStepIdxs, stepIdx, 1);
      let next = filteredNext ?? stepIdx + 1;
      if (next > steps.length - 1) {
        if (loop) {
          next = 0;
        } else {
          setPlaying(false);
          return;
        }
      }
      setStepIdx(next);
      if (breakpoints.has(steps[next].line)) {
        setPlaying(false);
        setPausedByBreakpoint(true);
      }
    }, speedMs);
    return () => clearTimeout(t);
  }, [playing, stepIdx, steps, speedMs, breakpoints, predictMode, loop, filteredStepIdxs]);

  // voice narration: speak each step description (and its output) as it appears
  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    if (!narrate) {
      window.speechSynthesis.cancel();
      return;
    }
    const s = steps[Math.min(stepIdx, steps.length - 1)];
    if (!s) return;
    window.speechSynthesis.cancel();
    const text = s.output ? `${s.desc}. Output: ${s.output}` : s.desc;
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.05;
    window.speechSynthesis.speak(utter);
  }, [narrate, stepIdx, steps]);

  // keep the sound engine in sync with the toggle and remember the preference
  useEffect(() => {
    sfx.setEnabled(sfxOn);
    if (!prefsRestoredRef.current) return;
    try {
      localStorage.setItem("cv-sfx", sfxOn ? "1" : "0");
    } catch {
      /* storage unavailable */
    }
  }, [sfxOn]);

  // remember playback preferences across refreshes (speed, narration, loop)
  useEffect(() => {
    if (!prefsRestoredRef.current) return;
    try {
      localStorage.setItem("cv-speed", String(speedMs));
      localStorage.setItem("cv-narrate", narrate ? "1" : "0");
      localStorage.setItem("cv-loop", loop ? "1" : "0");
    } catch {
      /* storage unavailable (private mode) */
    }
  }, [speedMs, narrate, loop]);

  // play a sound effect for each executed step (breaks, value changes, prints, finish, ...)
  const prevSfxStepRef = useRef(-1);
  useEffect(() => {
    const prev = prevSfxStepRef.current;
    prevSfxStepRef.current = stepIdx;
    if (!sfxOn || steps.length === 0 || stepIdx < 0) return;
    const cur = steps[stepIdx];
    if (!cur) return;
    const delta = stepIdx - prev;
    if (delta === -1) {
      sfx.play("back");
      return;
    }
    const landedOnEnd = cur.nodeId === "__end__";
    // scrubbing across many steps stays silent, except when landing on the finish
    if (delta !== 1 && !landedOnEnd) return;
    const prevStep = delta === 1 && prev >= 0 && prev < steps.length ? steps[prev] : null;
    const nodeKind = flow?.nodes.get(cur.nodeId)?.kind;
    sfx.play(classifyStepSound(prevStep, cur, nodeKind));
  }, [stepIdx, steps, sfxOn, flow]);

  // pause playback + clear the breakpoint-hit badge (used by every manual control)
  const stop = useCallback(() => {
    setPlaying(false);
    setPausedByBreakpoint(false);
  }, []);

  const toggleBreakpoint = useCallback(
    (line: number) => {
      if (!line || line <= 0) return;
      const had = breakpoints.has(line);
      const next = new Set(breakpoints);
      if (had) next.delete(line);
      else next.add(line);
      setBreakpoints(next);
      if (!had) award([{ type: "breakpoint" }]);
    },
    [breakpoints, award],
  );

  // indexes of steps that produced console output (for timeline markers + jumps)
  const outputIdxs = useMemo(() => {
    const idxs: number[] = [];
    steps.forEach((s, i) => {
      if (s.output) idxs.push(i);
    });
    return idxs;
  }, [steps]);

  const jumpOutput = useCallback(
    (dir: 1 | -1) => {
      if (steps.length === 0) return;
      const cur = Math.min(stepIdx, steps.length - 1);
      if (dir === 1) {
        const next = outputIdxs.find((i) => i > cur);
        if (next !== undefined) {
          stop();
          setStepIdx(next);
        }
      } else {
        const before = outputIdxs.filter((i) => i < cur);
        const prev = before[before.length - 1];
        if (prev !== undefined) {
          stop();
          setStepIdx(prev);
        }
      }
    },
    [stepIdx, steps.length, outputIdxs, stop],
  );

  // toolbar availability for the console output navigation buttons
  const clampedStepIdx = Math.min(stepIdx, steps.length - 1);
  // binary search over the sorted output indices — O(log k) per render
  // instead of a full scan (long traces can hold thousands of print steps)
  const hasNextOutput = hasIndexAfter(outputIdxs, clampedStepIdx);
  const hasPrevOutput = hasIndexBefore(outputIdxs, clampedStepIdx);

  // step-forward request: goes through the prediction gate when predict mode is on;
  // lands on the next step matching the trace filter (skips in between)
  const requestNext = useCallback(() => {
    if (steps.length === 0) return;
    const nf = nearestFiltered(filteredStepIdxs, stepIdx, 1);
    const nextIdx = Math.min(nf ?? stepIdx + 1, steps.length - 1);
    if (nextIdx === stepIdx) return;
    if (predictMode && !pendingQ) {
      const q = makePrediction(steps, stepIdx, flow);
      if (q) {
        stop();
        setPendingQ(q);
        return;
      }
    }
    stop();
    setStepIdx(nextIdx);
  }, [steps, stepIdx, flow, predictMode, pendingQ, stop, filteredStepIdxs]);

  // step-backward request: lands on the previous step matching the trace filter
  const requestPrev = useCallback(() => {
    if (steps.length === 0 || stepIdx <= 0) return;
    const pf = nearestFiltered(filteredStepIdxs, Math.min(stepIdx, steps.length - 1), -1);
    if (pf == null) return;
    stop();
    setStepIdx(pf);
  }, [steps.length, stepIdx, filteredStepIdxs, stop]);

  const resolvePrediction = (correct: boolean) => {
    const streak = correct ? predScore.streak + 1 : 0;
    setPredScore((s) => ({
      correct: s.correct + (correct ? 1 : 0),
      wrong: s.wrong + (correct ? 0 : 1),
      streak,
      best: Math.max(s.best, streak),
    }));
    award([{ type: "predict", correct, streak }]);
    setPendingQ(null);
    stop();
    setStepIdx((i) => Math.min(i + 1, steps.length - 1));
  };

  const skipPrediction = () => {
    setPendingQ(null);
    setPredScore((s) => ({ ...s, streak: 0 }));
    stop();
    setStepIdx((i) => Math.min(i + 1, steps.length - 1));
  };

  // execution heatmap: how many trace steps executed each line (derived once per
  // trace — O(n) over steps, never recomputed during playback)
  const lineHeat = useMemo(() => {
    const m = new Map<number, number>();
    for (const s of steps) {
      if (s.line > 0) m.set(s.line, (m.get(s.line) ?? 0) + 1);
    }
    return m;
  }, [steps]);
  const hottestLine = useMemo(() => {
    let best: { line: number; count: number } | null = null;
    for (const [line, count] of lineHeat) {
      if (!best || count > best.count) best = { line, count };
    }
    return best;
  }, [lineHeat]);

  // step bookmarks: pin the current step, or hop between pins
  const toggleBookmark = useCallback(() => {
    if (steps.length === 0) return;
    const idx = Math.min(stepIdx, steps.length - 1);
    setBookmarks((prev) => {
      const n = new Set(prev);
      if (n.has(idx)) {
        n.delete(idx);
        toast({ title: `Bookmark removed from step ${idx + 1}` });
      } else {
        n.add(idx);
        toast({ title: `Step ${idx + 1} bookmarked`, description: steps[idx]?.desc ?? undefined });
      }
      return n;
    });
  }, [steps, stepIdx, toast]);

  const jumpBookmark = useCallback(
    (dir: 1 | -1) => {
      if (bookmarks.size === 0) return;
      const sorted = [...bookmarks].sort((x, y) => x - y);
      const cur = Math.min(stepIdx, steps.length - 1);
      let target: number;
      if (dir === 1) {
        target = sorted.find((i) => i > cur) ?? sorted[0]; // wrap to first
      } else {
        const before = sorted.filter((i) => i < cur);
        target = before.length > 0 ? before[before.length - 1] : sorted[sorted.length - 1]; // wrap to last
      }
      stop();
      setStepIdx(target);
    },
    [bookmarks, stepIdx, steps.length, stop],
  );

  // keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "TEXTAREA" || tag === "INPUT") return;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        if (e.shiftKey) {
          // Shift + → → leap 5 steps ahead
          if (steps.length === 0) return;
          stop();
          setStepIdx((i) => Math.max(0, Math.min(i + 5, steps.length - 1)));
        } else {
          requestNext();
        }
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (e.shiftKey) {
          stop();
          setStepIdx((i) => Math.max(i - 5, 0));
        } else {
          requestPrev();
        }
      } else if (e.key === " ") {
        e.preventDefault();
        if (predictMode) return;
        setPausedByBreakpoint(false);
        setPlaying((p) => !p);
      } else if (e.key === "Home") {
        e.preventDefault();
        stop();
        setStepIdx(0);
      } else if (e.key === "End") {
        e.preventDefault();
        stop();
        setStepIdx(Math.max(steps.length - 1, 0));
      } else if (e.key === "[") {
        e.preventDefault();
        jumpOutput(-1);
      } else if (e.key === "]") {
        e.preventDefault();
        jumpOutput(1);
      } else if (e.key === "?") {
        e.preventDefault();
        setShortcutsOpen((o) => !o);
      } else if (e.key.toLowerCase() === "b") {
        const ln = steps[Math.min(stepIdx, steps.length - 1)]?.line;
        if (ln && ln > 0) toggleBreakpoint(ln);
      } else if (e.key.toLowerCase() === "l") {
        e.preventDefault();
        setLoop((l) => !l);
      } else if (e.key.toLowerCase() === "n") {
        e.preventDefault();
        setNarrate((v) => !v);
      } else if (e.key.toLowerCase() === "s") {
        e.preventDefault();
        setSfxOn((v) => !v);
      } else if (e.key.toLowerCase() === "f") {
        e.preventDefault();
        setFocusMode((v) => !v);
      } else if (e.key.toLowerCase() === "m") {
        e.preventDefault();
        toggleBookmark();
      } else if (e.key.toLowerCase() === "h") {
        e.preventDefault();
        setShowHeat((v) => !v);
      } else if (e.key.toLowerCase() === "c") {
        e.preventDefault();
        if (steps.length > 1) setCompareOpen(true);
      } else if (e.key === "-" || e.key === "_") {
        // step down one playback speed (slower)
        e.preventDefault();
        setSpeedMs((cur) => {
          const idx = SPEEDS.findIndex((s) => Number(s.value) === cur);
          return Number(SPEEDS[Math.max(0, idx - 1)].value);
        });
      } else if (e.key === "=" || e.key === "+") {
        // step up one playback speed (faster)
        e.preventDefault();
        setSpeedMs((cur) => {
          const idx = SPEEDS.findIndex((s) => Number(s.value) === cur);
          return Number(SPEEDS[Math.min(SPEEDS.length - 1, idx + 1)].value);
        });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [requestNext, requestPrev, predictMode, stop, jumpOutput, toggleBreakpoint, steps, stepIdx, narrate, toggleBookmark, setCompareOpen]);

  const activeNodeId = useMemo(() => {
    if (!currentStep || !flow) return null;
    return currentStep.nodeId === "__end__" ? flow.mainEndId : currentStep.nodeId;
  }, [currentStep, flow]);

  // stable identity for the node-kind lookup consumed by the timeline scrubber
  // and charts panel — an inline closure here would invalidate their memoized
  // derived data on every render (which happens on every playback step)
  const nodeKindLookup = useCallback(
    (id: string) => flow?.nodes.get(id)?.kind,
    [flow],
  );

  // visitedIds / outputsSoFar are incrementally extended during forward
  // playback (O(1) per step instead of rescanning the whole prefix — a trace
  // with thousands of steps would otherwise be O(n^2) over a run). Scrubbing
  // backwards past the cached position triggers a one-off full rebuild.
  const visitedCache = useRef<{ steps: ExecStep[]; flow: typeof flow; idx: number; set: Set<string> } | null>(null);
  const visitedIds = useMemo(() => {
    const clamped = Math.min(stepIdx, steps.length - 1);
    const cache = visitedCache.current;
    if (cache && cache.steps === steps && cache.flow === flow) {
      if (clamped < cache.idx) {
        // rewind: rebuild the prefix from scratch (one-off)
        const s = new Set<string>();
        for (let i = 0; i <= clamped; i++) {
          let id = steps[i]?.nodeId;
          if (!id) continue;
          if (id === "__end__" && flow) id = flow.mainEndId;
          s.add(id);
        }
        visitedCache.current = { steps, flow, idx: clamped, set: s };
        return s;
      }
      // forward: only the newly executed nodes are new
      for (let i = cache.idx + 1; i <= clamped; i++) {
        let id = steps[i]?.nodeId;
        if (!id) continue;
        if (id === "__end__" && flow) id = flow.mainEndId;
        cache.set.add(id);
      }
      cache.idx = clamped;
      return new Set(cache.set); // callers treat the Set as immutable
    }
    const s = new Set<string>();
    for (let i = 0; i <= clamped; i++) {
      let id = steps[i]?.nodeId;
      if (!id) continue;
      if (id === "__end__" && flow) id = flow.mainEndId;
      s.add(id);
    }
    visitedCache.current = { steps, flow, idx: clamped, set: s };
    return s;
  }, [steps, stepIdx, flow]);

  const outputsCache = useRef<{ steps: ExecStep[]; idx: number; out: string[] } | null>(null);
  const outputsSoFar = useMemo(() => {
    const clamped = Math.min(stepIdx, steps.length - 1);
    const cache = outputsCache.current;
    if (cache && cache.steps === steps) {
      if (clamped < cache.idx) {
        const out: string[] = [];
        for (let i = 0; i <= clamped; i++) {
          if (steps[i]?.output) out.push(steps[i].output as string);
        }
        outputsCache.current = { steps, idx: clamped, out };
        return out;
      }
      for (let i = cache.idx + 1; i <= clamped; i++) {
        if (steps[i]?.output) cache.out.push(steps[i].output as string);
      }
      cache.idx = clamped;
      return [...cache.out]; // callers treat the array as immutable
    }
    const out: string[] = [];
    for (let i = 0; i <= clamped; i++) {
      if (steps[i]?.output) out.push(steps[i].output as string);
    }
    outputsCache.current = { steps, idx: clamped, out };
    return out;
  }, [steps, stepIdx]);

  const allOutputs = useMemo(() => {
    const out: string[] = [];
    for (const s of steps) {
      if (s.output) out.push(s.output);
    }
    return out;
  }, [steps]);

  // changed variables vs previous step (clamped so a fresh, shorter trace can
  // never crash while an old stepIdx is still applied)
  const changedNames = useMemo(() => {
    const clamped = Math.min(stepIdx, steps.length - 1);
    if (!currentStep || clamped <= 0) return new Set<string>();
    const prev = steps[clamped - 1]?.vars;
    if (!prev) return new Set<string>();
    const before = new Map(prev.map((v) => [v.name, v.value]));
    const changed = new Set<string>();
    for (const v of currentStep.vars) {
      if (before.get(v.name) !== v.value) changed.add(v.name);
    }
    return changed;
  }, [currentStep, steps, stepIdx]);

  const activeLine = currentStep && currentStep.line > 0 ? currentStep.line : null;
  // highlight the offending line for both parse errors and runtime errors
  const parseErrorLine = result?.parseError?.line || result?.runtimeError?.line || null;

  // derived on-node badges + traversed-edge trail for the flowchart canvas
  const visual = useMemo(
    () => computeVisualState(steps, Math.min(stepIdx, steps.length - 1), flow ?? undefined),
    [steps, stepIdx, flow],
  );

  // the DOM tab appears only for programs that touch the virtual DOM
  const hasDom = useMemo(() => steps.some((s) => s.dom), [steps]);
  const currentDom = currentStep?.dom;
  const prevDom = clampedStepIdx > 0 ? steps[clampedStepIdx - 1]?.dom : undefined;

  const langSamples = useMemo(() => SAMPLES.filter((s) => s.language === language), [language]);

  // --------------------------- learning & engagement ------------------------
  // featured sample for today, rotating through the library each calendar day
  const dailyChallenge = useMemo(
    () =>
      getDailyChallenge(
        SAMPLES.map((s) => ({
          sampleId: s.id,
          title: s.title,
          language: s.language,
          code: s.code,
        })),
      ),
    [],
  );
  const dailyDone = learning.stats.dailyCompleted.includes(todayISO());
  const challengeLoaded =
    dailyChallenge !== undefined &&
    vizCode.trim() === dailyChallenge.code.trim() &&
    language === dailyChallenge.language;

  // reaching the final step completes a run (once per program) and, when the
  // program matches today's daily challenge, completes the challenge
  const completedRunRef = useRef("");
  useEffect(() => {
    if (steps.length < 2) return;
    const last = Math.min(stepIdx, steps.length - 1);
    if (last !== steps.length - 1) return;
    if (completedRunRef.current === vizCode) return;
    completedRunRef.current = vizCode;
    const events: XpEvent[] = [{ type: "complete-run" }];
    if (challengeLoaded) events.push({ type: "daily-challenge" });
    award(events);
  }, [stepIdx, steps, vizCode, challengeLoaded, award]);

  // --------------------------- execution insights ---------------------------
  const insights = useMemo(() => {
    const lineCounts = new Map<number, number>();
    for (const s of steps) {
      if (s.line > 0) lineCounts.set(s.line, (lineCounts.get(s.line) ?? 0) + 1);
    }
    const hot = [...lineCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    return {
      total: steps.length,
      outputs: allOutputs.length,
      uniqueLines: lineCounts.size,
      calls: result?.calls?.length ?? 0,
      hot,
      maxHits: hot[0]?.[1] ?? 0,
    };
  }, [steps, allOutputs, result]);

  // --------------------------- complexity estimate --------------------------
  const complexity = useMemo<ComplexityReport>(
    () =>
      isSql
        ? {
            estimate: null,
            basis:
              "SQL runs statement by statement — the step count measures executed statements, not loop iterations.",
            maxLoopDepth: 0,
            recursion: null,
            measured: { steps: steps.length, calls: 0, maxCallDepth: 0, uniqueLines: 0 },
          }
        : analyzeComplexity(vizCode, result?.program, result?.calls, steps),
    [isSql, vizCode, result, steps],
  );

  // --------------------------- run-to-run comparison -------------------------
  // When a run completes, record its summary so the next run can be compared
  // against it (step count, output size, Big-O class).
  const runRecordedRef = useRef<string | null>(null);
  useEffect(() => {
    if (analyzing || !result || steps.length === 0) return;
    const key = `${vizCode}|${language}|${steps.length}|${result.steps.length}`;
    if (runRecordedRef.current === key) return;
    runRecordedRef.current = key;
    const stats: RunStats = {
      language,
      steps: steps.length,
      outputLines: allOutputs.length,
      outputText: allOutputs.join("\n"),
      estimate: complexity.estimate ?? null,
      at: Date.now(),
    };
    setPrevRunStats(lastRunStats);
    setLastRunStats(stats);
  }, [analyzing, result, steps, allOutputs, complexity, language, vizCode]);

  // --------------------------- editor toolbar actions ---------------------------
  const copyCode = async () => {
    const ok = await copyText(code);
    toast(
      ok
        ? { title: "Code copied", description: "Your program is on the clipboard." }
        : { title: "Copy failed", description: "Your browser blocked clipboard access." },
    );
  };

  const downloadCode = () => {
    const filename = `program.${CODE_EXT[language] ?? "txt"}`;
    downloadText(code, filename, "text/plain");
    toast({ title: "Code downloaded", description: filename });
  };

  const clearEditor = () => {
    setCode("");
    toast({
      title: "Editor cleared",
      description: "Type a new program, then hit Visualize.",
    });
  };

  // --------------------------- console output actions ---------------------------
  const copyOutput = async () => {
    const ok = await copyText(outputsSoFar.join("\n"));
    toast(
      ok
        ? {
            title: `Copied ${outputsSoFar.length} line${outputsSoFar.length === 1 ? "" : "s"}`,
            description: "The console output is on your clipboard.",
          }
        : { title: "Copy failed", description: "Your browser blocked clipboard access." },
    );
  };

  const downloadOutput = () => {
    downloadText(outputsSoFar.join("\n"), "console-output.txt", "text/plain");
    toast({ title: "Output downloaded", description: "console-output.txt" });
  };

  const copyShareLink = useCallback(() => {
    const url = buildShareUrl(language, code, {
      step: stepIdx,
      breakpoints: [...breakpoints].sort((a, b) => a - b),
    });
    const done = () => {
      award([{ type: "share" }]);
      toast({
        title: "Share link copied",
        description:
          "Anyone with this link sees your exact code, current step and breakpoints.",
      });
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(url)
        .then(done)
        .catch(() => {
          window.location.hash = `s=${url.split("#s=")[1]}`;
          done();
        });
    } else {
      window.location.hash = `s=${url.split("#s=")[1]}`;
      done();
    }
  }, [language, code, stepIdx, breakpoints, toast, award]);

  const exportReport = useCallback(() => {
    if (steps.length === 0) return;
    const md = buildReportMarkdown({
      language,
      code: vizCode,
      steps,
      outputs: allOutputs,
      callCount: result?.calls?.length ?? 0,
      breakpoints: [...breakpoints].sort((a, b) => a - b),
    });
    downloadMarkdown("execution-report.md", md);
    toast({
      title: "Report downloaded",
      description: "execution-report.md contains the summary, step log and console output.",
    });
  }, [language, vizCode, steps, allOutputs, result, breakpoints, toast]);

  const loadSample = (id: string) => {
    const sample = SAMPLES.find((s) => s.id === id);
    if (!sample) return;
    setCode(sample.code);
    if (sample.language !== language) setLanguage(sample.language);
    visualize(sample.code, sample.language);
  };

  const changeLanguage = (lang: string) => {
    if (lang === language) return;
    setLanguage(lang);
    // Own-code-first: never overwrite code the user has written. Only seed a
    // sample when the editor is empty; otherwise keep their code untouched and
    // just reset the stale visualization from the previous language.
    if (!code.trim()) {
      const sample = SAMPLES.find((s) => s.language === lang);
      if (sample) {
        setCode(sample.code);
        visualize(sample.code, lang);
        return;
      }
    }
    setResult(null);
    stop();
    setStepIdx(0);
  };

  // --------------------------- language auto-detection ---------------------------
  // Auto-detect runs on every Visualize click; when the detector is reasonably
  // confident and disagrees with the selector, we switch and tell the user.
  const runVisualize = useCallback(() => {
    const det = detectLanguage(code);
    const useLang = det.confidence >= 0.45 ? det.language : language;
    if (useLang !== language) {
      setLanguage(useLang);
      toast({
        title: `Detected ${langLabel(useLang)}`,
        description: `Language auto-detected from your code (${confidenceLabel(det.confidence)} confidence).`,
      });
    }
    visualize(code, useLang);
  }, [code, language, visualize, toast]);

  // --------------------------- recently visualised snippets ------------------
  // Every completed visualisation (any language, success or failure) is saved
  // to a small localStorage-backed history so the user can jump back to it.
  // vizCode is only set once a run finishes, so it is the completion signal.
  useEffect(() => {
    if (!vizCode) return;
    const lang = lastRunRef.current?.lang ?? language;
    const ok = !result?.parseError && !result?.runtimeError && steps.length > 0;
    setRecentSnips((list) => {
      const next = addRecentSnippet(list, { language: lang, code: vizCode, ok, steps: steps.length });
      persistRecentSnippets(next);
      return next;
    });
  }, [vizCode]);

  const loadRecentSnippet = useCallback(
    (snippet: RecentSnippet) => {
      setCode(snippet.code);
      if (snippet.language !== language) setLanguage(snippet.language);
      visualize(snippet.code, snippet.language);
      toast({
        title: "Loaded from history",
        description: `“${snippet.title}” (${snippet.language}) is visualising again.`,
      });
    },
    [language, visualize, toast],
  );

  const removeRecentSnippetById = useCallback((id: string) => {
    setRecentSnips((list) => {
      const next = removeRecentSnippet(list, id);
      persistRecentSnippets(next);
      return next;
    });
  }, []);

  const clearRecentSnippets = useCallback(() => {
    setRecentSnips([]);
    persistRecentSnippets([]);
  }, []);

  const autoDetectLanguage = () => {
    if (!code.trim()) {
      toast({
        title: "Nothing to detect",
        description: "Type or paste some code first.",
      });
      return;
    }
    const det = detectLanguage(code);
    setLanguage(det.language);
    toast({
      title: `Looks like ${langLabel(det.language)}`,
      description: `${confidenceLabel(det.confidence)} confidence detection.`,
    });
  };

  const handleNodeClick = (nodeId: string) => {
    setSelectedNodeId(nodeId);
    // jump to the first step that touches this node
    const idx = steps.findIndex((st) => {
      const mapped = st.nodeId === "__end__" && flow ? flow.mainEndId : st.nodeId;
      return mapped === nodeId;
    });
    if (idx >= 0) {
      stop();
      setStepIdx(idx);
    }
  };

  // --------------------------- command palette -------------------------------
  const paletteCommands = useMemo<PaletteCommand[]>(() => {
    const noSteps = steps.length === 0;
    const panel = (value: string, label: string, icon: React.ReactNode): PaletteCommand => ({
      group: "Panels",
      label,
      icon,
      action: () => setSideTab(value),
      disabled: value === "sqllearn" && !isSql,
    });
    return [
      // execution
      { group: "Execution", label: "Visualize code", icon: <Workflow className="h-4 w-4" />, shortcut: "⌘↵", action: runVisualize },
      {
        group: "Execution",
        label: playing ? "Pause playback" : "Play from current step",
        icon: playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />,
        shortcut: "Space",
        action: () => {
          setPausedByBreakpoint(false);
          setPlaying((p) => !p);
        },
        disabled: noSteps || predictMode,
      },
      { group: "Execution", label: "Next step", icon: <ChevronRight className="h-4 w-4" />, shortcut: "→", action: requestNext, disabled: noSteps },
      { group: "Execution", label: "Previous step", icon: <ChevronLeft className="h-4 w-4" />, shortcut: "←", action: () => { stop(); setStepIdx((i) => Math.max(i - 1, 0)); }, disabled: noSteps },
      { group: "Execution", label: "Jump to first step", icon: <ChevronFirst className="h-4 w-4" />, shortcut: "Home", action: () => { stop(); setStepIdx(0); }, disabled: noSteps },
      { group: "Execution", label: "Jump to last step", icon: <ChevronLast className="h-4 w-4" />, shortcut: "End", action: () => { stop(); setStepIdx(Math.max(steps.length - 1, 0)); }, disabled: noSteps },
      // view
      { group: "View", label: "Toggle light / dark theme", icon: <SunMoon className="h-4 w-4" />, shortcut: "Shift+D", action: () => setTheme(document.documentElement.classList.contains("dark") ? "light" : "dark") },
      { group: "View", label: focusMode ? "Exit focus mode" : "Toggle focus mode", icon: <Maximize2 className="h-4 w-4" />, shortcut: "F", action: () => setFocusMode((v) => !v) },
      { group: "View", label: narrate ? "Disable voice narration" : "Enable voice narration", icon: <AudioLines className="h-4 w-4" />, shortcut: "N", action: () => setNarrate((v) => !v) },
      { group: "View", label: sfxOn ? "Mute sound effects" : "Enable sound effects", icon: sfxOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />, shortcut: "S", action: () => setSfxOn((v) => !v) },
      { group: "View", label: loop ? "Disable loop playback" : "Loop playback", icon: <Repeat className="h-4 w-4" />, shortcut: "L", action: () => setLoop((l) => !l) },
      // inspector panels
      panel("vars", "Open Variables panel", <Code2 className="h-4 w-4" />),
      panel("console", "Open Output panel", <Terminal className="h-4 w-4" />),
      panel("memory", "Open Memory panel", <Layers className="h-4 w-4" />),
      panel("stack", "Open Call stack panel", <ListTree className="h-4 w-4" />),
      panel("tree", "Open Recursion tree panel", <Eye className="h-4 w-4" />),
      panel("complexity", "Open Big-O panel", <Timer className="h-4 w-4" />),
      panel("charts", "Open Charts panel", <LineChart className="h-4 w-4" />),
      panel("quiz", "Open Quiz panel", <Target className="h-4 w-4" />),
      panel("bugs", "Open Bug hunt panel", <Bug className="h-4 w-4" />),
      panel("ai", "Open AI tutor panel", <Brain className="h-4 w-4" />),
      panel("progress", "Open Learning progress panel", <Flame className="h-4 w-4" />),
      ...(isSql ? [panel("sqllearn", "Open SQL Learn lab", <GraduationCap className="h-4 w-4" />)] : []),
      // languages
      ...LANGUAGES.map((l) => ({
        group: "Language",
        label: `Switch to ${l.label}`,
        icon: <LanguagesIcon className="h-4 w-4" />,
        action: () => setLanguage(l.id),
        disabled: l.id === language,
      })),
      // examples for the current language
      ...langSamples.map((s) => ({
        group: "Examples",
        label: `Load example: ${s.name}`,
        icon: <Code2 className="h-4 w-4" />,
        action: () => loadSample(s.id),
      })),
      // share & export
      { group: "Share & export", label: "Copy share link", icon: <Share2 className="h-4 w-4" />, action: copyShareLink },
      { group: "Share & export", label: "Export execution report (Markdown)", icon: <FileDown className="h-4 w-4" />, action: exportReport, disabled: noSteps },
      { group: "Share & export", label: "Download flowchart as PNG", icon: <Download className="h-4 w-4" />, action: () => window.dispatchEvent(new CustomEvent("cv-export-flowchart", { detail: "png" })), disabled: noSteps },
      { group: "Share & export", label: "Download flowchart as SVG", icon: <Download className="h-4 w-4" />, action: () => window.dispatchEvent(new CustomEvent("cv-export-flowchart", { detail: "svg" })), disabled: noSteps },
      // editor
      { group: "Editor", label: "Clear the editor", icon: <Eraser className="h-4 w-4" />, action: clearEditor },
      {
        group: "Editor",
        label: "Browse recently visualised snippets",
        icon: <History className="h-4 w-4" />,
        action: () => window.dispatchEvent(new CustomEvent("cv-open-recents")),
        disabled: recentSnips.length === 0,
      },
      { group: "Editor", label: "Show keyboard shortcuts", icon: <Keyboard className="h-4 w-4" />, shortcut: "?", action: () => setShortcutsOpen(true) },
      ...(isSql ? [{ group: "Editor", label: "Open schema designer", icon: <Table2 className="h-4 w-4" />, action: () => setSchemaOpen(true) }] : []),
    ];
  }, [
    steps.length, playing, predictMode, requestNext, stop, focusMode, narrate, sfxOn, loop,
    isSql, language, langSamples, loadSample, runVisualize, copyShareLink, exportReport, clearEditor, setTheme,
    recentSnips.length,
  ]);

  // auto-scroll console output
  useEffect(() => {
    const el = outputRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [outputsSoFar.length]);

  // touch swipe on the step strip: left = next step, right = previous
  const swipeStart = useRef<{ x: number; y: number } | null>(null);

  const atEnd = steps.length > 0 && stepIdx >= steps.length - 1;
  const paneKey = `${leftCollapsed ? "1" : "0"}${centerCollapsed ? "1" : "0"}${rightCollapsed ? "1" : "0"}`;
  const paneGridClass = focusMode ? "" : PANE_GRID[paneKey];

  return (
    <div className="min-h-screen flex flex-col bg-zinc-50 dark:bg-zinc-950">
      {/* header */}
      <header className="sticky top-0 z-20 border-b border-zinc-200 dark:border-zinc-800 bg-white/90 backdrop-blur supports-[backdrop-filter]:bg-white/70 dark:bg-zinc-950/90 dark:supports-[backdrop-filter]:bg-zinc-950/70">
        <div className="mx-auto flex h-14 w-full max-w-[1680px] items-center gap-3 px-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-600 text-white shadow-sm">
            <Workflow className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-base font-semibold text-zinc-900 dark:text-zinc-50">Code Visualizer</h1>
            <p className="hidden truncate text-xs text-zinc-500 dark:text-zinc-400 sm:block">
              Watch JavaScript, Python, C++, Java, Go, Ruby and SQL execute step by step — flowcharts for code, live tables for databases
            </p>
          </div>
          <div className="ml-auto flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
            <kbd className="hidden rounded border border-zinc-300 bg-zinc-50 dark:border-zinc-600 dark:bg-zinc-800 px-1.5 py-0.5 font-mono md:inline">←</kbd>
            <span className="hidden md:inline">/</span>
            <kbd className="hidden rounded border border-zinc-300 bg-zinc-50 dark:border-zinc-600 dark:bg-zinc-800 px-1.5 py-0.5 font-mono md:inline">→</kbd>
            <span className="hidden md:inline">step</span>
            <kbd className="hidden rounded border border-zinc-300 bg-zinc-50 dark:border-zinc-600 dark:bg-zinc-800 px-1.5 py-0.5 font-mono md:inline">space</kbd>
            <span className="hidden md:inline">play</span>
            <kbd className="hidden rounded border border-zinc-300 bg-zinc-50 dark:border-zinc-600 dark:bg-zinc-800 px-1.5 py-0.5 font-mono md:inline">⌘↵</kbd>
            <span className="hidden md:inline">run</span>
            <kbd className="hidden rounded border border-zinc-300 bg-zinc-50 dark:border-zinc-600 dark:bg-zinc-800 px-1.5 py-0.5 font-mono md:inline">?</kbd>
            <span className="hidden md:inline">help</span>
            <kbd className="hidden rounded border border-zinc-300 bg-zinc-50 dark:border-zinc-600 dark:bg-zinc-800 px-1.5 py-0.5 font-mono md:inline">⌘K</kbd>
            <span className="hidden md:inline">commands</span>
            <ThemeToggle />
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
              onClick={() => setPaletteOpen(true)}
              aria-label="Open command palette"
              title="Command palette (Ctrl/⌘ + K)"
            >
              <CommandIcon className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
              onClick={() => setShortcutsOpen(true)}
              aria-label="Show keyboard shortcuts"
              title="Keyboard shortcuts"
            >
              <HelpCircle className="h-4 w-4" />
            </Button>
            <Link href="/settings/ai-keys">
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
                aria-label="Open AI key settings"
                title="AI key settings (Bring Your Own Key)"
              >
                <Key className="h-4 w-4" />
              </Button>
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1680px] flex-1 px-4 py-4">
        <div className={`grid grid-cols-1 gap-4 ${paneGridClass}`}>
          {/* ------------------------------ left: code ------------------------------ */}
          {leftCollapsed && !focusMode ? (
            <PaneRail
              side="left"
              label="Code"
              icon={<Code2 className="h-4 w-4" />}
              onExpand={() => setLeftCollapsed(false)}
            />
          ) : (
          <Card
            className={
              focusMode
                ? "hidden"
                : "flex flex-col border-zinc-200 dark:border-zinc-800 shadow-sm xl:h-[calc(100vh-8.5rem)]"
            }
          >
            <CardHeader className="px-4 pt-4 pb-2">
              <div className="flex items-center gap-2">
                <CardTitle className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-200">
                  <Code2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  Your code
                </CardTitle>
                <div className="ml-auto flex items-center gap-0.5">
                  <RecentSnippets
                    entries={recentSnips}
                    onLoad={loadRecentSnippet}
                    onRemove={removeRecentSnippetById}
                    onClear={clearRecentSnippets}
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-zinc-400 dark:text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-200"
                    onClick={copyCode}
                    disabled={!code.trim()}
                    aria-label="Copy code to clipboard"
                    title="Copy code to clipboard"
                  >
                    <ClipboardCopy className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-zinc-400 dark:text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-200"
                    onClick={downloadCode}
                    disabled={!code.trim()}
                    aria-label="Download code as a file"
                    title="Download code as a file"
                  >
                    <Download className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-zinc-400 dark:text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-200"
                    onClick={clearEditor}
                    disabled={!code.trim()}
                    aria-label="Clear the editor"
                    title="Clear the editor"
                  >
                    <Eraser className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-zinc-400 dark:text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-200"
                    onClick={() => setLeftCollapsed(true)}
                    aria-label="Collapse the code pane"
                    title="Collapse code pane"
                  >
                    <PanelLeftClose className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
              <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] gap-2">
                <Select value={language} onValueChange={changeLanguage}>
                  <SelectTrigger className="h-9 w-full" aria-label="Programming language">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="javascript">JavaScript</SelectItem>
                    <SelectItem value="python">Python</SelectItem>
                    <SelectItem value="cpp">C++</SelectItem>
                    <SelectItem value="java">Java</SelectItem>
                    <SelectItem value="go">Go</SelectItem>
                    <SelectItem value="ruby">Ruby</SelectItem>
                    <SelectItem value="sql">SQL</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  variant="outline"
                  size="icon"
                  onClick={autoDetectLanguage}
                  className="h-9 w-9 shrink-0 border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 hover:text-emerald-800 dark:hover:text-emerald-300"
                  aria-label="Auto-detect language from the code"
                  title="Auto-detect the language of your code"
                >
                  <Wand2 className="h-4 w-4" />
                </Button>
                <Select onValueChange={loadSample} key={language}>
                  <SelectTrigger className="h-9 w-full" aria-label="Load example program">
                    <SelectValue placeholder="Try an example..." />
                  </SelectTrigger>
                  <SelectContent>
                    {langSamples.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </CardHeader>
            <CardContent className="flex min-h-0 flex-1 flex-col gap-3 px-4 pb-4">
              <div className="flex min-h-[260px] flex-1 flex-col">
                <CodeEditor
                  code={code}
                  onChange={setCode}
                  placeholder={
                    language === "sql"
                      ? "CREATE TABLE users (…);\nINSERT INTO users VALUES (…);\nSELECT … FROM users;"
                      : language === "python"
                        ? "# Paste or write your own code here, then hit Visualize\nprint(\"hello\")"
                        : "// Paste or write your own code here, then hit Visualize\nconsole.log(\"hello\");"
                  }
                  activeLine={activeLine}
                  errorLine={parseErrorLine}
                  heat={showHeat ? lineHeat : undefined}
                  breakpoints={breakpoints}
                  onToggleBreakpoint={toggleBreakpoint}
                  onVisualize={runVisualize}
                />
              </div>

              {result?.parseError && (
                <div className="flex items-start gap-2 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 p-3 text-sm text-rose-700 dark:text-rose-300">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    <strong>Line {result.parseError.line}:</strong> {result.parseError.message}
                  </span>
                </div>
              )}

              {analyzeError && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 text-sm text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{analyzeError}</span>
                  <Button
                    size="sm"
                    variant="outline"
                    className="ml-auto h-8 shrink-0 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40"
                    onClick={retryLastRun}
                    aria-label="Retry the last run"
                    title="Retry the run that just failed"
                  >
                    <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                    Retry
                  </Button>
                </div>
              )}

              <div className="flex items-center gap-2">
                <Button
                  onClick={runVisualize}
                  className="h-11 flex-1 bg-emerald-600 text-white hover:bg-emerald-700"
                  aria-label={runsLocally ? "Visualize code" : "Run the code"}
                >
                  {analyzing ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="mr-2 h-4 w-4" />
                  )}
                  {analyzing
                    ? runsLocally
                      ? "Visualizing..."
                      : language === "python"
                        ? "Running real runtime..."
                        : language === "go" || language === "ruby"
                          ? "AI is simulating..."
                          : "Compiling & running..."
                    : "Visualize"}
                </Button>
                {analyzing && (
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={cancelVisualize}
                    className="h-11 w-11 shrink-0 border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                    aria-label="Cancel the running visualization"
                    title="Cancel the in-flight run"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>

              {/* outcome clue: did the code visualize, for every language */}
              <VizStatusStrip
                analyzing={analyzing}
                statusText={wasmStatus}
                language={language}
                result={result}
                hasResult={result !== null}
                execInfo={execInfo}
                isSql={isSql}
                hasDom={hasDom}
                outputCount={allOutputs.filter((o) => o.trim() !== "").length}
              />
              {prevRunStats && lastRunStats && (
                <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 p-3 text-xs">
                  <div className="flex items-center gap-1.5 font-medium text-zinc-700 dark:text-zinc-300">
                    <BarChart3 className="h-3.5 w-3.5" aria-hidden />
                    Run comparison
                    <span className="ml-auto font-normal text-zinc-400 dark:text-zinc-500">
                      vs previous {langLabel(prevRunStats.language)} run
                    </span>
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    <div className="rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-2">
                      <div className="text-[10px] uppercase tracking-wide text-zinc-400 dark:text-zinc-500">Steps</div>
                      <div className="mt-0.5 font-mono text-sm text-zinc-700 dark:text-zinc-200">
                        {prevRunStats.steps} <span aria-hidden>&rarr;</span> {lastRunStats.steps}
                        <span
                          className={`ml-1 text-[11px] ${
                            lastRunStats.steps > prevRunStats.steps
                              ? "text-amber-600 dark:text-amber-400"
                              : lastRunStats.steps < prevRunStats.steps
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-zinc-400 dark:text-zinc-500"
                          }`}
                        >
                          {lastRunStats.steps === prevRunStats.steps
                            ? "same"
                            : `${lastRunStats.steps > prevRunStats.steps ? "+" : ""}${lastRunStats.steps - prevRunStats.steps}`}
                        </span>
                      </div>
                    </div>
                    <div className="rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-2">
                      <div className="text-[10px] uppercase tracking-wide text-zinc-400 dark:text-zinc-500">Output lines</div>
                      <div className="mt-0.5 font-mono text-sm text-zinc-700 dark:text-zinc-200">
                        {prevRunStats.outputLines} <span aria-hidden>&rarr;</span> {lastRunStats.outputLines}
                        {prevRunStats.outputText !== lastRunStats.outputText && (
                          <span className="ml-1 text-[11px] text-amber-600 dark:text-amber-400">changed</span>
                        )}
                        {prevRunStats.outputText === lastRunStats.outputText &&
                          lastRunStats.outputLines > 0 && (
                            <span className="ml-1 text-[11px] text-zinc-400 dark:text-zinc-500">same</span>
                          )}
                      </div>
                    </div>
                    <div className="rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-2">
                      <div className="text-[10px] uppercase tracking-wide text-zinc-400 dark:text-zinc-500">Big-O</div>
                      <div className="mt-0.5 font-mono text-sm text-zinc-700 dark:text-zinc-200">
                        {prevRunStats.estimate ?? "—"} <span aria-hidden>&rarr;</span> {lastRunStats.estimate ?? "—"}
                        {prevRunStats.estimate && lastRunStats.estimate && prevRunStats.estimate !== lastRunStats.estimate && (
                          <span className="ml-1 text-[11px] text-amber-600 dark:text-amber-400">changed</span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}
              <p className="text-center text-xs text-zinc-400 dark:text-zinc-500">{LANG_HINTS[language]}</p>
            </CardContent>
          </Card>
          )}

          {/* --------------------------- center: flowchart --------------------------- */}
          {!focusMode && centerCollapsed ? (
            <PaneRail
              side="center"
              label="Visualize"
              icon={<Workflow className="h-4 w-4" />}
              onExpand={() => setCenterCollapsed(false)}
            />
          ) : (
          <Card
            className={`${focusMode ? "mx-auto w-full max-w-[1200px]" : ""} flex flex-col border-zinc-200 dark:border-zinc-800 shadow-sm xl:h-[calc(100vh-8.5rem)]`}
          >
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 px-4 pt-4 pb-2">
              <CardTitle className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-200">
                <Workflow className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                {isSql ? "Database visualizer" : "Execution flow"}
              </CardTitle>
              <div className="flex items-center gap-3">
                {!isSql && (
                <div className="hidden items-center gap-3 text-[11px] text-zinc-500 dark:text-zinc-400 2xl:flex">
                  <span className="flex items-center gap-1">
                    <span className="inline-block h-3 w-4 rounded-sm border border-zinc-400 bg-white dark:border-zinc-600 dark:bg-zinc-800" /> step
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="inline-block h-3 w-3 rotate-45 border border-amber-500 bg-amber-50 dark:bg-amber-950/40" /> decision
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="inline-block h-3 w-4 -skew-x-12 rounded-sm border border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40" /> output
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-amber-500" /> loop
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="inline-block h-3 w-4 rounded-full bg-emerald-300 dark:bg-emerald-700" /> trail
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="inline-block rounded-full bg-slate-600 px-1.5 text-[9px] font-bold leading-4 text-slate-100">7</span> value
                  </span>
                </div>
                )}
                {isSql && (
                <div className="hidden items-center gap-3 text-[11px] text-zinc-500 dark:text-zinc-400 2xl:flex">
                  <span className="flex items-center gap-1">
                    <span className="inline-block h-3 w-3 rounded-sm bg-emerald-200 dark:bg-emerald-800" /> added
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="inline-block h-3 w-3 rounded-sm bg-amber-200 dark:bg-amber-800" /> updated
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="inline-block h-3 w-3 rounded-sm bg-rose-200 dark:bg-rose-800" /> deleted
                  </span>
                </div>
                )}
                <div className="flex min-w-0 shrink flex-wrap items-center gap-1 border-l border-zinc-200 dark:border-zinc-800 pl-3">
                  {!focusMode && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-zinc-500 dark:text-zinc-400 hover:text-emerald-700 dark:hover:text-emerald-300"
                      onClick={() => setCenterCollapsed(true)}
                      aria-label="Collapse the visualization pane"
                      title="Collapse visualization pane"
                    >
                      <PanelTopClose className="h-4 w-4" />
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    className={`h-8 w-8 ${focusMode ? "text-emerald-600 dark:text-emerald-400" : "text-zinc-500 dark:text-zinc-400"} hover:text-emerald-700 dark:hover:text-emerald-300`}
                    onClick={() => setFocusMode((v) => !v)}
                    aria-pressed={focusMode}
                    aria-label="Toggle focus mode"
                    title="Focus mode (F) — hide the code editor and inspector to give the visualization the full width"
                  >
                    {focusMode ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                  </Button>
                  <button
                    onClick={() => setSideTab("progress")}
                    className="flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 text-xs font-medium text-zinc-600 dark:text-zinc-300 transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-emerald-700 dark:hover:text-emerald-300"
                    aria-label="Open learning progress"
                    title={`Learning progress — level ${levelForXp(learning.xp).level} (${levelForXp(learning.xp).title}), ${learning.streakDays}-day streak${review.dueNow > 0 ? `, ${review.dueNow} review${review.dueNow === 1 ? "" : "s"} due` : ""}`}
                  >
                    <Flame
                      className={`h-3.5 w-3.5 ${learning.streakDays > 0 ? "text-amber-500" : "text-zinc-400 dark:text-zinc-500 dark:text-zinc-400"}`}
                      aria-hidden
                    />
                    <span className="font-mono">LVL {levelForXp(learning.xp).level}</span>
                    {review.dueNow > 0 && (
                      <span
                        className="ml-0.5 h-1.5 w-1.5 rounded-full bg-amber-500"
                        aria-hidden
                      />
                    )}
                  </button>
                  {!isSql && execInfo && (
                    <span
                      className={`flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-[11px] font-semibold ${
                        execInfo.mode === "real"
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                          : execInfo.mode === "hybrid"
                            ? "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                            : "border-zinc-200 bg-zinc-100 text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-300"
                      }`}
                      role="status"
                      title={
                        execInfo.mode === "real"
                          ? "Executed by a real runtime — steps, variables and output are genuine"
                          : execInfo.mode === "hybrid"
                            ? "Real compile & run for genuine output; step trace is AI-inferred"
                            : "AI simulation — no runtime is available for this language"
                      }
                    >
                      {execInfo.mode === "real" ? (
                        <CircleCheck className="h-3.5 w-3.5" aria-hidden />
                      ) : execInfo.mode === "hybrid" ? (
                        <FlaskConical className="h-3.5 w-3.5" aria-hidden />
                      ) : (
                        <Bot className="h-3.5 w-3.5" aria-hidden />
                      )}
                      {execInfo.mode === "real" ? "Real run" : execInfo.mode === "hybrid" ? "Hybrid run" : "AI sim"}
                      {execInfo.runtime && (
                        <span className="hidden font-normal opacity-75 lg:inline">{execInfo.runtime}</span>
                      )}
                    </span>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-zinc-500 dark:text-zinc-400 hover:text-emerald-700 dark:hover:text-emerald-300"
                    onClick={copyShareLink}
                    aria-label="Copy share link"
                    title="Copy a link that reopens this exact program, current step and breakpoints"
                  >
                    <Share2 className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-zinc-500 dark:text-zinc-400 hover:text-emerald-700 dark:hover:text-emerald-300"
                    onClick={exportReport}
                    disabled={steps.length === 0}
                    aria-label="Export execution report as Markdown"
                    title="Export execution report (.md)"
                  >
                    <FileDown className="h-4 w-4" />
                  </Button>
                  {isSql && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 shrink-0 gap-1.5 border-emerald-200 dark:border-emerald-900 px-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 hover:text-emerald-800 dark:hover:text-emerald-300"
                      onClick={() => setSideTab("sqllearn")}
                      aria-label="Open the SQL Learn tab — challenges, cheat sheet and query explainer"
                      title="SQL Learn — challenges, cheat sheet, query explainer"
                    >
                      <GraduationCap className="h-3.5 w-3.5" />
                      Learn
                    </Button>
                  )}
                  {isSql && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-zinc-500 dark:text-zinc-400 hover:text-emerald-700 dark:hover:text-emerald-300"
                      onClick={() => setSchemaOpen(true)}
                      aria-label="Open schema designer"
                      title="Schema designer — generate sample data from CREATE TABLE DDL"
                    >
                      <Table2 className="h-4 w-4" />
                    </Button>
                  )}
                  {isSql && sqlHistory.length > 0 && (
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-zinc-500 dark:text-zinc-400 hover:text-emerald-700 dark:hover:text-emerald-300"
                          aria-label="Query history"
                          title="Query history — reload a previously run SQL script"
                        >
                          <Clock className="h-4 w-4" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent align="end" className="w-80 p-2">
                        <div className="flex items-center gap-2 px-1 pb-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-200">
                          <Clock className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />
                          Query history
                          <span className="ml-auto text-[10px] font-normal text-zinc-400 dark:text-zinc-500">
                            last {sqlHistory.length} run{sqlHistory.length === 1 ? "" : "s"}
                          </span>
                        </div>
                        <ul className="max-h-64 space-y-1 overflow-y-auto fc-scroll" aria-label="Previously run SQL scripts">
                          {sqlHistory.map((s, i) => {
                            const firstLine = s.split("\n").find((l) => l.trim())?.trim() ?? "(empty)";
                            const lineCount = s.split("\n").filter((l) => l.trim()).length;
                            return (
                              <li key={i}>
                                <button
                                  onClick={() => {
                                    setCode(s);
                                    toast({ title: `Loaded from history`, description: "Script is in the editor — hit Visualize to run it." });
                                  }}
                                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                                  aria-label={`Load history entry ${i + 1} into the editor`}
                                  title={s}
                                >
                                  <span className="w-4 shrink-0 font-mono text-[10px] text-zinc-400 dark:text-zinc-500">{i + 1}</span>
                                  <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-zinc-700 dark:text-zinc-200">{firstLine}</code>
                                  <span className="shrink-0 text-[10px] text-zinc-400 dark:text-zinc-500">
                                    {lineCount} line{lineCount === 1 ? "" : "s"}
                                  </span>
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </PopoverContent>
                    </Popover>
                  )}
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-zinc-500 dark:text-zinc-400 hover:text-emerald-700 dark:hover:text-emerald-300"
                        aria-label="Execution insights"
                        title="Execution insights"
                      >
                        <BarChart3 className="h-4 w-4" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="end" className="w-72">
                      <div className="flex items-center gap-2 text-sm font-semibold text-zinc-700 dark:text-zinc-200">
                        <Layers className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                        Execution insights
                      </div>
                      {steps.length === 0 ? (
                        <p className="mt-2 text-sm text-zinc-400 dark:text-zinc-500">
                          Visualize a program to see step counts, output stats and the hottest lines.
                        </p>
                      ) : (
                        <>
                          {complexity.estimate && (
                            <div className="mt-2 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 p-2.5">
                              <div className="flex items-center gap-2">
                                <Gauge className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                <span className="font-mono text-sm font-bold text-emerald-800 dark:text-emerald-300">{complexity.estimate}</span>
                                <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">estimated time</span>
                              </div>
                              <p className="mt-1 text-[11px] leading-snug text-emerald-800 dark:text-emerald-300/80">{complexity.basis}.</p>
                              {complexity.recursion && (
                                <p className="mt-0.5 text-[11px] leading-snug text-emerald-800 dark:text-emerald-300/80">
                                  Recursion: {complexity.recursion}.
                                </p>
                              )}
                            </div>
                          )}
                          <div className="mt-3 grid grid-cols-2 gap-2">
                            <div className="rounded-lg border border-zinc-100 bg-zinc-50 dark:border-zinc-800/70 dark:bg-zinc-800/50 p-2 text-center">
                              <div className="font-mono text-lg font-semibold text-zinc-800 dark:text-zinc-200">{insights.total}</div>
                              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">steps</div>
                            </div>
                            <div className="rounded-lg border border-zinc-100 bg-zinc-50 dark:border-zinc-800/70 dark:bg-zinc-800/50 p-2 text-center">
                              <div className="font-mono text-lg font-semibold text-zinc-800 dark:text-zinc-200">{insights.outputs}</div>
                              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">output lines</div>
                            </div>
                            <div className="rounded-lg border border-zinc-100 bg-zinc-50 dark:border-zinc-800/70 dark:bg-zinc-800/50 p-2 text-center">
                              <div className="font-mono text-lg font-semibold text-zinc-800 dark:text-zinc-200">{insights.uniqueLines}</div>
                              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">lines executed</div>
                            </div>
                            <div className="rounded-lg border border-zinc-100 bg-zinc-50 dark:border-zinc-800/70 dark:bg-zinc-800/50 p-2 text-center">
                              <div className="font-mono text-lg font-semibold text-zinc-800 dark:text-zinc-200">{insights.calls}</div>
                              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">function calls</div>
                            </div>
                          </div>
                          {insights.hot.length > 0 && (
                            <div className="mt-3">
                              <p className="mb-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400">Hottest lines</p>
                              <ul className="space-y-1.5">
                                {insights.hot.map(([line, hits]) => (
                                  <li
                                    key={line}
                                    className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-0.5 text-xs transition-colors hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                                    onClick={() => {
                                      const idx = steps.findIndex((st) => st.line === line);
                                      if (idx >= 0) {
                                        stop();
                                        setStepIdx(idx);
                                      }
                                    }}
                                    title={`Jump to first step on line ${line}`}
                                  >
                                    <span className="w-10 shrink-0 font-mono text-zinc-500 dark:text-zinc-400">L{line}</span>
                                    <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                                      <div
                                        className="h-full rounded-full bg-emerald-500"
                                        style={{ width: `${Math.max((hits / insights.maxHits) * 100, 6)}%` }}
                                      />
                                    </div>
                                    <span className="w-8 shrink-0 text-right font-mono text-zinc-400 dark:text-zinc-500">{hits}×</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </>
                      )}
                    </PopoverContent>
                  </Popover>
                </div>
              </div>
            </CardHeader>
            <CardContent className="relative flex min-h-0 flex-1 flex-col gap-3 px-4 pb-4">
              {execInfo && !isSql && (
                <details
                  className={`shrink-0 rounded-lg border text-xs ${
                    execInfo.mode === "hybrid"
                      ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                      : execInfo.mode === "simulated"
                        ? "border-zinc-200 bg-zinc-100 text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-300"
                        : "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                  }`}
                >
                  <summary className="flex cursor-pointer select-none items-center gap-2 px-3 py-2 font-medium list-none [&::-webkit-details-marker]:hidden">
                    {execInfo.mode === "real" ? (
                      <CircleCheck className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    ) : execInfo.mode === "hybrid" ? (
                      <FlaskConical className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    ) : (
                      <Bot className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    )}
                    <span className="min-w-0 flex-1 truncate">
                      {execInfo.mode === "real"
                        ? `Real runtime — executed by ${execInfo.runtime ?? "the sandbox"}. What you see actually ran.`
                        : execInfo.mode === "hybrid"
                          ? "Hybrid — the program really compiled & ran; steps are AI-inferred and verified against the real output."
                          : "AI simulation — no runtime is available for this language; the trace may be inaccurate."}
                      {execInfo.diverged && (
                        <span className="ml-2 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                          output diverged
                        </span>
                      )}
                      {execInfo.timedOut && (
                        <span className="ml-2 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                          timed out
                        </span>
                      )}
                      {execInfo.truncated && (
                        <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                          trace truncated
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-[10px] font-normal opacity-60">details</span>
                  </summary>
                  <ul className="list-disc space-y-1 px-8 pb-2.5">
                    {(execInfo.limitations ?? []).map((l, i) => (
                      <li key={i} className="leading-snug">
                        {l}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {analyzing ? (
                <div
                  className="flex min-h-[420px] flex-1 flex-col items-center justify-center gap-5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900"
                  aria-live="polite"
                  aria-busy="true"
                >
                  <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400">
                    <Loader2 className="h-7 w-7 animate-spin" />
                  </div>
                  <p className="text-sm font-medium text-zinc-600 dark:text-zinc-300">
                    {wasmStatus ??
                      (language === "python"
                        ? "Running your Python on CPython (WebAssembly)…"
                        : language === "cpp" || language === "java" || language === "go"
                          ? `Compiling & running your ${langLabel(language)} in the sandbox… the AI step-trace can take up to a minute, please keep this tab open.`
                          : `Analyzing your ${langLabel(language)}…`)}
                  </p>
                  <div className="w-full max-w-sm space-y-2.5" aria-hidden="true">
                    <div className="h-3 w-3/4 animate-pulse rounded-full bg-zinc-200 dark:bg-zinc-700" />
                    <div className="h-3 w-full animate-pulse rounded-full bg-zinc-100 dark:bg-zinc-800" />
                    <div className="h-3 w-2/3 animate-pulse rounded-full bg-zinc-100 dark:bg-zinc-800" />
                    <div className="h-3 w-1/2 animate-pulse rounded-full bg-zinc-200 dark:bg-zinc-700" />
                  </div>
                </div>
              ) : (flow || isSql) && steps.length > 0 ? (
                <>
                  <div className="min-h-[420px] flex-1 overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 xl:h-auto">
                    {isSql && sqlRun ? (
                      <SqlTablesView
                        run={sqlRun}
                        stepIdx={Math.min(stepIdx, steps.length - 1)}
                        onJump={(i) => {
                          stop();
                          setStepIdx(i);
                        }}
                      />
                    ) : flow ? (
                      <FlowChartCanvas
                        flow={flow}
                        activeNodeId={activeNodeId}
                        visitedIds={visitedIds}
                        selectedNodeId={selectedNodeId}
                        onSelect={handleNodeClick}
                        visual={visual}
                      />
                    ) : null}
                  </div>

                  {/* current step strip — swipe left/right to step on touch devices */}
                  <div
                    className={`rounded-lg border px-3 py-2 text-sm ${
                      currentStep?.error
                        ? "border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300"
                        : "border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300"
                    }`}
                    role="status"
                    aria-live="polite"
                    onTouchStart={(e) => {
                      swipeStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
                    }}
                    onTouchEnd={(e) => {
                      const s = swipeStart.current;
                      swipeStart.current = null;
                      if (!s || steps.length < 2) return;
                      const dx = e.changedTouches[0].clientX - s.x;
                      const dy = e.changedTouches[0].clientY - s.y;
                      if (Math.abs(dx) >= 56 && Math.abs(dx) > Math.abs(dy) * 1.4) {
                        if (dx < 0) requestNext();
                        else requestPrev();
                      }
                    }}
                  >
                    {currentStep?.error ? (
                      <span className="font-medium">Runtime error: {currentStep.error}</span>
                    ) : (
                      <span className="flex items-center gap-2">
                        <MousePointerClick className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        <code key={stepIdx} className="strip-in truncate font-mono font-medium">{currentStep?.desc ?? "Ready"}</code>
                        {pausedByBreakpoint && !playing && (
                          <span
                            className="flex shrink-0 items-center gap-1 rounded-full bg-amber-100 dark:bg-amber-900/40 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300"
                            role="status"
                          >
                            <CircleDot className="h-3 w-3" />
                            breakpoint
                          </span>
                        )}
                        {atEnd && !currentStep?.error && steps.length > 1 && !pausedByBreakpoint && (
                          <span
                            className="flex shrink-0 items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white"
                            role="status"
                          >
                            <Flag className="h-3 w-3" />
                            finished
                          </span>
                        )}
                        {currentStep && currentStep.line > 0 && (
                          <span className="ml-auto shrink-0 text-xs text-emerald-600 dark:text-emerald-400/70">line {currentStep.line}</span>
                        )}
                        {steps.length > 1 && (
                          <span className="flex shrink-0 items-center gap-0.5 text-[10px] font-medium text-emerald-500/80 md:hidden" aria-hidden>
                            <ChevronLeft className="h-3 w-3" />
                            swipe
                            <ChevronRight className="h-3 w-3" />
                          </span>
                        )}
                      </span>
                    )}
                  </div>

                  {/* trace filter chips — next/prev/play land on matching steps only */}
                  <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Trace step filter">
                    <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Trace filter:</span>
                    {STEP_FILTERS.map((f) => (
                      <button
                        key={f.key}
                        type="button"
                        onClick={() => {
                          stop();
                          setStepFilter(f.key);
                        }}
                        title={f.hint}
                        aria-pressed={stepFilter === f.key}
                        className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          stepFilter === f.key
                            ? "bg-emerald-600 text-white"
                            : "border border-zinc-200 bg-white text-zinc-600 hover:border-emerald-300 hover:text-emerald-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-emerald-700 dark:hover:text-emerald-400"
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                    {stepFilter !== "all" && steps.length > 0 && (
                      <span className="text-[11px] text-zinc-500 dark:text-zinc-400" role="status">
                        {filteredStepIdxs.length} of {steps.length} steps match
                      </span>
                    )}
                    {showHeat && hottestLine && steps.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          stop();
                          setStepIdx(0);
                        }}
                        className="inline-flex items-center gap-1 rounded-full bg-amber-100 dark:bg-amber-900/40 px-2 py-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-200 dark:hover:bg-amber-900/60"
                        title="The line that executed the most steps — click to restart playback with the heatmap visible"
                      >
                        <Flame className="h-3 w-3" aria-hidden />
                        hottest: line {hottestLine.line} ({hottestLine.count} steps)
                      </button>
                    )}
                  </div>

                  {/* controls — grouped surface on mobile, plain on desktop */}
                  <div className="relative -mx-1 rounded-xl bg-white/95 px-1 py-1.5 shadow-sm ring-1 ring-zinc-200/80 backdrop-blur dark:bg-zinc-900/95 dark:ring-zinc-800/80 xl:m-0 xl:bg-transparent xl:p-0 xl:shadow-none xl:ring-0 xl:backdrop-blur-none">
                  <div className="flex flex-wrap items-center gap-3">
                    {/* transport buttons — wrap to a second row on narrow screens
                        now that bookmarks join the group */}
                    <div className="flex max-w-full flex-wrap items-center gap-1">
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-11 w-11"
                        onClick={() => {
                          stop();
                          setStepIdx(0);
                        }}
                        aria-label="Reset to first step"
                      >
                        <RotateCcw className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-11 w-11"
                        onClick={requestPrev}
                        disabled={stepIdx <= 0}
                        aria-label="Previous step"
                      >
                        <SkipBack className="h-4 w-4" />
                      </Button>
                      <Button
                        onClick={() => {
                          if (predictMode) return;
                          if (atEnd) {
                            setStepIdx(0);
                            setPausedByBreakpoint(false);
                            setPlaying(true);
                          } else {
                            setPausedByBreakpoint(false);
                            setPlaying((p) => !p);
                          }
                        }}
                        className="h-11 w-14 bg-emerald-600 text-white hover:bg-emerald-700"
                        aria-label={predictMode ? "Play disabled in predict mode" : playing ? "Pause" : "Play"}
                        title={predictMode ? "Playback is disabled while Predict mode is on" : undefined}
                      >
                        {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-11 w-11"
                        onClick={requestNext}
                        disabled={atEnd}
                        aria-label="Next step"
                      >
                        <SkipForward className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-11 w-11"
                        onClick={() => {
                          stop();
                          setStepIdx(Math.max(steps.length - 1, 0));
                        }}
                        disabled={atEnd}
                        aria-label="Jump to last step"
                        title="Jump to last step (End)"
                      >
                        <ChevronsRight className="h-4 w-4" />
                      </Button>
                      {/* bookmark current step + hop between bookmarks */}
                      <Button
                        variant={bookmarks.has(Math.min(stepIdx, steps.length - 1)) ? "default" : "outline"}
                        size="icon"
                        className={`h-11 w-11 ${bookmarks.has(Math.min(stepIdx, steps.length - 1)) ? "bg-amber-600 text-white hover:bg-amber-700" : ""}`}
                        onClick={toggleBookmark}
                        disabled={steps.length === 0}
                        aria-label={bookmarks.has(Math.min(stepIdx, steps.length - 1)) ? "Remove bookmark from current step" : "Bookmark current step"}
                        title="Bookmark current step (M) — pins are shown on the timeline"
                      >
                        <Bookmark
                          className={`h-4 w-4 ${bookmarks.has(Math.min(stepIdx, steps.length - 1)) ? "fill-current" : ""}`}
                        />
                      </Button>
                      {bookmarks.size > 0 && (
                        <>
                          <Button
                            variant="outline"
                            size="icon"
                            className="h-11 w-11"
                            onClick={() => jumpBookmark(-1)}
                            aria-label="Jump to previous bookmark"
                            title="Previous bookmark"
                          >
                            <ChevronLeft className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="outline"
                            size="icon"
                            className="h-11 w-11"
                            onClick={() => jumpBookmark(1)}
                            aria-label="Jump to next bookmark"
                            title="Next bookmark"
                          >
                            <ChevronRight className="h-4 w-4" />
                          </Button>
                        </>
                      )}
                    </div>

                    <div className="flex min-w-[180px] flex-1 flex-col gap-1">
                      <div className="flex items-center gap-3">
                        <TimelineScrubber
                          steps={steps}
                          stepIdx={Math.min(stepIdx, steps.length - 1)}
                          breakpoints={breakpoints}
                          bookmarks={bookmarks}
                          nodeKind={flow ? nodeKindLookup : undefined}
                          onJump={(i) => {
                            stop();
                            setStepIdx(i);
                          }}
                        />
                        <span className="w-20 shrink-0 text-center font-mono text-xs text-zinc-500 dark:text-zinc-400">
                          {Math.min(stepIdx, steps.length - 1)}/{steps.length - 1}
                        </span>
                      </div>
                    </div>

                    <Select
                      value={String(speedMs)}
                      onValueChange={(v) => setSpeedMs(Number(v))}
                    >
                      <SelectTrigger className="h-11 w-[92px]" aria-label="Playback speed">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SPEEDS.map((s) => (
                          <SelectItem key={s.value} value={s.value}>
                            {s.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    {/* narration toggle */}
                    <Button
                      variant={narrate ? "default" : "outline"}
                      size="icon"
                      onClick={() => setNarrate((v) => !v)}
                      className={`h-11 w-11 ${narrate ? "bg-emerald-600 text-white hover:bg-emerald-700" : ""}`}
                      aria-pressed={narrate}
                      aria-label="Narrate steps aloud"
                      title="Narrate each step aloud (N) — uses your browser's speech synthesis"
                    >
                      {narrate ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                    </Button>

                    {/* sound effects toggle */}
                    <Button
                      variant={sfxOn ? "default" : "outline"}
                      size="icon"
                      onClick={() => setSfxOn((v) => !v)}
                      className={`h-11 w-11 ${sfxOn ? "bg-emerald-600 text-white hover:bg-emerald-700" : ""}`}
                      aria-pressed={sfxOn}
                      aria-label="Toggle sound effects"
                      title="Sound effects (S) — blips for value changes, loop breaks, prints, calls and finish"
                    >
                      <AudioLines
                        className={`h-4 w-4 transition-opacity ${sfxOn ? "" : "opacity-40"}`}
                      />
                    </Button>

                    {/* loop playback toggle */}
                    <Button
                      variant={loop ? "default" : "outline"}
                      size="icon"
                      onClick={() => setLoop((v) => !v)}
                      className={`h-11 w-11 ${loop ? "bg-emerald-600 text-white hover:bg-emerald-700" : ""}`}
                      aria-pressed={loop}
                      aria-label="Loop playback"
                      title="Loop playback (L) — restart from step 1 when the end is reached"
                    >
                      <Repeat className="h-4 w-4" />
                    </Button>

                    {/* execution heatmap toggle — shades hot lines in the editor */}
                    <Button
                      variant={showHeat ? "default" : "outline"}
                      size="icon"
                      onClick={() => setShowHeat((v) => !v)}
                      className={`h-11 w-11 ${showHeat ? "bg-emerald-600 text-white hover:bg-emerald-700" : ""}`}
                      aria-pressed={showHeat}
                      aria-label="Toggle execution heatmap"
                      title="Execution heatmap (H) — shade lines by how often they ran"
                    >
                      <Flame className={`h-4 w-4 ${showHeat ? "" : "opacity-50"}`} />
                    </Button>

                    {/* compare two steps — time-travel variable diff */}
                    <Button
                      variant="outline"
                      onClick={() => setCompareOpen(true)}
                      className="h-11"
                      disabled={steps.length < 2}
                      aria-label="Compare two steps"
                      title="Compare two steps (C) — see which variables changed between any two steps"
                    >
                      <ArrowLeftRight className="h-4 w-4" />
                      <span className="ml-1.5 hidden sm:inline">Compare</span>
                    </Button>

                    {/* predict mode toggle + score */}
                    <div className="flex items-center gap-2">
                      <Button
                        variant={predictMode ? "default" : "outline"}
                        onClick={() => {
                          setPredictMode((m) => !m);
                          setPendingQ(null);
                        }}
                        className={`h-11 ${predictMode ? "bg-violet-600 text-white hover:bg-violet-700" : ""}`}
                        aria-pressed={predictMode}
                        title="Guess what happens next before each step"
                      >
                        <Target className="h-4 w-4" />
                        <span className="ml-1.5 hidden sm:inline">Predict</span>
                      </Button>
                      {predictMode && (predScore.correct > 0 || predScore.wrong > 0) && (
                        <div className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400" aria-label="Prediction score">
                          <span className="flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400">
                            <Check className="h-3.5 w-3.5" />
                            {predScore.correct}
                          </span>
                          <span className="flex items-center gap-0.5 text-rose-500">
                            <X className="h-3.5 w-3.5" />
                            {predScore.wrong}
                          </span>
                          {predScore.streak >= 2 && (
                            <span className="flex items-center gap-0.5 text-amber-600 dark:text-amber-400">
                              <Flame className="h-3.5 w-3.5" />
                              {predScore.streak}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  </div>
                </>
              ) : (
                <div className="flex min-h-[420px] flex-1 flex-col items-center justify-center gap-5 rounded-lg border border-dashed border-zinc-300 bg-zinc-50 dark:border-zinc-600 dark:bg-zinc-900/40 px-6 py-8 text-center">
                  <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 shadow-inner">
                    {isSql ? (
                      <Table2 className="h-8 w-8" />
                    ) : (
                      <Workflow className="h-8 w-8 soft-pulse" />
                    )}
                  </div>
                  <div className="max-w-md">
                    <h2 className="text-base font-semibold text-zinc-700 dark:text-zinc-200">
                      {isSql ? "Your database canvas awaits" : "Nothing on the canvas yet"}
                    </h2>
                    <p className="mt-1 text-sm leading-relaxed text-zinc-500 dark:text-zinc-400">
                      {isSql
                        ? "Run a query to watch rows appear, change and disappear table by table — with every step explained."
                        : "Visualize your code to get a step-by-step flowchart with live variables, memory, call stack and console output."}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <Button
                      size="sm"
                      onClick={runVisualize}
                      className="h-9 bg-emerald-600 text-white hover:bg-emerald-700"
                      aria-label={runsLocally ? "Visualize code" : "Run the code"}
                    >
                      <Sparkles className="mr-2 h-4 w-4" />
                      {runsLocally ? "Visualize now" : "Visualize"}
                    </Button>
                    {langSamples[0] && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-9"
                        onClick={() => loadSample(langSamples[0].id)}
                        aria-label="Load an example program"
                      >
                        Load an example
                      </Button>
                    )}
                  </div>
                  <p className="text-xs text-zinc-400 dark:text-zinc-500">
                    Tip: press{" "}
                    <kbd className="rounded border border-zinc-300 bg-white dark:border-zinc-600 dark:bg-zinc-800 px-1 py-0.5 font-mono">
                      Ctrl/⌘ + Enter
                    </kbd>{" "}
                    to visualize, or{" "}
                    <kbd className="rounded border border-zinc-300 bg-white dark:border-zinc-600 dark:bg-zinc-800 px-1 py-0.5 font-mono">?</kbd>{" "}
                    for shortcuts
                  </p>
                </div>
              )}

              {/* prediction overlay covers the flowchart + controls */}
              {pendingQ && (
                <PredictionOverlay
                  question={pendingQ}
                  stepDesc={steps[Math.min(stepIdx + 1, steps.length - 1)]?.desc ?? ""}
                  onResult={resolvePrediction}
                  onSkip={skipPrediction}
                />
              )}
            </CardContent>
          </Card>
          )}

          {/* ---------------------------- right: inspector ---------------------------- */}
          {rightCollapsed && !focusMode ? (
            <PaneRail
              side="right"
              label="Inspector"
              icon={<Layers className="h-4 w-4" />}
              onExpand={() => setRightCollapsed(false)}
            />
          ) : (
          <Card
            className={
              focusMode
                ? "hidden"
                : "flex flex-col border-zinc-200 dark:border-zinc-800 shadow-sm xl:h-[calc(100vh-8.5rem)]"
            }
          >
            <CardContent className="flex min-h-0 flex-1 flex-col px-4 py-4">
              <Tabs value={sideTab} onValueChange={setSideTab} className="flex min-h-0 flex-1 flex-col gap-3">
                <div className="flex items-center gap-1.5">
                <TabsList className="flex h-9 min-w-0 flex-1 items-center gap-1 overflow-x-auto fc-scroll">
                  <TabsTrigger value="vars" className="shrink-0 px-2.5 text-[11px]" title="Variables">Vars</TabsTrigger>
                  <TabsTrigger value="console" className="shrink-0 px-2.5 text-[11px]" title="Console output">Output</TabsTrigger>
                  {isSql && (
                    <TabsTrigger
                      value="sqllearn"
                      className="relative shrink-0 px-2.5 text-[11px]"
                      title="SQL learning lab — challenges, cheat sheet, query explainer"
                    >
                      Learn
                      {learnUnseen && (
                        <span
                          aria-hidden
                          className="absolute -right-0.5 -top-0.5 h-2 w-2 animate-pulse rounded-full bg-emerald-500 ring-2 ring-white dark:ring-zinc-900"
                        />
                      )}
                    </TabsTrigger>
                  )}
                  <TabsTrigger value="memory" className="shrink-0 px-2.5 text-[11px]" title="Memory view">Memory</TabsTrigger>
                  {!isSql && (
                    <TabsTrigger
                      value="data"
                      className="shrink-0 px-2.5 text-[11px]"
                      title="Advanced data views — array bar charts, pointer chips, matrices, step diff"
                    >
                      Data
                    </TabsTrigger>
                  )}
                  {hasDom && (
                    <TabsTrigger
                      value="dom"
                      className="relative shrink-0 px-2.5 text-[11px]"
                      title="Virtual DOM — watch the DOM tree grow step by step"
                    >
                      DOM
                      <span
                        aria-hidden
                        className="absolute -right-0.5 -top-0.5 h-2 w-2 animate-pulse rounded-full bg-emerald-500 ring-2 ring-white dark:ring-zinc-900"
                      />
                    </TabsTrigger>
                  )}
                  <TabsTrigger value="stack" className="shrink-0 px-2.5 text-[11px]" title="Call stack">Stack</TabsTrigger>
                  <TabsTrigger value="tree" className="shrink-0 px-2.5 text-[11px]" title="Recursion tree">Tree</TabsTrigger>
                  <TabsTrigger value="complexity" className="shrink-0 px-2.5 text-[11px]" title="Time complexity">Big-O</TabsTrigger>
                  <TabsTrigger value="charts" className="shrink-0 px-2.5 text-[11px]" title="Execution charts">Charts</TabsTrigger>
                  <TabsTrigger value="quiz" className="shrink-0 px-2.5 text-[11px]" title="Quiz mode">Quiz</TabsTrigger>
                  <TabsTrigger value="bugs" className="shrink-0 px-2.5 text-[11px]" title="Bug hunt mode — find the injected bugs">Bugs</TabsTrigger>
                  <TabsTrigger value="ai" className="shrink-0 px-2.5 text-[11px]" title="AI tutor">AI</TabsTrigger>
                  <TabsTrigger value="progress" className="shrink-0 px-2.5 text-[11px]" title="Learning progress">Progress</TabsTrigger>
                </TabsList>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 shrink-0 text-zinc-500 dark:text-zinc-400 hover:text-emerald-700 dark:hover:text-emerald-300"
                    onClick={() => setRightCollapsed(true)}
                    aria-label="Collapse the inspector pane"
                    title="Collapse inspector pane"
                  >
                    <PanelRightClose className="h-4 w-4" />
                  </Button>
                </div>

                <TabsContent value="vars" className="mt-0 flex min-h-0 flex-1 data-[state=inactive]:hidden">
                  <div className="max-h-[300px] min-h-[200px] w-full overflow-y-auto rounded-lg border border-zinc-200 dark:border-zinc-800 xl:max-h-none xl:h-full fc-scroll">
                    {currentStep && currentStep.vars.length > 0 ? (
                      <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
                        {currentStep.vars.map((v) => (
                          <li
                            key={`${v.scope}-${v.name}`}
                            className={`flex items-center justify-between gap-2 px-3 py-2.5 transition-colors ${
                              changedNames.has(v.name) ? "bg-amber-50 dark:bg-amber-950/40" : ""
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <VarHistory
                                steps={steps}
                                varName={v.name}
                                scope={v.scope}
                                currentStepIdx={stepIdx}
                                onJump={(i) => {
                                  stop();
                                  setStepIdx(i);
                                }}
                              />
                              <span
                                className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                                  v.scope === "global"
                                    ? "bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400"
                                    : "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300"
                                }`}
                              >
                                {v.scope === "global" ? "global" : v.scope}
                              </span>
                            </div>
                            <code
                              key={`${v.scope}-${v.name}-val-${stepIdx}`}
                              className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-sm ${
                                changedNames.has(v.name)
                                  ? "bg-amber-200/70 dark:bg-amber-800/60 text-amber-900 dark:text-amber-200 var-change"
                                  : "bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300"
                              }`}
                            >
                              {v.value}
                            </code>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="p-4 text-sm text-zinc-400 dark:text-zinc-500">No variables yet. Step through the code to see state.</p>
                    )}
                  </div>
                </TabsContent>

                <TabsContent
                  value="console"
                  className="mt-0 flex min-h-0 flex-1 flex-col gap-2 data-[state=inactive]:hidden"
                >
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Console</span>
                    <span
                      className="rounded-full bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500 dark:text-zinc-400"
                      aria-label="Output lines so far"
                    >
                      {outputsSoFar.length} line{outputsSoFar.length === 1 ? "" : "s"}
                    </span>
                    <div className="ml-auto flex items-center gap-0.5">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-zinc-400 dark:text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-200"
                        onClick={() => jumpOutput(-1)}
                        disabled={!hasPrevOutput}
                        aria-label="Jump to previous output line"
                        title="Previous output ([)"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-zinc-400 dark:text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-200"
                        onClick={() => jumpOutput(1)}
                        disabled={!hasNextOutput}
                        aria-label="Jump to next output line"
                        title="Next output (])"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-zinc-400 dark:text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-200"
                        onClick={copyOutput}
                        disabled={outputsSoFar.length === 0}
                        aria-label="Copy console output"
                        title="Copy all output"
                      >
                        <ClipboardCopy className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-zinc-400 dark:text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-200"
                        onClick={downloadOutput}
                        disabled={outputsSoFar.length === 0}
                        aria-label="Download console output"
                        title="Download output as .txt"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className={`h-7 w-7 ${wrapOutput ? "text-emerald-600 dark:text-emerald-400" : "text-zinc-400 dark:text-zinc-500 dark:text-zinc-400"} hover:text-emerald-700 dark:hover:text-emerald-300`}
                        onClick={() => setWrapOutput((w) => !w)}
                        aria-pressed={wrapOutput}
                        aria-label="Toggle line wrapping"
                        title={wrapOutput ? "Long lines wrap — click to scroll instead" : "Long lines scroll — click to wrap"}
                      >
                        <WrapText className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                  {execInfo?.mode === "hybrid" && typeof execInfo.stdout === "string" && (
                    <div className="mb-3 shrink-0 rounded-lg border border-amber-300 bg-amber-50 p-2.5 dark:border-amber-800 dark:bg-amber-950/40">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-300">
                        Real program stdout — verified sandbox run{execInfo.diverged ? " (inferred console diverged)" : ""}
                      </p>
                      <pre className="fc-scroll mt-1.5 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-xs leading-5 text-amber-900 dark:text-amber-200">
                        {execInfo.stdout || "(no output)"}
                      </pre>
                    </div>
                  )}
                  <div
                    ref={outputRef}
                    className="min-h-[180px] w-full flex-1 overflow-auto rounded-lg border border-zinc-800 bg-zinc-900 p-3 font-mono text-[13px] xl:h-full fc-scroll"
                  >
                    {isSql && sqlRun ? (
                      <SqlOutputPanel
                        run={sqlRun}
                        stepIdx={Math.min(stepIdx, sqlRun.steps.length - 1)}
                      />
                    ) : outputsSoFar.length > 0 ? (
                      outputsSoFar.map((line, i) => (
                        <div
                          key={i}
                          className={`flex gap-2 leading-6 ${
                            i === outputsSoFar.length - 1 ? "strip-in" : ""
                          } ${wrapOutput ? "" : "whitespace-nowrap"}`}
                        >
                          <span className="select-none text-zinc-600 dark:text-zinc-300">{i + 1}.</span>
                          <span
                            className={`${wrapOutput ? "whitespace-pre-wrap" : "whitespace-pre"} text-emerald-400`}
                          >
                            {line}
                          </span>
                        </div>
                      ))
                    ) : (
                      <p className="text-sm text-zinc-500 dark:text-zinc-400">
                        console.log output will appear here as the program runs...
                      </p>
                    )}
                  </div>
                </TabsContent>

                <TabsContent value="sqllearn" className="mt-0 flex min-h-0 flex-1 data-[state=inactive]:hidden">
                  <SqlLearnPanel
                    currentSql={
                      isSql && sqlRun ? sqlRun.steps[Math.min(stepIdx, sqlRun.steps.length - 1)]?.sql : undefined
                    }
                    solvedIds={learning.stats.sqlChallenges ?? []}
                    onSolved={(id) => award([{ type: "sql-challenge", id }])}
                    onLoad={(src) => {
                      setCode(src);
                      visualize(src, "sql");
                    }}
                  />
                </TabsContent>

                <TabsContent value="memory" className="mt-0 flex min-h-0 flex-1 data-[state=inactive]:hidden">
                  <MemoryPanel
                    vars={currentStep?.vars ?? []}
                    changedNames={changedNames}
                    prevVars={stepIdx > 0 ? steps[stepIdx - 1]?.vars : undefined}
                  />
                </TabsContent>

                {!isSql && (
                  <TabsContent value="data" className="mt-0 flex min-h-0 flex-1 data-[state=inactive]:hidden">
                    <DataStructuresPanel
                      vars={currentStep?.vars ?? []}
                      changedNames={changedNames}
                      prevVars={stepIdx > 0 ? steps[stepIdx - 1]?.vars : undefined}
                      stepIdx={Math.min(stepIdx, steps.length - 1)}
                    />
                  </TabsContent>
                )}

                {hasDom && (
                  <TabsContent value="dom" className="mt-0 flex min-h-0 flex-1 data-[state=inactive]:hidden">
                    <DomPanel snap={currentDom} prevSnap={prevDom} stepIdx={Math.min(stepIdx, steps.length - 1)} />
                  </TabsContent>
                )}

                <TabsContent value="stack" className="mt-0 flex min-h-0 flex-1 data-[state=inactive]:hidden">
                  <CallStackPanel frames={currentStep?.stack} />
                </TabsContent>

                <TabsContent value="tree" className="mt-0 flex min-h-0 flex-1 data-[state=inactive]:hidden">
                  <RecursionTreePanel
                    key={vizCode}
                    calls={result?.calls}
                    stepIdx={stepIdx}
                    onJump={(i) => {
                      stop();
                      setStepIdx(i);
                    }}
                  />
                </TabsContent>

                <TabsContent value="complexity" className="mt-0 flex min-h-0 flex-1 data-[state=inactive]:hidden">
                  <ComplexityPanel
                    key={vizCode}
                    code={vizCode}
                    language={language}
                    report={complexity}
                    runProgress={
                      steps.length > 1
                        ? (Math.min(stepIdx, steps.length - 1) + 1) / steps.length
                        : null
                    }
                    executedSteps={Math.min(stepIdx, steps.length - 1) + 1}
                    totalSteps={steps.length}
                  />
                </TabsContent>

                <TabsContent value="charts" className="mt-0 flex min-h-0 flex-1 data-[state=inactive]:hidden">
                  <ChartsPanel
                    steps={steps}
                    stepIdx={Math.min(stepIdx, steps.length - 1)}
                    nodeKind={flow ? nodeKindLookup : undefined}
                    onJump={(i) => {
                      stop();
                      setStepIdx(i);
                    }}
                  />
                </TabsContent>

                <TabsContent value="quiz" className="mt-0 flex min-h-0 flex-1 data-[state=inactive]:hidden">
                  <QuizPanel
                    key={vizCode}
                    code={vizCode}
                    language={language}
                    output={allOutputs}
                    onComplete={(correct, total) => award([{ type: "quiz", correct, total }])}
                    onReview={(correct, total) => award([{ type: "srs-review", correct, total }])}
                    onReviewed={refreshSrs}
                  />
                </TabsContent>

                <TabsContent value="bugs" className="mt-0 flex min-h-0 flex-1 data-[state=inactive]:hidden">
                  <BugHuntPanel
                    solvedIds={learning.stats.bugHuntSolved ?? []}
                    onLoad={(buggyCode) => {
                      setLanguage("javascript");
                      setCode(buggyCode);
                      visualize(buggyCode, "javascript");
                    }}
                    onSolved={(id, found, total, xp) =>
                      award([{ type: "bug-hunt", id, found, total, xp }])
                    }
                  />
                </TabsContent>

                <TabsContent value="ai" className="mt-0 flex min-h-0 flex-1 data-[state=inactive]:hidden">
                  <AiTutorPanel
                    code={vizCode}
                    language={language}
                    stepDesc={currentStep?.desc}
                    stepIndex={stepIdx}
                    totalSteps={Math.max(steps.length - 1, 0)}
                    nodeLabel={activeNodeId && flow?.nodes.get(activeNodeId)?.label}
                    nodeKind={activeNodeId && flow?.nodes.get(activeNodeId)?.kind}
                    vars={currentStep?.vars ?? []}
                    output={outputsSoFar}
                  />
                </TabsContent>

                <TabsContent value="progress" className="mt-0 flex min-h-0 flex-1 data-[state=inactive]:hidden">
                  <ProgressPanel
                    learning={learning}
                    challenge={
                      dailyChallenge
                        ? {
                            title: dailyChallenge.title,
                            language: langLabel(dailyChallenge.language),
                            done: dailyDone,
                            loaded: challengeLoaded,
                          }
                        : undefined
                    }
                    onLoadChallenge={() => dailyChallenge && loadSample(dailyChallenge.sampleId)}
                    review={review}
                  />
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>
          )}
        </div>
      </main>

      {/* command palette (Ctrl/⌘ + K) */}
      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        commands={paletteCommands}
      />

      {/* keyboard shortcuts dialog */}
      <Dialog open={shortcutsOpen} onOpenChange={setShortcutsOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Keyboard className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              Keyboard shortcuts
            </DialogTitle>
            <DialogDescription>Control playback without leaving the keyboard.</DialogDescription>
          </DialogHeader>
          <ul className="grid gap-2 text-sm">
            {SHORTCUTS.map((s) => (
              <li
                key={s.keys}
                className="flex items-center justify-between gap-3 rounded-lg border border-zinc-100 bg-zinc-50 dark:border-zinc-800/70 dark:bg-zinc-900/40 px-3 py-2"
              >
                <span className="text-zinc-600 dark:text-zinc-300">{s.label}</span>
                <kbd className="rounded border border-zinc-300 bg-white dark:border-zinc-600 dark:bg-zinc-800 px-1.5 py-0.5 font-mono text-xs text-zinc-600 dark:text-zinc-300">
                  {s.keys}
                </kbd>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>

      {/* schema designer (SQL mode): DDL in, sample INSERTs out — mounted on
          open so the DDL prefill always reflects the current editor code */}
      {schemaOpen && (
        <SchemaDesigner
          open
          onOpenChange={setSchemaOpen}
          code={code}
          onInsert={(inserts) => {
            setCode((c) => `${c}\n\n${inserts}`);
            toast({
              title: "INSERTs appended",
              description: "The generated rows were added to your editor — click Visualize to run them.",
            });
          }}
        />
      )}

      {/* compare two steps: variable diff between any two points in the trace */}
      {compareOpen && (
        <StepCompareDialog
          open
          onOpenChange={setCompareOpen}
          steps={steps.map((s) => ({ desc: s.desc, vars: s.vars }))}
          currentStepIdx={Math.min(stepIdx, steps.length - 1)}
          onJump={(i) => {
            stop();
            setStepIdx(i);
          }}
        />
      )}

      {/* sticky footer */}
      <footer className="mt-auto border-t border-zinc-200 bg-white pb-[calc(env(safe-area-inset-bottom)+64px)] dark:border-zinc-800 dark:bg-zinc-900 xl:pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex min-h-11 w-full max-w-[1680px] flex-wrap items-center justify-between gap-y-1 px-4 py-1 text-xs text-zinc-400 dark:text-zinc-500 sm:h-11 sm:flex-nowrap sm:py-0">
          <span>Code Visualizer — step-through flowcharts, breakpoints, insights, shareable links &amp; AI tutoring</span>
          <span className="hidden sm:inline">JavaScript &amp; SQL run in your browser. Python &amp; Ruby execute on real WebAssembly runtimes in your browser; C++, Java &amp; Go really compile &amp; run on the server (output genuine, steps AI-inferred where noted).</span>
        </div>
      </footer>

      {/* fixed mobile step bar — stepping is always one thumb-tap away */}
      {steps.length > 0 && !focusMode && (
        <div
          className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/95 xl:hidden"
          role="toolbar"
          aria-label="Playback controls"
        >
          <div className="mx-auto flex w-full max-w-[1680px] items-center gap-2 px-3 py-2">
            <Button
              variant="outline"
              size="icon"
              className="h-11 w-11 shrink-0"
              onClick={requestPrev}
              disabled={stepIdx <= 0}
              aria-label="Previous step"
            >
              <SkipBack className="h-4 w-4" />
            </Button>
            <Button
              onClick={() => {
                if (predictMode) return;
                if (atEnd) {
                  setStepIdx(0);
                  setPausedByBreakpoint(false);
                  setPlaying(true);
                } else {
                  setPausedByBreakpoint(false);
                  setPlaying((p) => !p);
                }
              }}
              className="h-11 flex-1 bg-emerald-600 text-white hover:bg-emerald-700"
              aria-label={playing ? "Pause" : "Play"}
              title={predictMode ? "Playback is disabled while Predict mode is on" : undefined}
            >
              {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              <span className="ml-1.5 text-sm font-medium">{playing ? "Pause" : "Play"}</span>
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="h-11 w-11 shrink-0"
              onClick={requestNext}
              disabled={atEnd}
              aria-label="Next step"
            >
              <SkipForward className="h-4 w-4" />
            </Button>
            <span
              className="w-16 shrink-0 text-center font-mono text-xs text-zinc-500 dark:text-zinc-400"
              aria-label="Current step"
            >
              {Math.min(stepIdx, steps.length - 1)}/{Math.max(steps.length - 1, 0)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
