"use client";

import { useReducedMotion } from "framer-motion";
import { AnimatePresence, motion } from "framer-motion";
import { StackFrame } from "@/lib/interpreter";
import { Layers } from "lucide-react";

interface Props {
  frames: StackFrame[] | undefined;
}

export function CallStackPanel({ frames }: Props) {
  const reducedMotion = useReducedMotion();
  const list = frames ?? [];

  if (list.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-zinc-300 bg-zinc-50 p-6 text-center dark:border-zinc-600 dark:bg-zinc-900/40">
        <Layers className="h-5 w-5 text-zinc-400 dark:text-zinc-500" />
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          No active function calls. The program is executing in the global scope.
        </p>
        <p className="text-xs text-zinc-400 dark:text-zinc-500">
          Call a function (try recursion) to watch frames stack up here.
        </p>
      </div>
    );
  }

  const frameMotion = reducedMotion
    ? {}
    : {
        layout: true as const,
        initial: { opacity: 0, y: -18, scale: 0.94 },
        animate: { opacity: 1, y: 0, scale: 1 },
        exit: { opacity: 0, x: 24, scale: 0.9 },
        transition: { type: "spring" as const, stiffness: 420, damping: 30 },
      };

  return (
    <div className="max-h-[300px] min-h-[200px] w-full space-y-2 overflow-y-auto rounded-lg border border-zinc-200 p-3 xl:max-h-none xl:h-full fc-scroll dark:border-zinc-800">
      <div className="flex flex-col-reverse gap-2">
        {/* index keys work here because the call stack only ever grows/shrinks
            at its top: a push adds the next index (entrance animates), a pop
            removes the top index (exit animates) and lower frames keep theirs */}
        <AnimatePresence initial={false}>
          {list.map((f, i) => (
            <motion.div
              key={`${i}-${f.fn}-${f.args}`}
              className={`rounded-lg border px-3 py-2 ${
                i === list.length - 1
                  ? "border-emerald-300 bg-emerald-50 shadow-sm dark:border-emerald-700 dark:bg-emerald-950/40"
                  : "border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/40"
              }`}
              style={{ marginLeft: `${i * 10}px`, originX: 0.5, originY: 1 }}
              aria-label={`Stack frame ${i + 1}: ${f.fn}(${f.args})`}
              {...frameMotion}
            >
              <div className="flex items-center justify-between gap-2">
                <code className="truncate font-mono text-sm font-semibold text-zinc-700 dark:text-zinc-200">
                  {f.fn}({f.args})
                </code>
                {i === list.length - 1 && (
                  <motion.span
                    className="shrink-0 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-medium text-white dark:bg-emerald-500 dark:text-emerald-950"
                    animate={reducedMotion ? {} : { scale: [1, 1.15, 1] }}
                    transition={{ duration: 0.5, times: [0, 0.4, 1] }}
                    aria-hidden
                  >
                    running
                  </motion.span>
                )}
              </div>
              <p className="mt-0.5 text-[10px] uppercase tracking-wide text-zinc-400 dark:text-zinc-500">
                frame {i + 1}
              </p>
            </motion.div>
          ))}
        </AnimatePresence>
        {/* global scope is always the bottom of the stack */}
        <div className="rounded-lg border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900">
          <code className="font-mono text-sm font-medium text-zinc-500 dark:text-zinc-400">global scope</code>
          <p className="mt-0.5 text-[10px] uppercase tracking-wide text-zinc-400 dark:text-zinc-500">frame 0</p>
        </div>
      </div>
    </div>
  );
}
