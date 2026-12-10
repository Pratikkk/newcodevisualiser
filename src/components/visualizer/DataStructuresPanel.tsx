"use client";

// ---------------------------------------------------------------------------
// DataStructuresPanel — advanced data-structure visualization:
//   · arrays rendered as animated bars (numeric) or indexed boxes
//   · pointer chips: loop/index variables (i, j, lo, hi, ...) rendered under
//     the exact cell they point to
//   · 2D matrices rendered as labeled grids
//   · step-diff strip: "old → new" chips for every variable changed at the
//     current step
// Mobile-first: columns wrap while keeping pointer alignment, cells keep a
// 44px minimum touch width, and the whole panel scrolls vertically.
// ---------------------------------------------------------------------------

import { useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { BarChart3, Boxes, MousePointer2, Sigma } from "lucide-react";
import { VarSnapshot } from "@/lib/interpreter";

interface Props {
  vars: VarSnapshot[];
  changedNames: Set<string>;
  prevVars: VarSnapshot[] | undefined;
  stepIdx: number;
}

type View =
  | { kind: "array"; name: string; scope: string; items: string[]; truncated: boolean; numeric: boolean }
  | { kind: "matrix"; name: string; scope: string; rows: string[][]; truncated: boolean }
  | null;

/** Split on top-level commas, respecting quotes and nested brackets. */
function splitTopLevel(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  let q: string | null = null;
  for (const ch of s) {
    if (q) {
      cur += ch;
      if (ch === q) q = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      q = ch;
      cur += ch;
      continue;
    }
    if (ch === "[" || ch === "{") depth++;
    if (ch === "]" || ch === "}") depth--;
    if (ch === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  if (out.length > 0 || cur.trim() !== "") out.push(cur.trim());
  return out;
}

const TRUNCATION = /\.\.\.(?!\w)|\.\.\(/;

function parseArray(value: string): View {
  const v = value.trim();
  if (!v.startsWith("[") || !v.endsWith("]")) return null;
  const inner = v.slice(1, -1).trim();
  if (v.startsWith("[[")) {
    // matrix: [[a, b], [c, d]]
    const rows: string[][] = [];
    for (const row of splitTopLevel(inner)) {
      const r = row.trim();
      if (!r.startsWith("[") || !r.endsWith("]")) return null;
      rows.push(splitTopLevel(r.slice(1, -1).trim()));
    }
    return { kind: "matrix", name: "", scope: "", rows, truncated: TRUNCATION.test(inner) };
  }
  const items = inner === "" ? [] : splitTopLevel(inner);
  const numeric = items.length > 0 && items.every((it) => it !== "" && Number.isFinite(Number(it)));
  return {
    kind: "array",
    name: "",
    scope: "",
    items,
    truncated: TRUNCATION.test(inner) || /\[\.\.\.\]/.test(inner),
    numeric,
  };
}

/** variable names that are conventionally indices/pointers into arrays */
const POINTER_NAMES = new Set([
  "i", "j", "k", "lo", "hi", "low", "high", "mid", "left", "right", "l", "r",
  "start", "end", "first", "last", "cur", "curr", "idx", "index", "pos", "p",
  "q", "slow", "fast", "min", "max", "ptr", "front", "rear", "head", "tail",
  "top", "boundary", "leftIdx", "rightIdx", "boundaryIdx", "write", "read",
]);

function parsePointer(v: VarSnapshot, len: number): number | null {
  if (!POINTER_NAMES.has(v.name)) return null;
  const n = Number(v.value);
  return Number.isInteger(n) && n >= 0 && n < len ? n : null;
}

function BarCell({
  value,
  height,
  changed,
  index,
  reducedMotion,
  delay,
}: {
  value: number;
  height: number;
  changed: boolean;
  index: number;
  reducedMotion: boolean;
  delay: number;
}) {
  return (
    <motion.div
      className={`flex w-full flex-col items-center justify-end rounded-t-md ${
        changed ? "bg-amber-500" : "bg-emerald-500/80 dark:bg-emerald-600/80"
      }`}
      initial={reducedMotion ? false : { height: 4, opacity: 0 }}
      animate={{ height, opacity: 1 }}
      transition={{ delay, type: "spring", stiffness: 260, damping: 24 }}
      aria-hidden
    >
      <span className="pb-0.5 font-mono text-[10px] font-semibold text-white">{value}</span>
      <span className="sr-only">index {index}</span>
    </motion.div>
  );
}

export function DataStructuresPanel({ vars, changedNames, prevVars, stepIdx }: Props) {
  const reducedMotion = useReducedMotion();
  const [mode, setMode] = useState<"bars" | "boxes">("bars");

  // step diff: old → new for every variable changed at the current step
  const diffs = useMemo(() => {
    if (!prevVars || changedNames.size === 0) return [];
    const before = new Map(prevVars.map((v) => [`${v.scope}|${v.name}`, v.value]));
    return vars
      .filter((v) => changedNames.has(v.name))
      .map((v) => ({
        name: v.name,
        scope: v.scope,
        from: before.get(`${v.scope}|${v.name}`) ?? "(new)",
        to: v.value,
      }));
  }, [vars, prevVars, changedNames]);

  // pointer variables across all snapshots (numeric, index-like names)
  const pointers = useMemo(
    () =>
      vars
        .map((v) => ({ name: v.name, idx: Number(v.value) }))
        .filter((p) => POINTER_NAMES.has(p.name) && Number.isInteger(p.idx) && p.idx >= 0),
    [vars],
  );

  const views = useMemo(() => {
    const out: Array<{ view: NonNullable<View>; changed: boolean }> = [];
    for (const v of vars) {
      const parsed = parseArray(v.value);
      if (!parsed) continue;
      if (parsed.kind === "array") parsed.name = v.name;
      else parsed.name = v.name;
      parsed.scope = v.scope;
      out.push({ view: parsed, changed: changedNames.has(v.name) });
    }
    return out;
  }, [vars, changedNames]);

  if (views.length === 0 && diffs.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-zinc-300 bg-zinc-50 p-6 text-center dark:border-zinc-600 dark:bg-zinc-900/40">
        <BarChart3 className="h-5 w-5 text-zinc-400 dark:text-zinc-500" />
        <p className="text-sm text-zinc-500 dark:text-zinc-400">No arrays, matrices or changes at this step.</p>
        <p className="text-xs text-zinc-400 dark:text-zinc-500">
          Create an array, a 2D matrix or step forward to see bar charts, pointer chips and value diffs here.
        </p>
      </div>
    );
  }

  return (
    <div className="max-h-[300px] min-h-[200px] w-full space-y-4 overflow-y-auto rounded-lg border border-zinc-200 p-3 xl:max-h-none xl:h-full fc-scroll dark:border-zinc-800">
      {/* step diff strip */}
      {diffs.length > 0 && (
        <section aria-label="Changes at the current step">
          <div className="mb-1.5 flex items-center gap-1.5">
            <Sigma className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
            <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
              Changed at step {stepIdx + 1}
            </h3>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {diffs.map((d) => (
              <span
                key={`${d.scope}-${d.name}`}
                className="inline-flex max-w-full items-center gap-1 overflow-hidden rounded-full border border-amber-300 bg-amber-50 px-2 py-1 font-mono text-[11px] dark:border-amber-800 dark:bg-amber-950/40"
              >
                <code className="shrink-0 font-semibold text-amber-900 dark:text-amber-200">{d.name}</code>
                <span className="shrink-0 text-amber-400 dark:text-amber-600">→</span>
                <span className="truncate text-zinc-500 line-through dark:text-zinc-400">{d.from}</span>
                <span className="shrink-0 text-amber-500 dark:text-amber-400">→</span>
                <span className="truncate font-semibold text-emerald-700 dark:text-emerald-300">{d.to}</span>
              </span>
            ))}
          </div>
        </section>
      )}

      {/* mode toggle — only when there is a numeric array to chart */}
      {views.some((v) => v.view.kind === "array" && v.view.numeric) && (
        <div
          className="flex items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 p-1 dark:border-zinc-700 dark:bg-zinc-900"
          role="group"
          aria-label="Array display mode"
        >
          <button
            type="button"
            onClick={() => setMode("bars")}
            aria-pressed={mode === "bars"}
            className={`flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors ${
              mode === "bars"
                ? "bg-emerald-600 text-white"
                : "text-zinc-600 hover:text-emerald-700 dark:text-zinc-300 dark:hover:text-emerald-400"
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            Bars
          </button>
          <button
            type="button"
            onClick={() => setMode("boxes")}
            aria-pressed={mode === "boxes"}
            className={`flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors ${
              mode === "boxes"
                ? "bg-emerald-600 text-white"
                : "text-zinc-600 hover:text-emerald-700 dark:text-zinc-300 dark:hover:text-emerald-400"
            }`}
          >
            <Boxes className="h-3.5 w-3.5" />
            Boxes
          </button>
        </div>
      )}

      {/* arrays */}
      {views.map(({ view, changed }) => {
        if (view.kind === "matrix") {
          const cols = Math.max(...view.rows.map((r) => r.length), 1);
          const prev = prevVars?.find((p) => p.name === view.name && p.scope === view.scope);
          const prevRows = prev ? parseArray(prev.value) : null;
          return (
            <section key={`${view.scope}-${view.name}`} aria-label={`Matrix ${view.name}`}>
              <div className="mb-1.5 flex items-center gap-2">
                <code className="font-mono text-sm font-semibold text-zinc-700 dark:text-zinc-200">{view.name}</code>
                <span className="rounded-full bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                  matrix · {view.rows.length}×{cols}
                </span>
                {changed && (
                  <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                    just changed
                  </span>
                )}
              </div>
              <div className="overflow-x-auto pb-1 fc-scroll">
                <div
                  className="inline-grid gap-0.5"
                  style={{ gridTemplateColumns: `repeat(${cols + 1}, minmax(40px, 1fr))` }}
                >
                  {/* column headers */}
                  <span />
                  {Array.from({ length: cols }, (_, c) => (
                    <span key={`ch-${c}`} className="text-center font-mono text-[9px] text-zinc-400 dark:text-zinc-500">
                      {c}
                    </span>
                  ))}
                  {view.rows.map((row, r) => (
                    <div key={`row-${r}`} className="contents">
                      <span className="flex items-center justify-end pr-1.5 font-mono text-[9px] text-zinc-400 dark:text-zinc-500">
                        {r}
                      </span>
                      {Array.from({ length: cols }, (_, c) => {
                        const val = row[c] ?? "";
                        const prevVal = prevRows?.kind === "matrix" ? prevRows.rows[r]?.[c] : undefined;
                        const cellChanged = changed && prevVal !== undefined && prevVal !== val;
                        return (
                          <motion.span
                            key={`cell-${r}-${c}`}
                            className={`flex min-h-[30px] items-center justify-center rounded-md border px-1 font-mono text-xs ${
                              cellChanged
                                ? "border-amber-500 bg-amber-100 dark:bg-amber-950/60"
                                : "border-zinc-200 bg-white text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
                            }`}
                            initial={reducedMotion || !cellChanged ? false : { scale: 0.6, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            transition={{ delay: reducedMotion ? 0 : Math.min((r * cols + c) * 0.02, 0.4) }}
                          >
                            {val}
                          </motion.span>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
              {view.truncated && (
                <p className="mt-1 text-[10px] text-zinc-400 dark:text-zinc-500">Large matrix — showing what fits in the snapshot.</p>
              )}
            </section>
          );
        }

        // flat array
        const nums = view.items.map((it) => Number(it));
        const isNums = view.numeric && mode === "bars";
        const min = isNums ? Math.min(...nums) : 0;
        const max = isNums ? Math.max(...nums) : 0;
        const prev = prevVars?.find((p) => p.name === view.name && p.scope === view.scope);
        const prevParsed = prev ? parseArray(prev.value) : null;
        const prevItems = prevParsed?.kind === "array" ? prevParsed.items : null;
        const attached = pointers.filter((p) => p.idx < view.items.length);

        return (
          <section key={`${view.scope}-${view.name}`} aria-label={`Array ${view.name}`}>
            <div className="mb-1.5 flex items-center gap-2">
              <code className="font-mono text-sm font-semibold text-zinc-700 dark:text-zinc-200">{view.name}</code>
              <span className="rounded-full bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                array · len {view.items.length}
              </span>
              {changed && (
                <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                  just changed
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {view.items.map((item, i) => {
                const idxChanged = changed && prevItems !== null && prevItems[i] !== item;
                const here = attached.filter((p) => p.idx === i);
                return (
                  <div key={i} className="flex min-w-[44px] flex-col items-center gap-0.5">
                    {isNums ? (
                      <div className="flex h-[92px] w-full items-end" aria-hidden>
                        <BarCell
                          value={nums[i]}
                          height={18 + (max === min ? 40 : ((nums[i] - min) / (max - min)) * 68)}
                          changed={idxChanged}
                          index={i}
                          reducedMotion={!!reducedMotion}
                          delay={Math.min(i * 0.03, 0.5)}
                        />
                      </div>
                    ) : (
                      <motion.span
                        className={`flex w-full items-center justify-center rounded-md border px-1 py-1.5 font-mono text-xs ${
                          idxChanged
                            ? "border-amber-500 bg-amber-100 dark:bg-amber-950/60"
                            : "border-zinc-200 bg-white text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
                        }`}
                        initial={reducedMotion || !idxChanged ? false : { scale: 0.6, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        transition={{ delay: reducedMotion ? 0 : Math.min(i * 0.03, 0.5) }}
                      >
                        {item}
                      </motion.span>
                    )}
                    <span className="font-mono text-[9px] text-zinc-400 dark:text-zinc-500">{i}</span>
                    {/* pointer chips — aligned under the exact cell */}
                    <span className="flex h-5 items-center gap-0.5" aria-label={here.map((p) => `${p.name} → index ${p.idx}`).join(", ")}>
                      {here.map((p) => (
                        <span
                          key={p.name}
                          className="inline-flex items-center rounded-full bg-emerald-600 px-1.5 font-mono text-[9px] font-bold text-white"
                          title={`${p.name} points here (index ${p.idx})`}
                        >
                          <MousePointer2 className="mr-0.5 h-2.5 w-2.5" aria-hidden />
                          {p.name}
                        </span>
                      ))}
                    </span>
                  </div>
                );
              })}
              {view.truncated && (
                <span className="self-center px-1 text-xs text-zinc-400 dark:text-zinc-500">large array — partial view</span>
              )}
            </div>
          </section>
        );
      })}

      <p className="text-[10px] text-zinc-400 dark:text-zinc-500">
        amber = changed at this step · green ↑ chips = pointer variables at that index
      </p>
    </div>
  );
}
