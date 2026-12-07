// ---------------------------------------------------------------------------
// Chart data builders — pure functions that turn an execution trace into
// datasets for the animated Charts panel. Everything here is derived from the
// steps up to the current step index, so scrubbing back in time rewinds the
// charts as well.
// ---------------------------------------------------------------------------

import { ExecStep } from "./interpreter/interpreter";

// ----------------------------- line activity heatmap ------------------------

export type HeatKind =
  | "error"
  | "output"
  | "decision"
  | "io"
  | "return"
  | "break"
  | "end"
  | "process";

export const HEAT_COLORS: Record<HeatKind, string> = {
  error: "#f43f5e",
  output: "#10b981",
  decision: "#8b5cf6",
  io: "#34d399",
  return: "#3f3f46",
  break: "#fb7185",
  end: "#27272a",
  process: "#a1a1aa",
};

export interface HeatCell {
  /** how many steps in this bucket executed this line */
  hits: number;
  /** the dominant kind of those steps (colors the cell) */
  kind: HeatKind;
}

export interface LineHeatmap {
  /** source lines that executed, ascending (may be capped) */
  lines: number[];
  /** truncated flag when more lines exist than are shown */
  linesTruncated: number;
  /** step-index buckets, inclusive ranges */
  buckets: { start: number; end: number }[];
  /** key `${line}:${col}` -> cell */
  cells: Map<string, HeatCell>;
  /** highest hit count of any cell (for intensity scaling) */
  maxHits: number;
}

const MAX_COLS = 120;
const MAX_ROWS = 48;

function kindOfStep(s: ExecStep, nodeKind?: (id: string) => string | undefined): HeatKind {
  if (s.error) return "error";
  if (s.output != null) return "output";
  if (s.nodeId === "__end__") return "end";
  const k = s.nodeId ? nodeKind?.(s.nodeId) : undefined;
  switch (k) {
    case "decision":
      return "decision";
    case "io":
      return "io";
    case "return":
      return "return";
    case "break":
    case "continue":
      return "break";
    default:
      return "process";
  }
}

const KIND_PRIORITY: Record<HeatKind, number> = {
  error: 7,
  output: 6,
  decision: 5,
  io: 4,
  break: 3,
  return: 2,
  end: 1,
  process: 0,
};

/** Bucket the steps into at most MAX_COLS columns and map line hits per column. */
export function buildLineHeatmap(
  steps: ExecStep[],
  nodeKind?: (id: string) => string | undefined,
): LineHeatmap {
  const allLines = [...new Set(steps.filter((s) => s.line > 0).map((s) => s.line))].sort(
    (a, b) => a - b,
  );
  const lines = allLines.slice(0, MAX_ROWS);
  const shown = new Set(lines);
  const linesTruncated = allLines.length - lines.length;

  const bucketCount = Math.min(steps.length, MAX_COLS);
  const per = Math.ceil(steps.length / bucketCount);
  const buckets: { start: number; end: number }[] = [];
  for (let i = 0; i < steps.length; i += per) {
    buckets.push({ start: i, end: Math.min(i + per - 1, steps.length - 1) });
  }

  const cells = new Map<string, HeatCell>();
  let maxHits = 0;
  buckets.forEach((b, col) => {
    for (let i = b.start; i <= b.end; i++) {
      const s = steps[i];
      if (!s || s.line <= 0 || !shown.has(s.line)) continue;
      const kind = kindOfStep(s, nodeKind);
      const key = `${s.line}:${col}`;
      const cell = cells.get(key);
      if (cell) {
        cell.hits += 1;
        if (KIND_PRIORITY[kind] > KIND_PRIORITY[cell.kind]) cell.kind = kind;
      } else {
        cells.set(key, { hits: 1, kind });
      }
      maxHits = Math.max(maxHits, cells.get(key)!.hits);
    }
  });

  return { lines, linesTruncated, buckets, cells, maxHits };
}

// ----------------------------- numeric variable series ----------------------

export interface VarSeries {
  name: string;
  /** value per step, null when the variable did not exist yet at that step */
  points: (number | null)[];
  min: number;
  max: number;
}

const NUMERIC_RE = /^-?\d+(?:\.\d+)?$/;

/** Numeric scalar variables tracked across the whole trace (arrays excluded). */
export function buildNumericVarSeries(steps: ExecStep[], cap = 4): VarSeries[] {
  const names: string[] = [];
  const values = new Map<string, (number | null)[]>();
  for (let si = 0; si < steps.length; si++) {
    const seen = new Map<string, string>();
    for (const v of steps[si].vars) seen.set(v.name, v.value);
    for (const v of steps[si].vars) {
      if (!NUMERIC_RE.test(v.value.trim())) continue;
      if (!values.has(v.name)) {
        // variable just appeared: backfill nulls for all earlier steps
        names.push(v.name);
        values.set(v.name, new Array<number | null>(si).fill(null));
      }
    }
    for (const name of names) {
      const raw = seen.get(name);
      values.get(name)!.push(raw != null && NUMERIC_RE.test(raw.trim()) ? Number(raw) : null);
    }
  }
  const series: VarSeries[] = [];
  for (const name of names) {
    const points = values.get(name)!;
    const nums = points.filter((p): p is number => p != null);
    if (nums.length === 0) continue;
    series.push({
      name,
      points,
      min: Math.min(...nums),
      max: Math.max(...nums),
    });
  }
  // most interesting first: biggest value range
  series.sort((a, b) => b.max - b.min - (a.max - a.min));
  return series.slice(0, cap);
}

// ----------------------------- call depth series ----------------------------

/** Stack depth at every step (0 when the trace carries no stack data). */
export function buildCallDepthSeries(steps: ExecStep[]): number[] {
  return steps.map((s) => s.stack?.length ?? 0);
}

export function hasCallDepth(steps: ExecStep[]): boolean {
  return steps.some((s) => (s.stack?.length ?? 0) > 0);
}

// ----------------------------- line frequency -------------------------------

export interface LineFreqRow {
  line: number;
  hits: number;
}

/** Most-executed lines, hottest first. */
export function buildLineFrequency(steps: ExecStep[], cap = 6): LineFreqRow[] {
  const counts = new Map<number, number>();
  for (const s of steps) {
    if (s.line > 0) counts.set(s.line, (counts.get(s.line) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([line, hits]) => ({ line, hits }))
    .sort((a, b) => b.hits - a.hits || a.line - b.line)
    .slice(0, cap);
}
