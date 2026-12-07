"use client";

import { useMemo, useState } from "react";
import { ExecStep } from "@/lib/interpreter";
import { History } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";

interface Props {
  steps: ExecStep[];
  varName: string;
  scope: string;
  currentStepIdx: number;
  onJump: (step: number) => void;
}

interface Entry {
  step: number;
  value: string;
}

export function VarHistory({ steps, varName, scope, currentStepIdx, onJump }: Props) {
  const [open, setOpen] = useState(false);

  const history = useMemo<Entry[]>(() => {
    const out: Entry[] = [];
    let last: string | null = null;
    steps.forEach((s, i) => {
      const v = s.vars.find((x) => x.name === varName && x.scope === scope);
      if (v && v.value !== last) {
        out.push({ step: i, value: v.value });
        last = v.value;
      }
    });
    return out;
  }, [steps, varName, scope]);

  if (history.length <= 1) {
    // Single value or not seen yet: keep the name as plain code
    return <code className="truncate font-mono text-sm font-semibold text-zinc-700 dark:text-zinc-200">{varName}</code>;
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          className="flex max-w-full min-w-0 items-center gap-1 truncate font-mono text-sm font-semibold text-zinc-700 underline decoration-dotted decoration-zinc-300 underline-offset-2 hover:text-emerald-700 hover:decoration-emerald-400 dark:text-zinc-200 dark:decoration-zinc-600 dark:hover:text-emerald-400 dark:hover:decoration-emerald-500"
          title={`Show how ${varName} changes across all ${history.length} distinct values`}
          aria-label={`Value history of ${varName}`}
        >
          <span className="truncate">{varName}</span>
          <History className="h-3 w-3 shrink-0 text-zinc-400 dark:text-zinc-500" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-3" align="start">
        <div className="flex items-center gap-2 text-sm font-semibold text-zinc-700 dark:text-zinc-200">
          <History className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
          {varName} <span className="text-xs font-normal text-zinc-400 dark:text-zinc-500">{history.length} distinct values</span>
        </div>
        <div className="fc-scroll mt-2 max-h-44 space-y-1 overflow-y-auto pr-1">
          {history.map((h) => {
            const isPast = h.step <= currentStepIdx;
            const isCurrent =
              steps[Math.min(currentStepIdx, steps.length - 1)]?.vars.find(
                (x) => x.name === varName && x.scope === scope
              )?.value === h.value;
            return (
              <Button
                key={h.step}
                variant={isCurrent ? "default" : "ghost"}
                onClick={() => {
                  onJump(h.step);
                  setOpen(false);
                }}
                className={`h-auto w-full justify-between gap-2 px-2 py-1.5 text-left font-mono text-xs ${
                  isCurrent
                    ? "bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-emerald-950 dark:hover:bg-emerald-400"
                    : isPast
                      ? "text-zinc-700 hover:bg-emerald-50 dark:text-zinc-200 dark:hover:bg-emerald-950/40"
                      : "text-zinc-400 hover:bg-zinc-50 dark:text-zinc-500 dark:hover:bg-zinc-800/50"
                }`}
                title={`Jump to step ${h.step + 1} when ${varName} became ${h.value}`}
              >
                <code className={isCurrent ? "text-white" : ""}>{h.value}</code>
                <span className={`shrink-0 text-[10px] ${isCurrent ? "text-emerald-100 dark:text-emerald-200" : "text-zinc-400 dark:text-zinc-500"}`}>
                  step {h.step + 1}
                </span>
              </Button>
            );
          })}
        </div>
        <p className="mt-2 text-[10px] text-zinc-400 dark:text-zinc-500">
          Green values already happened · click any value to jump to that moment
        </p>
      </PopoverContent>
    </Popover>
  );
}
