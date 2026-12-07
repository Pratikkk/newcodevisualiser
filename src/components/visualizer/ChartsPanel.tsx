"use client";

import { useMemo } from "react";
import { Activity, ChartSpline, Flame, Layers3 } from "lucide-react";
import { ExecStep } from "@/lib/interpreter";
import {
  buildCallDepthSeries,
  buildLineFrequency,
  buildLineHeatmap,
  buildNumericVarSeries,
  hasCallDepth,
  HEAT_COLORS,
  HeatKind,
  LineHeatmap,
  VarSeries,
} from "@/lib/charts";

interface Props {
  steps: ExecStep[];
  stepIdx: number;
  nodeKind?: (id: string) => string | undefined;
  onJump: (i: number) => void;
}

// ----------------------------- heatmap --------------------------------------

const KIND_LABELS: Record<HeatKind, string> = {
  error: "error",
  output: "print / output",
  decision: "decision",
  io: "input / output",
  return: "return",
  break: "break / continue",
  end: "program end",
  process: "statement",
};

function HeatmapChart({
  heatmap,
  stepIdx,
  onJump,
}: {
  heatmap: LineHeatmap;
  stepIdx: number;
  onJump: (i: number) => void;
}) {
  // which column contains the current step
  const curCol = useMemo(() => {
    const idx = heatmap.buckets.findIndex((b) => stepIdx >= b.start && stepIdx <= b.end);
    return idx >= 0 ? idx : -1;
  }, [heatmap, stepIdx]);

  return (
    <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white p-2 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex flex-col gap-[3px]">
        {heatmap.lines.map((line) => (
          <div key={line} className="flex items-center gap-1.5">
            <span
              className={`w-9 shrink-0 text-right font-mono text-[10px] ${
                heatmap.buckets.some(
                  (b, c) =>
                    c === curCol &&
                    heatmap.cells.has(`${line}:${c}`),
                )
                  ? "font-bold text-emerald-700 dark:text-emerald-400"
                  : "text-zinc-400 dark:text-zinc-500"
              }`}
            >
              L{line}
            </span>
            <div className="flex min-w-0 flex-1 gap-[3px]">
              {heatmap.buckets.map((b, col) => {
                const cell = heatmap.cells.get(`${line}:${col}`);
                const intensity = cell ? 0.3 + (0.7 * cell.hits) / heatmap.maxHits : 0;
                const isCurrent = col === curCol;
                return (
                  <button
                    key={col}
                    type="button"
                    disabled={!cell}
                    onClick={() => onJump(b.start)}
                    className={`chart-cell h-3.5 flex-1 min-w-[6px] rounded-[3px] ${isCurrent ? "ring-1 ring-emerald-600 dark:ring-emerald-400 ring-offset-0" : ""}`}
                    style={{
                      backgroundColor: cell
                        ? HEAT_COLORS[cell.kind]
                        : "rgb(244 244 245)", // zinc-100
                      opacity: cell ? intensity : 1,
                    }}
                    aria-label={
                      cell
                        ? `Line ${line}, ${cell.hits} hit${cell.hits === 1 ? "" : "s"} in steps ${b.start + 1}–${b.end + 1} (${KIND_LABELS[cell.kind]})`
                        : `Line ${line}, no activity in steps ${b.start + 1}–${b.end + 1}`
                    }
                    title={
                      cell
                        ? `L${line} · ${cell.hits}× in steps ${b.start + 1}–${b.end + 1} · ${KIND_LABELS[cell.kind]}`
                        : undefined
                    }
                  />
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {heatmap.linesTruncated > 0 && (
        <p className="mt-1.5 text-[10px] text-zinc-400 dark:text-zinc-500">
          +{heatmap.linesTruncated} more line{heatmap.linesTruncated === 1 ? "" : "s"} not shown
        </p>
      )}
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
        {(["decision", "output", "error", "process"] as HeatKind[]).map((k) => (
          <span key={k} className="flex items-center gap-1 text-[10px] text-zinc-500 dark:text-zinc-400">
            <span
              className="inline-block h-2.5 w-2.5 rounded-sm"
              style={{ backgroundColor: HEAT_COLORS[k] }}
              aria-hidden
            />
            {KIND_LABELS[k]}
          </span>
        ))}
      </div>
    </div>
  );
}

// ----------------------------- sparkline series ------------------------------

function sparkSegments(points: (number | null)[], y: (v: number) => number, x: (i: number) => number) {
  // split into consecutive runs of non-null values
  const segs: string[] = [];
  let cur: string[] = [];
  points.forEach((p, i) => {
    if (p == null) {
      if (cur.length > 1) segs.push(cur.join(" "));
      cur = [];
      return;
    }
    cur.push(`${x(i).toFixed(1)},${y(p).toFixed(1)}`);
  });
  if (cur.length > 1) segs.push(cur.join(" "));
  return segs;
}

function VarSparkline({
  series,
  stepIdx,
}: {
  series: VarSeries;
  stepIdx: number;
}) {
  const W = 300;
  const H = 56;
  const padY = 6;
  const range = Math.max(series.max - series.min, 1e-9);
  const y = (v: number) => padY + (1 - (v - series.min) / range) * (H - 2 * padY);
  const x = (i: number) => (i / Math.max(series.points.length - 1, 1)) * (W - 8) + 4;

  const cur = series.points[Math.min(stepIdx, series.points.length - 1)];
  const segs = sparkSegments(series.points, y, x);
  const playedSegs = sparkSegments(series.points.slice(0, Math.min(stepIdx + 1, series.points.length)), y, x);

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      className="h-14 w-full"
      role="img"
      aria-label={`Value of ${series.name} over time`}
    >
      {/* full history, dimmed */}
      {segs.map((pts, i) => (
        <polyline key={`full-${i}`} points={pts} fill="none" className="stroke-zinc-200 dark:stroke-zinc-700" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
      ))}
      {/* played portion */}
      {playedSegs.map((pts, i) => (
        <polyline key={`played-${i}`} points={pts} fill="none" className="stroke-emerald-600 dark:stroke-emerald-400" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      ))}
      {/* current value marker */}
      {cur != null && (
        <g className="chart-marker" transform={`translate(${x(Math.min(stepIdx, series.points.length - 1))} ${y(cur)})`}>
          <circle r="4" className="fill-emerald-600 dark:fill-emerald-400" />
          <circle r="7" fill="none" className="chart-marker-ring stroke-emerald-600 dark:stroke-emerald-400" strokeWidth="1.2" opacity="0.4" />
        </g>
      )}
    </svg>
  );
}

function DepthChart({
  depth,
  stepIdx,
}: {
  depth: number[];
  stepIdx: number;
}) {
  const W = 300;
  const H = 56;
  const maxD = Math.max(...depth, 1);
  const y = (v: number) => 6 + (1 - v / maxD) * (H - 12);
  const x = (i: number) => (i / Math.max(depth.length - 1, 1)) * (W - 8) + 4;

  const fullPts = depth.map((d, i) => `${x(i).toFixed(1)},${y(d).toFixed(1)}`).join(" ");
  const n = Math.min(stepIdx + 1, depth.length);
  const playedPts = depth.slice(0, n).map((d, i) => `${x(i).toFixed(1)},${y(d).toFixed(1)}`).join(" ");
  const curD = depth[Math.min(stepIdx, depth.length - 1)] ?? 0;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      className="h-14 w-full"
      role="img"
      aria-label="Call stack depth over time"
    >
      {/* baseline */}
      <line x1="4" y1={H - 6} x2={W - 4} y2={H - 6} className="stroke-zinc-200 dark:stroke-zinc-700" strokeWidth="1" />
      {/* full silhouette, dimmed */}
      <polygon points={`4,${H - 6} ${fullPts} ${x(depth.length - 1).toFixed(1)},${H - 6}`} className="fill-zinc-100 dark:fill-zinc-800" />
      {/* played area */}
      {n > 1 && (
        <polygon points={`4,${H - 6} ${playedPts} ${x(n - 1).toFixed(1)},${H - 6}`} className="fill-emerald-200 dark:fill-emerald-800" opacity="0.55" />
      )}
      {n > 1 && (
        <polyline points={playedPts} fill="none" className="stroke-emerald-600 dark:stroke-emerald-400" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      )}
      <g className="chart-marker" transform={`translate(${x(Math.min(stepIdx, depth.length - 1))} ${y(curD)})`}>
        <circle r="4" className="fill-emerald-600 dark:fill-emerald-400" />
        <circle r="7" fill="none" className="chart-marker-ring stroke-emerald-600 dark:stroke-emerald-400" strokeWidth="1.2" opacity="0.4" />
      </g>
    </svg>
  );
}

// ----------------------------- line frequency -------------------------------

function LineFreqChart({
  rows,
  steps,
  stepIdx,
  onJump,
}: {
  rows: { line: number; hits: number }[];
  steps: ExecStep[];
  stepIdx: number;
  onJump: (i: number) => void;
}) {
  const max = rows[0]?.hits ?? 1;
  return (
    <ul className="space-y-1.5">
      {rows.map(({ line, hits }) => {
        const curLine = steps[Math.min(stepIdx, steps.length - 1)]?.line;
        const isCurrent = curLine === line;
        return (
          <li key={line}>
            <button
              type="button"
              onClick={() => {
                const idx = steps.findIndex((st) => st.line === line);
                if (idx >= 0) onJump(idx);
              }}
              className={`flex w-full items-center gap-2 rounded-md px-1 py-0.5 text-xs transition-colors hover:bg-emerald-50 dark:hover:bg-emerald-950/40 ${
                isCurrent ? "bg-emerald-50 dark:bg-emerald-950/40" : ""
              }`}
              aria-label={`Jump to the first execution of line ${line}`}
              title={`Jump to first step on line ${line}`}
            >
              <span className={`w-9 shrink-0 font-mono ${isCurrent ? "font-bold text-emerald-700 dark:text-emerald-400" : "text-zinc-500 dark:text-zinc-400"}`}>
                L{line}
              </span>
              <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                <div
                  className={`chart-bar h-full rounded-full ${isCurrent ? "bg-emerald-600 dark:bg-emerald-400" : "bg-zinc-400 dark:bg-zinc-500"}`}
                  style={{ width: `${Math.max((hits / max) * 100, 6)}%` }}
                />
              </div>
              <span className="w-9 shrink-0 text-right font-mono text-zinc-400 dark:text-zinc-500">{hits}×</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

// ----------------------------- panel ----------------------------------------

function SectionTitle({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
      <span className="text-emerald-600 dark:text-emerald-400" aria-hidden>
        {icon}
      </span>
      {children}
    </p>
  );
}

export function ChartsPanel({ steps, stepIdx, nodeKind, onJump }: Props) {
  const heatmap = useMemo(() => buildLineHeatmap(steps, nodeKind), [steps, nodeKind]);
  const varSeries = useMemo(() => buildNumericVarSeries(steps), [steps]);
  const depth = useMemo(() => buildCallDepthSeries(steps), [steps]);
  const showDepth = useMemo(() => hasCallDepth(steps), [steps]);
  const lineFreq = useMemo(() => buildLineFrequency(steps), [steps]);

  if (steps.length === 0) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-zinc-300 bg-zinc-50 p-6 text-center dark:border-zinc-600 dark:bg-zinc-900/40">
        <Activity className="h-5 w-5 text-zinc-400 dark:text-zinc-500" />
        <p className="text-sm text-zinc-500 dark:text-zinc-400">No execution data yet.</p>
        <p className="text-xs text-zinc-400 dark:text-zinc-500">
          Visualize a program to unlock the activity heatmap, variable timelines and call-depth chart.
        </p>
      </div>
    );
  }

  return (
    <div className="max-h-[300px] min-h-[200px] w-full space-y-4 overflow-y-auto rounded-lg border border-zinc-200 p-3 xl:max-h-none xl:h-full fc-scroll dark:border-zinc-800">
      {/* line activity heatmap */}
      <section aria-label="Line activity heatmap">
        <SectionTitle icon={<Flame className="h-3.5 w-3.5" />}>
          Line activity heatmap
          <span className="ml-1 font-normal text-zinc-400 dark:text-zinc-500">· click a cell to jump</span>
        </SectionTitle>
        <div className="mt-1.5">
          <HeatmapChart heatmap={heatmap} stepIdx={stepIdx} onJump={onJump} />
        </div>
      </section>

      {/* numeric variable timelines */}
      {varSeries.length > 0 && (
        <section aria-label="Variable timelines">
          <SectionTitle icon={<ChartSpline className="h-3.5 w-3.5" />}>
            Variable timelines
            <span className="ml-1 font-normal text-zinc-400 dark:text-zinc-500">· green = played so far</span>
          </SectionTitle>
          <div className="mt-1.5 space-y-2.5">
            {varSeries.map((s) => (
              <div key={s.name} className="rounded-lg border border-zinc-200 bg-white p-2 dark:border-zinc-800 dark:bg-zinc-900">
                <div className="mb-1 flex items-center justify-between text-[11px]">
                  <code className="font-mono font-semibold text-zinc-700 dark:text-zinc-200">{s.name}</code>
                  <span className="font-mono text-zinc-400 dark:text-zinc-500">
                    min {s.min} · max {s.max}
                  </span>
                </div>
                <VarSparkline series={s} stepIdx={stepIdx} />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* call stack depth */}
      {showDepth && (
        <section aria-label="Call stack depth over time">
          <SectionTitle icon={<Layers3 className="h-3.5 w-3.5" />}>
            Call stack depth
          </SectionTitle>
          <div className="mt-1.5 rounded-lg border border-zinc-200 bg-white p-2 dark:border-zinc-800 dark:bg-zinc-900">
            <DepthChart depth={depth} stepIdx={stepIdx} />
            <p className="mt-1 text-[10px] text-zinc-400 dark:text-zinc-500">
              depth {depth[Math.min(stepIdx, depth.length - 1)]} · max {Math.max(...depth)}
            </p>
          </div>
        </section>
      )}

      {/* hottest lines */}
      {lineFreq.length > 0 && (
        <section aria-label="Hottest lines">
          <SectionTitle icon={<Activity className="h-3.5 w-3.5" />}>
            Hottest lines
          </SectionTitle>
          <div className="mt-1.5 rounded-lg border border-zinc-200 bg-white p-2.5 dark:border-zinc-800 dark:bg-zinc-900">
            <LineFreqChart rows={lineFreq} steps={steps} stepIdx={stepIdx} onJump={onJump} />
          </div>
        </section>
      )}
    </div>
  );
}
