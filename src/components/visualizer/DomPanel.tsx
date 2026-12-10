"use client";

// ---------------------------------------------------------------------------
// DomPanel — renders the virtual DOM tree the JavaScript program built,
// step by step. Each node shows its tag, #id, .class and text; nodes that
// appeared or changed at the current step pulse emerald (diffed against the
// previous step's snapshot by tree path). Mobile-first: flat indented rows
// with guide rails, no horizontal scrolling needed.
// ---------------------------------------------------------------------------

import { useMemo } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Network } from "lucide-react";
import { DomSnapNode } from "@/lib/interpreter";

interface Props {
  snap: DomSnapNode | undefined;
  prevSnap: DomSnapNode | undefined;
  stepIdx: number;
}

interface Row {
  node: DomSnapNode;
  depth: number;
  path: string;
}

function flatten(node: DomSnapNode, depth: number, path: string, acc: Row[]): void {
  acc.push({ node, depth, path });
  node.children.forEach((c, i) => flatten(c, depth + 1, `${path}.${i}`, acc));
}

function nodeKey(n: DomSnapNode): string {
  return `${n.tag}|${n.id ?? ""}|${n.cls ?? ""}|${n.text ?? ""}`;
}

const TAG_COLORS: Record<string, string> = {
  body: "bg-zinc-800 text-white dark:bg-zinc-200 dark:text-zinc-900",
  div: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200",
  h1: "bg-violet-100 text-violet-800 dark:bg-violet-900/60 dark:text-violet-200",
  h2: "bg-violet-100 text-violet-800 dark:bg-violet-900/60 dark:text-violet-200",
  h3: "bg-violet-100 text-violet-800 dark:bg-violet-900/60 dark:text-violet-200",
  p: "bg-sky-100 text-sky-800 dark:bg-sky-900/60 dark:text-sky-200",
  ul: "bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200",
  ol: "bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200",
  li: "bg-amber-50 text-amber-700 dark:bg-amber-900/40 dark:text-amber-200",
  button: "bg-rose-100 text-rose-800 dark:bg-rose-900/60 dark:text-rose-200",
  a: "bg-teal-100 text-teal-800 dark:bg-teal-900/60 dark:text-teal-200",
};

function tagColor(tag: string): string {
  return TAG_COLORS[tag] ?? "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300";
}

export function DomPanel({ snap, prevSnap, stepIdx }: Props) {
  const reducedMotion = useReducedMotion();

  const rows = useMemo<Row[]>(() => {
    if (!snap) return [];
    const acc: Row[] = [];
    flatten(snap, 0, "0", acc);
    return acc;
  }, [snap]);

  // paths whose node differs from the previous step's snapshot
  const changedPaths = useMemo(() => {
    const changed = new Set<string>();
    if (!prevSnap) return changed;
    const prev: Row[] = [];
    flatten(prevSnap, 0, "0", prev);
    const prevMap = new Map(prev.map((r) => [r.path, nodeKey(r.node)]));
    for (const r of rows) {
      if (prevMap.get(r.path) !== nodeKey(r.node)) changed.add(r.path);
    }
    return changed;
  }, [rows, prevSnap]);

  if (!snap) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-zinc-300 bg-zinc-50 p-6 text-center dark:border-zinc-600 dark:bg-zinc-900/40">
        <Network className="h-5 w-5 text-zinc-400 dark:text-zinc-500" />
        <p className="text-sm text-zinc-500 dark:text-zinc-400">The program hasn&apos;t touched the DOM yet.</p>
        <p className="text-xs text-zinc-400 dark:text-zinc-500">
          Call document.createElement, append elements to document.body and step forward — the tree grows here in real time.
        </p>
      </div>
    );
  }

  const changedCount = stepIdx > 0 ? changedPaths.size : 0;

  return (
    <div className="max-h-[300px] min-h-[200px] w-full space-y-2 overflow-y-auto rounded-lg border border-zinc-200 p-3 xl:max-h-none xl:h-full fc-scroll dark:border-zinc-800">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
          document.body
        </span>
        {changedCount > 0 ? (
          <span
            className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white"
            role="status"
          >
            {changedCount} node{changedCount === 1 ? "" : "s"} changed here
          </span>
        ) : (
          stepIdx > 0 && (
            <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
              no change at this step
            </span>
          )
        )}
      </div>

      <ol role="tree" aria-label="Virtual DOM tree" className="space-y-1">
        {rows.map((r) => {
          const n = r.node;
          const isNew = stepIdx > 0 && changedPaths.has(r.path);
          const isText = n.tag === "#text";
          const isMore = n.tag === "#more";
          return (
            <motion.li
              key={r.path}
              role="treeitem"
              aria-level={r.depth + 1}
              className={`relative flex items-center gap-1.5 rounded-md border px-1.5 py-1 ${
                isNew
                  ? "border-emerald-300 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/40"
                  : "border-transparent"
              }`}
              style={{ paddingLeft: `${r.depth * 14 + 6}px` }}
              initial={reducedMotion || !isNew ? false : { opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.25 }}
            >
              {r.depth > 0 && (
                <span
                  aria-hidden
                  className="absolute bottom-0 top-0 border-l border-zinc-200 dark:border-zinc-700"
                  style={{ left: `${(r.depth - 1) * 14 + 12}px` }}
                />
              )}
              {isText ? (
                <code className="truncate rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[11px] italic text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                  &quot;{n.text}&quot;
                </code>
              ) : isMore ? (
                <span className="text-[10px] text-zinc-400 dark:text-zinc-500">{n.text}</span>
              ) : (
                <>
                  <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${tagColor(n.tag)}`}>
                    {n.tag}
                  </span>
                  {n.id && (
                    <span className="rounded bg-amber-100 px-1 font-mono text-[10px] font-semibold text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">
                      #{n.id}
                    </span>
                  )}
                  {n.cls && (
                    <span className="truncate rounded bg-violet-100 px-1 font-mono text-[10px] text-violet-700 dark:bg-violet-900/50 dark:text-violet-200">
                      .{n.cls}
                    </span>
                  )}
                  {n.text && (
                    <code className="min-w-0 truncate font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                      {n.text}
                    </code>
                  )}
                  {n.children.length > 0 && (
                    <span className="ml-auto shrink-0 text-[9px] text-zinc-300 dark:text-zinc-600">
                      {n.children.length} {n.children.length === 1 ? "child" : "children"}
                    </span>
                  )}
                </>
              )}
            </motion.li>
          );
        })}
      </ol>

      <p className="text-[10px] text-zinc-400 dark:text-zinc-500">
        green rows = added or changed at this step · click through steps to watch the tree grow
      </p>
    </div>
  );
}
