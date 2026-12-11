"use client";

// ---------------------------------------------------------------------------
// StepCompareDialog — time-travel diff: pick any two steps of the trace and
// see exactly which variables were added, changed or removed between them.
// Works for every language that produces a step trace (JS, SQL, Python, C++,
// Java, Go, Ruby) because it only reads the universal `vars` snapshots.
// Mobile-first: full-width sliders, scrollable diff list, 44px touch targets.
// ---------------------------------------------------------------------------

import { useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { ArrowLeftRight, Plus, Pencil, Minus, Crosshair } from "lucide-react";

export interface CompareVar {
  scope: string;
  name: string;
  value: string;
}

export interface CompareStepLite {
  desc: string;
  vars: CompareVar[];
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  steps: CompareStepLite[];
  currentStepIdx: number;
  onJump: (i: number) => void;
}

type DiffKind = "added" | "changed" | "removed";

interface DiffRow {
  kind: DiffKind;
  scope: string;
  name: string;
  from?: string;
  to?: string;
}

const KIND_META: Record<DiffKind, { label: string; chip: string; icon: React.ReactNode }> = {
  added: {
    label: "added",
    chip: "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300",
    icon: <Plus className="h-3 w-3" aria-hidden />,
  },
  changed: {
    label: "changed",
    chip: "bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300",
    icon: <Pencil className="h-3 w-3" aria-hidden />,
  },
  removed: {
    label: "removed",
    chip: "bg-rose-100 dark:bg-rose-900/40 text-rose-700 dark:text-rose-300",
    icon: <Minus className="h-3 w-3" aria-hidden />,
  },
};

/** compute the variable diff between two var snapshots (keyed by scope:name) */
function diffVars(a: CompareVar[], b: CompareVar[]): DiffRow[] {
  const keyOf = (v: CompareVar) => `${v.scope}:${v.name}`;
  const mapA = new Map(a.map((v) => [keyOf(v), v]));
  const mapB = new Map(b.map((v) => [keyOf(v), v]));
  const rows: DiffRow[] = [];

  for (const [k, va] of mapA) {
    const vb = mapB.get(k);
    if (!vb) {
      rows.push({ kind: "removed", scope: va.scope, name: va.name, from: va.value });
    } else if (vb.value !== va.value) {
      rows.push({ kind: "changed", scope: va.scope, name: va.name, from: va.value, to: vb.value });
    }
  }
  for (const [k, vb] of mapB) {
    if (!mapA.has(k)) {
      rows.push({ kind: "added", scope: vb.scope, name: vb.name, to: vb.value });
    }
  }

  const kindOrder: Record<DiffKind, number> = { added: 0, changed: 1, removed: 2 };
  return rows.sort(
    (x, y) => kindOrder[x.kind] - kindOrder[y.kind] || x.scope.localeCompare(y.scope) || x.name.localeCompare(y.name),
  );
}

export function StepCompareDialog({ open, onOpenChange, steps, currentStepIdx, onJump }: Props) {
  const last = Math.max(steps.length - 1, 0);
  // seed the range around the current playhead on mount — the parent only
  // mounts this dialog while it is open (same pattern as SchemaDesigner),
  // so lazy initializers replace the need for a reset effect
  const [a, setA] = useState(() => Math.min(currentStepIdx, last));
  const [b, setB] = useState(() => last);

  const rows = useMemo(() => {
    if (steps.length === 0) return [];
    return diffVars(steps[Math.min(a, last)].vars ?? [], steps[Math.min(b, last)].vars ?? []);
  }, [steps, a, b, last]);

  const counts = useMemo(() => {
    const c = { added: 0, changed: 0, removed: 0 };
    for (const r of rows) c[r.kind]++;
    return c;
  }, [rows]);

  if (steps.length === 0) return null;

  const stepLabel = (i: number) => `${i + 1}. ${steps[Math.min(i, last)]?.desc ?? ""}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg gap-0 overflow-hidden p-0">
        <DialogHeader className="px-4 pt-4">
          <DialogTitle className="flex items-center gap-2 text-base">
            <ArrowLeftRight className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden />
            Compare steps
          </DialogTitle>
          <DialogDescription className="text-xs">
            Pick any two steps to see which variables were added, changed or removed between them.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4 px-4 pb-4">
          {/* step range selectors */}
          <div className="flex flex-col gap-3 rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-900/60">
            <div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                  From step
                </span>
                <code className="max-w-[70%] truncate font-mono text-[11px] text-zinc-600 dark:text-zinc-300" title={stepLabel(a)}>
                  {stepLabel(a)}
                </code>
              </div>
              <Slider
                className="mt-2"
                min={0}
                max={last}
                step={1}
                value={[a]}
                onValueChange={([v]) => setA(Math.min(v, b))}
                aria-label="From step"
              />
            </div>
            <div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                  To step
                </span>
                <code className="max-w-[70%] truncate font-mono text-[11px] text-zinc-600 dark:text-zinc-300" title={stepLabel(b)}>
                  {stepLabel(b)}
                </code>
              </div>
              <Slider
                className="mt-2"
                min={0}
                max={last}
                step={1}
                value={[b]}
                onValueChange={([v]) => setB(Math.max(v, a))}
                aria-label="To step"
              />
            </div>
          </div>

          {/* summary chips */}
          <div className="flex flex-wrap items-center gap-1.5" role="status" aria-label="Diff summary">
            {(["added", "changed", "removed"] as DiffKind[]).map((k) => (
              <span
                key={k}
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${KIND_META[k].chip}`}
              >
                {KIND_META[k].icon}
                {counts[k]} {KIND_META[k].label}
              </span>
            ))}
            {rows.length === 0 && a !== b && (
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">variables are identical between these steps</span>
            )}
            {a === b && <span className="text-[11px] text-zinc-500 dark:text-zinc-400">same step on both sides — move a slider</span>}
          </div>

          {/* diff list */}
          <div className="fc-scroll max-h-[260px] min-h-[80px] overflow-y-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
            {rows.length === 0 ? (
              <p className="p-4 text-sm text-zinc-400 dark:text-zinc-500">No variable differences in this range.</p>
            ) : (
              <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {rows.map((r) => (
                  <li
                    key={`${r.kind}-${r.scope}:${r.name}`}
                    className="flex items-start justify-between gap-2 px-3 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className={`inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${KIND_META[r.kind].chip}`}
                      >
                        {KIND_META[r.kind].icon}
                        {KIND_META[r.kind].label}
                      </span>
                      <span className="truncate font-mono text-[13px] text-zinc-700 dark:text-zinc-200" title={`${r.scope}:${r.name}`}>
                        {r.name}
                      </span>
                      {r.scope !== "global" && (
                        <span className="shrink-0 rounded bg-zinc-100 px-1 py-0.5 text-[9px] font-medium text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                          {r.scope}
                        </span>
                      )}
                    </div>
                    <code className="shrink-0 max-w-[52%] truncate rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[11px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                      {r.kind === "changed" ? (
                        <>
                          <span className="text-amber-700 dark:text-amber-300">{r.from}</span>
                          <span className="mx-0.5 text-zinc-400" aria-hidden>
                            →
                          </span>
                          <span className="text-emerald-700 dark:text-emerald-300">{r.to}</span>
                        </>
                      ) : (
                        <>{r.to ?? r.from}</>
                      )}
                    </code>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <Button
            size="sm"
            variant="outline"
            className="h-10"
            onClick={() => {
              onJump(Math.min(b, last));
              onOpenChange(false);
            }}
            aria-label={`Jump playback to step ${Math.min(b, last) + 1}`}
          >
            <Crosshair className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            Jump to step {Math.min(b, last) + 1}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
