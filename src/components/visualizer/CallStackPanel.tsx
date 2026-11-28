"use client";

import { StackFrame } from "@/lib/interpreter";
import { Layers } from "lucide-react";

interface Props {
  frames: StackFrame[] | undefined;
}

export function CallStackPanel({ frames }: Props) {
  const list = frames ?? [];

  if (list.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-zinc-300 bg-zinc-50 p-6 text-center">
        <Layers className="h-5 w-5 text-zinc-400" />
        <p className="text-sm text-zinc-500">
          No active function calls. The program is executing in the global scope.
        </p>
        <p className="text-xs text-zinc-400">
          Call a function (try recursion) to watch frames stack up here.
        </p>
      </div>
    );
  }

  return (
    <div className="max-h-[300px] min-h-[200px] space-y-2 overflow-y-auto rounded-lg border border-zinc-200 p-3 xl:max-h-none xl:h-[calc(100vh-18rem)] fc-scroll">
      <div className="flex flex-col-reverse gap-2">
        {list.map((f, i) => (
          <div
            key={`${f.fn}-${i}`}
            className={`rounded-lg border px-3 py-2 ${
              i === list.length - 1
                ? "border-emerald-300 bg-emerald-50 shadow-sm"
                : "border-zinc-200 bg-zinc-50"
            }`}
            style={{ marginLeft: `${i * 10}px` }}
            aria-label={`Stack frame ${i + 1}: ${f.fn}(${f.args})`}
          >
            <div className="flex items-center justify-between gap-2">
              <code className="truncate font-mono text-sm font-semibold text-zinc-700">
                {f.fn}({f.args})
              </code>
              {i === list.length - 1 && (
                <span className="shrink-0 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-medium text-white">
                  running
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[10px] uppercase tracking-wide text-zinc-400">
              frame {i + 1}
            </p>
          </div>
        ))}
        {/* global scope is always the bottom of the stack */}
        <div className="rounded-lg border border-zinc-200 bg-white px-3 py-2">
          <code className="font-mono text-sm font-medium text-zinc-500">global scope</code>
          <p className="mt-0.5 text-[10px] uppercase tracking-wide text-zinc-400">frame 0</p>
        </div>
      </div>
    </div>
  );
}
