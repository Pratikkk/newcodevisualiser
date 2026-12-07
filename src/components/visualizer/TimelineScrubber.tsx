"use client";

// ---------------------------------------------------------------------------
// TimelineScrubber — a rich visual timeline of the execution:
//   · one tick per step, colored by what the step did (print, decision, ...)
//   · amber breakpoint markers on lines the user tagged
//   · emerald output markers on steps that printed to the console
//   · emerald progress fill for played portion + high-contrast playhead
//   · click anywhere to jump, drag to scrub, hover for a step preview
//   · keyboard: focus the track and use the global arrow / Home / End keys
// ---------------------------------------------------------------------------

import { useCallback, useRef, useState } from "react";

export interface TimelineStepLite {
  desc: string;
  output?: string;
  error?: string;
  line?: number;
  nodeId?: string;
}

/** Colors per tick category — played ticks show their category, unplayed stay muted. */
function tickColor(
  step: TimelineStepLite,
  nodeKind: string | undefined,
  isBreakpoint: boolean,
): string {
  if (step.error) return "bg-rose-500";
  if (isBreakpoint) return "bg-amber-500";
  if (step.output != null || step.desc.startsWith("print")) return "bg-emerald-500";
  if (step.nodeId === "__end__") return "bg-zinc-800 dark:bg-zinc-300";
  switch (nodeKind) {
    case "decision":
      return "bg-violet-500";
    case "io":
      return "bg-emerald-400";
    case "return":
      return "bg-zinc-700 dark:bg-zinc-400";
    case "break":
    case "continue":
      return "bg-rose-400";
    case "start":
      return "bg-zinc-800 dark:bg-zinc-300";
    default:
      return "bg-zinc-400 dark:bg-zinc-500";
  }
}

