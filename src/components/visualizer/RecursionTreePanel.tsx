"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CallNode } from "@/lib/interpreter";
import {
  Network,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  ZoomIn,
  ZoomOut,
  Maximize2,
} from "lucide-react";
import { Button } from "@/components/ui/button";

interface Props {
  calls: CallNode[] | undefined;
  stepIdx: number;
  onJump: (step: number) => void;
}

interface RowProps {
  call: CallNode;
  depth: number;
  childNodes: CallNode[];
  stepIdx: number;
  activeId: number | null;
  collapsed: Set<number>;
  subtreeSize: Map<number, number>;
  onToggle: (id: number) => void;
  onJump: (step: number) => void;
  render: (c: CallNode, depth: number) => React.ReactNode;
}

function depthOf(c: CallNode, byId: Map<number, CallNode>): number {
  let d = 0;
  let cur: CallNode | undefined = c;
  while (cur && cur.parentId !== null) {
    cur = byId.get(cur.parentId);
    d++;
    if (d > 200) break;
  }
  return d;
}

function TreeNodeRow({ call, depth, childNodes, stepIdx, activeId, collapsed, subtreeSize, onToggle, onJump, render }: RowProps) {
  const returned = call.exitStep !== null && call.exitStep <= stepIdx;
  const isActive = call.id === activeId;
  const isCollapsed = collapsed.has(call.id);
  const hasChildren = childNodes.length > 0;
  const hidden = subtreeSize.get(call.id) ?? 0;

  return (
    <div>
      {/* connector from the parent's vertical line into this node */}
      <div
        data-call-id={call.id}
        data-active={isActive || undefined}
        className={`relative rounded-lg border px-2.5 py-1.5 transition-colors ${
          depth > 0 ? "before:absolute before:-left-4 before:top-1/2 before:h-px before:w-4 before:bg-zinc-300 dark:before:bg-zinc-600" : ""
        } ${
          isActive
            ? "border-emerald-400 bg-emerald-50 shadow-sm ring-1 ring-emerald-300 dark:border-emerald-500 dark:bg-emerald-950/40 dark:ring-emerald-700"
            : returned
              ? "border-zinc-200 bg-zinc-50 hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900/40 dark:hover:border-zinc-600"
              : "border-amber-300 bg-amber-50 hover:border-amber-400 dark:border-amber-800 dark:bg-amber-950/40 dark:hover:border-amber-600"
        }`}
        style={{ maxWidth: "fit-content" }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <button
            className="font-mono text-xs font-semibold text-zinc-700 hover:text-emerald-700 hover:underline underline-offset-2 dark:text-zinc-200 dark:hover:text-emerald-400"
            onClick={() => onJump(call.enterStep)}
            title={`Jump to where ${call.fn}() was called (step ${call.enterStep + 1})`}
          >
            {call.fn}({call.args})
          </button>
          {returned ? (
            <button
              className="rounded bg-rose-100 px-1.5 py-0.5 font-mono text-[11px] text-rose-700 hover:bg-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-900/50"
              onClick={() => onJump(call.exitStep as number)}
              title={`Jump to where ${call.fn}() returned (step ${(call.exitStep as number) + 1})`}
            >
              → {call.ret ?? "void"}
            </button>
          ) : (
            <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">running</span>
          )}
          {isActive && (
            <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-medium text-white dark:bg-emerald-500 dark:text-emerald-950">current</span>
          )}
          {hasChildren && (
            <button
              className="flex items-center gap-0.5 rounded border border-zinc-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-zinc-500 hover:border-zinc-300 hover:text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-zinc-600 dark:hover:text-zinc-200"
              onClick={() => onToggle(call.id)}
              aria-expanded={!isCollapsed}
              aria-label={isCollapsed ? `Expand ${hidden} calls under ${call.fn}` : `Collapse calls under ${call.fn}`}
              title={isCollapsed ? `Expand ${hidden} nested call${hidden === 1 ? "" : "s"}` : "Collapse this subtree"}
            >
              {isCollapsed ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              {isCollapsed ? `+${hidden}` : `${childNodes.length}`}
            </button>
          )}
        </div>
      </div>
      {hasChildren && !isCollapsed && (
        <div className="ml-[14px] space-y-1.5 border-l-2 border-zinc-200 pl-4 pt-1.5 dark:border-zinc-800">
          {childNodes.map((c) => render(c, depth + 1))}
        </div>
      )}
    </div>
  );
}

export function RecursionTreePanel({ calls, stepIdx, onJump }: Props) {
  const all = calls ?? [];
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const [zoom, setZoom] = useState(1);
  const scrollRef = useRef<HTMLDivElement>(null);

  const visible = useMemo(() => all.filter((c) => c.enterStep >= 0 && c.enterStep <= stepIdx), [all, stepIdx]);

  const byId = useMemo(() => new Map(all.map((c) => [c.id, c])), [all]);
  const byParent = useMemo(() => {
    const m = new Map<number | null, CallNode[]>();
    for (const c of visible) {
      const key = c.parentId;
      if (!m.has(key)) m.set(key, []);
      m.get(key)!.push(c);
    }
    return m;
  }, [visible]);

  // number of descendant calls under each visible node (for the +N badge)
  const subtreeSize = useMemo(() => {
    const sizes = new Map<number, number>();
    const sizeOf = (id: number): number => {
      if (sizes.has(id)) return sizes.get(id)!;
      const kids = (byParent.get(id) ?? []).map((c) => c.id);
      const total = kids.reduce((acc, k) => acc + 1 + sizeOf(k), 0);
      sizes.set(id, total);
      return total;
    };
    for (const c of visible) sizeOf(c.id);
    return sizes;
  }, [byParent, visible]);

  const activeId = useMemo(() => {
    const running = [...visible].reverse().find((c) => c.exitStep === null || c.exitStep > stepIdx);
    return running?.id ?? null;
  }, [visible, stepIdx]);

  // keep the active call in view while playback runs
  useEffect(() => {
    if (activeId === null) return;
    const el = scrollRef.current?.querySelector('[data-active="true"]');
    el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [activeId]);

  const toggle = (id: number) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  if (visible.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-zinc-300 bg-zinc-50 p-6 text-center dark:border-zinc-600 dark:bg-zinc-900/40">
        <Network className="h-5 w-5 text-zinc-400 dark:text-zinc-500" />
        <p className="text-sm text-zinc-500 dark:text-zinc-400">No function calls yet.</p>
        <p className="text-xs text-zinc-400 dark:text-zinc-500">
          Step into a function to grow the call tree — great for watching recursion unfold.
        </p>
      </div>
    );
  }

  const maxDepth = Math.max(...visible.map((c) => depthOf(c, byId)));
  const fnCounts = new Map<string, number>();
  for (const c of visible) fnCounts.set(c.fn, (fnCounts.get(c.fn) ?? 0) + 1);

  const render = (node: CallNode, depth: number): React.ReactNode => (
    <TreeNodeRow
      key={node.id}
      call={node}
      depth={depth}
      childNodes={byParent.get(node.id) ?? []}
      stepIdx={stepIdx}
      activeId={activeId}
      collapsed={collapsed}
      subtreeSize={subtreeSize}
      onToggle={toggle}
      onJump={onJump}
      render={render}
    />
  );

  const roots = byParent.get(null) ?? [];

  return (
    <div className="flex min-h-[200px] w-full flex-col rounded-lg border border-zinc-200 xl:h-full dark:border-zinc-800">
      {/* toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 px-3 py-2 dark:border-zinc-800/70">
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
          <span className="font-medium text-zinc-600 dark:text-zinc-300">
            {visible.length} call{visible.length === 1 ? "" : "s"}
          </span>
          <span aria-hidden>·</span>
          <span>depth {maxDepth}</span>
          {maxDepth > 1 && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
              recursive
            </span>
          )}
          {[...fnCounts.entries()].map(([fn, n]) => (
            <span key={fn} className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
              {fn}: {n}
            </span>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-zinc-500 dark:text-zinc-400"
            onClick={() => setCollapsed(new Set(visible.map((c) => c.id)))}
            aria-label="Collapse all subtrees"
            title="Collapse all"
          >
            <ChevronsDownUp className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-zinc-500 dark:text-zinc-400"
            onClick={() => setCollapsed(new Set())}
            aria-label="Expand all subtrees"
            title="Expand all"
          >
            <ChevronsUpDown className="h-3.5 w-3.5" />
          </Button>
          <div className="mx-1 h-4 w-px bg-zinc-200 dark:bg-zinc-700" aria-hidden />
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-zinc-500 dark:text-zinc-400"
            onClick={() => setZoom((z) => Math.max(0.6, Math.round((z - 0.15) * 100) / 100))}
            disabled={zoom <= 0.6}
            aria-label="Zoom out"
            title="Zoom out"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-zinc-500 dark:text-zinc-400"
            onClick={() => setZoom(1)}
            aria-label="Reset zoom"
            title="Reset zoom"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-zinc-500 dark:text-zinc-400"
            onClick={() => setZoom((z) => Math.min(1.5, Math.round((z + 0.15) * 100) / 100))}
            disabled={zoom >= 1.5}
            aria-label="Zoom in"
            title="Zoom in"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* tree body */}
      <div
        ref={scrollRef}
        className="fc-scroll max-h-[300px] min-h-0 flex-1 overflow-auto p-3 xl:max-h-none"
        aria-label="Call tree"
      >
        <div style={{ transform: `scale(${zoom})`, transformOrigin: "top left" }} className="min-w-fit space-y-1.5">
          {roots.map((n) => render(n, 0))}
        </div>
      </div>

      <div className="border-t border-zinc-100 px-3 py-1.5 text-[10px] text-zinc-400 dark:border-zinc-800/70 dark:text-zinc-500">
        Click a call to jump where it started · click a return chip to jump to the result · chevron folds a subtree
      </div>
    </div>
  );
}
