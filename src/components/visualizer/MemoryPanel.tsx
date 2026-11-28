"use client";

import { VarSnapshot } from "@/lib/interpreter";
import { Box } from "lucide-react";

interface Props {
  vars: VarSnapshot[];
  changedNames: Set<string>;
  prevVars: VarSnapshot[] | undefined;
}

type MemView =
  | { type: "array"; items: string[] }
  | { type: "string"; chars: string[] }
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

function memoryView(v: VarSnapshot): MemView {
  const value = v.value.trim();
  // arrays like [5, 1, 4, 2, 8]
  if (value.startsWith("[") && value.endsWith("]")) {
    const inner = value.slice(1, -1).trim();
    if (inner === "") return { type: "array", items: [] };
    if (inner.includes("[...") || inner.includes("more)")) return null; // truncated display
    return { type: "array", items: splitTopLevel(inner) };
  }
  // strings like "hello" or 'hello'
  if (
    (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
    (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
  ) {
    const inner = value.slice(1, -1);
    if (inner.length > 0 && inner.length <= 24) return { type: "string", chars: [...inner] };
    return null;
  }
  return null;
}

function itemsOf(v: VarSnapshot | undefined, view: MemView): string[] | null {
  if (!v || !view) return null;
  const other = memoryView(v);
  if (!other || other.type !== view.type) return null;
  return other.type === "array" ? other.items : other.chars;
}

export function MemoryPanel({ vars, changedNames, prevVars }: Props) {
  const memoryVars = vars.filter((v) => memoryView(v) !== null);

  if (memoryVars.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-zinc-300 bg-zinc-50 p-6 text-center">
        <Box className="h-5 w-5 text-zinc-400" />
        <p className="text-sm text-zinc-500">No arrays or strings in memory yet.</p>
        <p className="text-xs text-zinc-400">
          Create an array or string variable to see it drawn as indexed boxes here.
        </p>
      </div>
    );
  }

  return (
    <div className="max-h-[300px] min-h-[200px] space-y-4 overflow-y-auto rounded-lg border border-zinc-200 p-3 xl:max-h-none xl:h-[calc(100vh-18rem)] fc-scroll">
      {memoryVars.map((v) => {
        const view = memoryView(v)!;
        const prev = prevVars?.find((p) => `${p.scope}|${p.name}` === `${v.scope}|${v.name}`);
        const prevItems = itemsOf(prev, view);
        const isChanged = changedNames.has(v.name);

        return (
          <div key={`${v.scope}-${v.name}`}>
            <div className="mb-1.5 flex items-center gap-2">
              <code className="font-mono text-sm font-semibold text-zinc-700">{v.name}</code>
              <span className="rounded-full bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-500">
                {view.type === "array" ? `array · len ${view.items.length}` : `string · len ${view.chars.length}`}
              </span>
              {isChanged && (
                <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">
                  just changed
                </span>
              )}
            </div>

            {view.type === "array" ? (
              <div className="flex flex-wrap gap-1.5">
                {view.items.slice(0, 40).map((item, i) => {
                  const idxChanged =
                    isChanged && prevItems !== null && prevItems[i] !== item;
                  return (
                    <div
                      key={i}
                      className={`flex min-w-[42px] flex-col items-center rounded-md border transition-colors ${
                        idxChanged
                          ? "border-amber-500 bg-amber-100 shadow-[0_0_0_2px_rgba(245,158,11,0.25)]"
                          : isChanged
                            ? "border-zinc-300 bg-white"
                            : "border-zinc-200 bg-white"
                      }`}
                    >
                      <span className="w-full rounded-t-md bg-zinc-100 text-center font-mono text-[9px] leading-4 text-zinc-500">
                        {i}
                      </span>
                      <span className="px-2 py-1 font-mono text-xs text-zinc-700">{item}</span>
                    </div>
                  );
                })}
                {view.items.length > 40 && (
                  <div className="flex items-center px-2 text-xs text-zinc-400">
                    +{view.items.length - 40} more
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap gap-1">
                {view.chars.map((ch, i) => {
                  const idxChanged =
                    isChanged && prevItems !== null && prevItems[i] !== ch;
                  return (
                    <div
                      key={i}
                      className={`flex flex-col items-center rounded-md border transition-colors ${
                        idxChanged
                          ? "border-amber-500 bg-amber-100"
                          : "border-zinc-200 bg-white"
                      }`}
                    >
                      <span className="w-full rounded-t-md bg-zinc-100 text-center font-mono text-[9px] leading-4 text-zinc-500">
                        {i}
                      </span>
                      <span className="min-w-[20px] px-1 py-0.5 text-center font-mono text-xs text-zinc-700">
                        {ch === " " ? "␣" : ch}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