export function TimelineScrubber({
  steps,
  stepIdx,
  breakpoints,
  nodeKind,
  onJump,
}: {
  steps: TimelineStepLite[];
  stepIdx: number;
  breakpoints: Set<number>;
  /** optional lookup for the flow node kind of a step (SQL mode has none) */
  nodeKind?: (nodeId: string) => string | undefined;
  onJump: (i: number) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const total = steps.length;
  const max = Math.max(total - 1, 0);
  const single = total <= 1;

  const idxFromX = useCallback(
    (clientX: number): number | null => {
      const el = trackRef.current;
      if (!el || single) return null;
      const r = el.getBoundingClientRect();
      const t = Math.min(Math.max((clientX - r.left) / r.width, 0), 1);
      return Math.round(t * max);
    },
    [max, single],
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (single) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingRef.current = true;
    const i = idxFromX(e.clientX);
    if (i != null) onJump(i);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (single) return;
    const i = idxFromX(e.clientX);
    setHoverIdx(i);
    if (draggingRef.current && i != null) onJump(i);
  };

  const endDrag = () => {
    draggingRef.current = false;
  };

  const hoverStep = hoverIdx != null ? steps[hoverIdx] : undefined;
  const playedPct = max > 0 ? (Math.min(stepIdx, max) / max) * 100 : 0;
  const hoverPct = hoverIdx != null && max > 0 ? (hoverIdx / max) * 100 : null;

  // first step index of each breakpoint line → one amber marker per tagged line
  const breakpointIdxs: number[] = [];
  if (total > 0 && breakpoints.size > 0) {
    const seen = new Set<number>();
    for (let i = 0; i < total; i++) {
      const ln = steps[i].line ?? 0;
      if (ln > 0 && breakpoints.has(ln) && !seen.has(ln)) {
        seen.add(ln);
        breakpointIdxs.push(i);
      }
    }
  }

  // steps that produced console output → small emerald markers on the top edge
  const outputIdxs: number[] = [];
  for (let i = 0; i < total; i++) {
    if (steps[i].output != null) outputIdxs.push(i);
  }

  return (
    <div className="flex-1 py-1">
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label="Execution timeline — click or drag to jump to any step"
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Math.min(stepIdx, max)}
        aria-valuetext={
          total > 0
            ? `Step ${Math.min(stepIdx, max) + 1} of ${total}: ${steps[Math.min(stepIdx, max)]?.desc ?? ""}`
            : undefined
        }
        className={`relative h-9 touch-none rounded-lg bg-zinc-100/70 ring-1 ring-inset ring-zinc-200/80 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:bg-zinc-800/50 dark:ring-zinc-700/80 ${
          single ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:bg-zinc-100 dark:hover:bg-zinc-800"
        }`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onPointerLeave={() => {
          endDrag();
          setHoverIdx(null);
        }}
      >
        {/* base rail */}
        <div className="pointer-events-none absolute inset-x-2 top-1/2 h-1 -translate-y-1/2 rounded-full bg-zinc-200 dark:bg-zinc-700" />

        {/* played progress fill */}
        {!single && (
          <div
            className="pointer-events-none absolute left-2 top-1/2 h-1 -translate-y-1/2 rounded-full bg-emerald-500/80"
            style={{
              width: `calc(${playedPct}% * (100% - 16px) / 100%)`,
            }}
            aria-hidden
          />
        )}

        {/* output markers (top edge) */}
        {!single &&
          outputIdxs.map((i) => (
            <span
              key={`out-${i}`}
              className="pointer-events-none absolute top-0.5 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-emerald-500 ring-1 ring-white dark:ring-zinc-950"
              style={{ left: `calc(8px + ${(i / max) * 100}% * (100% - 16px) / 100%)` }}
              aria-hidden
            />
          ))}

        {/* breakpoint markers (bottom edge) */}
        {!single &&
          breakpointIdxs.map((i) => (
            <span
              key={`bp-${i}`}
              className="pointer-events-none absolute bottom-0.5 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-amber-500 ring-1 ring-white dark:ring-zinc-950"
              style={{ left: `calc(8px + ${(i / max) * 100}% * (100% - 16px) / 100%)` }}
              aria-hidden
            />
          ))}

        {/* step ticks */}
        {!single &&
          steps.map((s, i) => {
            const ln = s.line ?? 0;
            const isBp = ln > 0 && breakpoints.has(ln);
            const played = i <= stepIdx;
            const cls = tickColor(s, nodeKind?.(s.nodeId ?? ""), isBp);
            return (
              <span
                key={`tick-${i}`}
                className={`pointer-events-none absolute top-1/2 h-3.5 w-[3px] -translate-x-1/2 -translate-y-1/2 rounded-full transition-opacity ${
                  cls
                } ${played || isBp ? "opacity-95" : "opacity-45"}`}
                style={{ left: `calc(8px + ${(i / max) * 100}% * (100% - 16px) / 100%)` }}
                aria-hidden
              />
            );
          })}

        {/* playhead */}
        {!single && (
          <span
            className="pointer-events-none absolute top-1/2 h-6 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-zinc-900 shadow-sm ring-2 ring-zinc-900/10 dark:bg-zinc-100 dark:ring-zinc-100/10"
            style={{ left: `calc(8px + ${playedPct}% * (100% - 16px) / 100%)` }}
            aria-hidden
          />
        )}

        {/* hover preview */}
        {hoverStep && hoverPct != null && (
          <div
            className="pointer-events-none absolute bottom-full left-2 right-2 mb-1 hidden sm:block"
            aria-hidden
          >
            <div
              className="absolute -translate-x-1/2 whitespace-nowrap rounded-md border border-zinc-200 bg-white px-2 py-1 font-mono text-[10px] text-zinc-600 shadow-md dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
              style={{
                left: `clamp(60px, calc(8px + ${hoverPct}% * (100% - 16px) / 100%), calc(100% - 60px))`,
                maxWidth: "min(70vw, 480px)",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              <span className="mr-1 rounded bg-zinc-100 px-1 font-bold text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                {hoverIdx! + 1}
              </span>
              {hoverStep.desc}
            </div>
          </div>
        )}
      </div>

      {/* legend */}
      {total > 1 && (
        <div className="mt-0.5 hidden items-center gap-3 px-1 text-[9px] font-medium uppercase tracking-wide text-zinc-400 md:flex dark:text-zinc-500">
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-[3px] rounded-full bg-zinc-400 dark:bg-zinc-500" aria-hidden /> step
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-[3px] rounded-full bg-emerald-500" aria-hidden /> print
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-[3px] rounded-full bg-violet-500" aria-hidden /> decision
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden /> breakpoint
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden /> output
          </span>
          <span className="ml-auto hidden whitespace-nowrap normal-case tracking-normal text-zinc-300 2xl:inline dark:text-zinc-600">
            drag to scrub
          </span>
        </div>
      )}
    </div>
  );
}
