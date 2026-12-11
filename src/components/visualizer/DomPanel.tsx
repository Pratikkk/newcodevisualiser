"use client";

// ---------------------------------------------------------------------------
// DomPanel — renders the virtual DOM tree the JavaScript program built,
// step by step. Each node shows its tag, #id, .class, extra attributes,
// inline style and text; nodes that appeared or changed at the current step
// pulse emerald (diffed against the previous step's snapshot by tree path).
// Mobile-first: flat indented rows with guide rails, tappable collapse for
// deep trees, no horizontal scrolling needed.
// ---------------------------------------------------------------------------

import { useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ChevronDown, ChevronRight, Network } from "lucide-react";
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
  return `${n.tag}|${n.id ?? ""}|${n.cls ?? ""}|${n.text ?? ""}|${JSON.stringify(n.attrs ?? {})}|${JSON.stringify(n.style ?? {})}`;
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
  span: "bg-orange-100 text-orange-800 dark:bg-orange-900/60 dark:text-orange-200",
  img: "bg-pink-100 text-pink-800 dark:bg-pink-900/60 dark:text-pink-200",
  input: "bg-cyan-100 text-cyan-800 dark:bg-cyan-900/60 dark:text-cyan-200",
};

function tagColor(tag: string): string {
  return TAG_COLORS[tag] ?? "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300";
}

const IS_NODE_TAG = (t: string) => t === "#text" || t === "#comment" || t === "#more";

export function DomPanel({ snap, prevSnap, stepIdx }: Props) {
  const reducedMotion = useReducedMotion();
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const rows = useMemo<Row[]>(() => {
    if (!snap) return [];
    const acc: Row[] = [];
    // skip rows hidden under a collapsed ancestor
    const walk = (node: DomSnapNode, depth: number, path: string, hidden: boolean) => {
      const isHidden = hidden || collapsed.has(path);
      acc.push({ node, depth, path });
      if (isHidden) return; // don't descend past a collapsed node
      node.children.forEach((c, i) => walk(c, depth + 1, `${path}.${i}`, isHidden));
    };
    walk(snap, 0, "0", false);
    return acc;
  }, [snap, collapsed]);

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

  // total node count of the full snapshot (computed even when empty)
  const totalNodes = useMemo(() => {
    if (!snap) return 0;
    let n = 0;
    const count = (x: DomSnapNode) => {
      n++;
      x.children.forEach(count);
    };
    count(snap);
    return n;
  }, [snap]);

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

  const toggle = (path: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  return (
    <div className="max-h-[300px] min-h-[200px] w-full space-y-2 overflow-y-auto rounded-lg border border-zinc-200 p-3 xl:max-h-none xl:h-full fc-scroll dark:border-zinc-800">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
          document.body
        </span>
        <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400" role="status">
          {totalNodes} node{totalNodes === 1 ? "" : "s"}
        </span>
        {changedCount > 0 && (
          <span
            className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white"
            role="status"
          >
            {changedCount} node{changedCount === 1 ? "" : "s"} changed here
          </span>
        )}
        {changedCount === 0 && stepIdx > 0 && (
          <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
            no change at this step
          </span>
        )}
      </div>

      <ol role="tree" aria-label="Virtual DOM tree" className="space-y-1">
        {rows.map((r) => {
          const n = r.node;
          const isNew = stepIdx > 0 && changedPaths.has(r.path);
          const isText = n.tag === "#text";
          const isComment = n.tag === "#comment";
          const isMore = n.tag === "#more";
          const isContainer = !IS_NODE_TAG(n.tag) && n.children.length > 0;
          const isCollapsed = collapsed.has(r.path);
          const styleEntries = Object.entries(n.style ?? {}).filter(([k]) => !k.startsWith("+"));
          const attrEntries = Object.entries(n.attrs ?? {}).filter(([k]) => !k.startsWith("+"));
          const overflowAttr = Object.keys(n.attrs ?? {}).find((k) => k.startsWith("+"));
          const overflowStyle = Object.keys(n.style ?? {}).find((k) => k.startsWith("+"));
          return (
            <motion.li
              key={r.path}
              role="treeitem"
              aria-level={r.depth + 1}
              aria-expanded={isContainer ? !isCollapsed : undefined}
              className={`relative flex min-h-[28px] flex-wrap items-center gap-1.5 rounded-md border px-1.5 py-1 ${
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
              ) : isComment ? (
                <code className="truncate rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[11px] italic text-zinc-400 dark:bg-zinc-800 dark:text-zinc-500">
                  &lt;!-- {n.text} --&gt;
                </code>
              ) : isMore ? (
                <span className="text-[10px] text-zinc-400 dark:text-zinc-500">{n.text}</span>
              ) : (
                <>
                  {isContainer && (
                    <button
                      type="button"
                      onClick={() => toggle(r.path)}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-600 dark:hover:bg-zinc-800 dark:hover:text-zinc-300"
                      aria-label={isCollapsed ? `Expand <${n.tag}> children` : `Collapse <${n.tag}> children`}
                      aria-expanded={!isCollapsed}
                    >
                      {isCollapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    </button>
                  )}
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
                  {attrEntries.map(([k, v]) => (
                    <span
                      key={k}
                      className="truncate rounded bg-sky-50 px-1 font-mono text-[10px] text-sky-700 dark:bg-sky-950/60 dark:text-sky-300"
                      title={`${k}="${v}"`}
                    >
                      {k}
                      {v !== "" && `=${v}`}
                    </span>
                  ))}
                  {overflowAttr && (
                    <span className="text-[9px] text-zinc-400 dark:text-zinc-500">{overflowAttr} attrs</span>
                  )}
                  {styleEntries.length > 0 && (
                    <span className="inline-flex flex-wrap items-center gap-1">
                      {styleEntries.map(([k, v]) => (
                        <span
                          key={k}
                          className="rounded bg-fuchsia-50 px-1 font-mono text-[10px] text-fuchsia-700 dark:bg-fuchsia-950/60 dark:text-fuchsia-300"
                          title={`style: ${k}: ${v}`}
                        >
                          {k}:{v}
                        </span>
                      ))}
                      {overflowStyle && (
                        <span className="text-[9px] text-zinc-400 dark:text-zinc-500">{overflowStyle} styles</span>
                      )}
                    </span>
                  )}
                  {n.text && (
                    <code className="min-w-0 truncate font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                      {n.text}
                    </code>
                  )}
                  {isCollapsed && (
                    <span className="shrink-0 text-[10px] italic text-zinc-400 dark:text-zinc-500">
                      {n.children.length} {n.children.length === 1 ? "child" : "children"} hidden — tap to expand
                    </span>
                  )}
                  {!isCollapsed && n.children.length > 0 && (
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
        green rows = added or changed at this step · tap a parent to fold its subtree · click through steps to watch the tree grow
      </p>
    </div>
  );
}
