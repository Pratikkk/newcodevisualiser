"use client";

import { CallNode } from "@/lib/interpreter";
import { Network } from "lucide-react";

interface Props {
  calls: CallNode[] | undefined;
  stepIdx: number;
}

function TreeNode({
  call,
  childNodes,
  stepIdx,
  activeId,
  depth,
  renderChild,
}: {
  call: CallNode;
  childNodes: CallNode[];
  stepIdx: number;
  activeId: number | null;
  depth: number;
  renderChild: (c: CallNode, depth: number) => React.ReactNode;
}) {
  const returned = call.exitStep !== null && call.exitStep <= stepIdx;
  const isActive = call.id === activeId;
  return (
    <div style={{ marginLeft: depth > 0 ? 20 : 0 }}>
      <div
        className={`flex flex-wrap items-center gap-2 rounded-lg border px-2.5 py-1.5 ${
          isActive
            ? "border-emerald-400 bg-emerald-50 shadow-sm"
            : returned
              ? "border-zinc-200 bg-zinc-50"
              : "border-amber-300 bg-amber-50"
        }`}
        style={{ maxWidth: "fit-content" }}
      >
        <code className="font-mono text-xs font-semibold text-zinc-700">
          {call.fn}({call.args})
        </code>
        {returned ? (
          <span className="rounded bg-rose-100 px-1.5 py-0.5 font-mono text-[11px] text-rose-700">
            → {call.ret ?? "void"}
          </span>
        ) : (
          <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
            running
          </span>
        )}
        {isActive && (
          <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-medium text-white">
            current
          </span>
        )}
      </div>
      {childNodes.map((c) =>
        renderChild(c, depth + 1),
      )}
    </div>
  );
}

export function RecursionTreePanel({ calls, stepIdx }: Props) {
  const all = calls ?? [];
  const visible = all.filter((c) => c.enterStep >= 0 && c.enterStep <= stepIdx);

  if (visible.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-zinc-300 bg-zinc-50 p-6 text-center">
        <Network className="h-5 w-5 text-zinc-400" />
        <p className="text-sm text-zinc-500">No function calls yet.</p>
        <p className="text-xs text-zinc-400">
          Step into a function to grow the call tree — great for watching recursion unfold.
        </p>
      </div>
    );
  }

  const byParent = new Map<number | null, CallNode[]>();
  for (const c of visible) {
    const key = c.parentId;
    if (!byParent.has(key)) byParent.set(key, []);
    byParent.get(key)!.push(c);
  }

  // the innermost call that has not returned yet is the "current" one
  const activeId =
    [...visible].reverse().find((c) => c.exitStep === null || c.exitStep > stepIdx)?.id ?? null;

  const maxDepth = Math.max(...visible.map((c) => depthOf(c, all)));

  const renderNode = (node: CallNode, depth: number): React.ReactNode => (
    <TreeNode
      key={node.id}
      call={node}
      childNodes={byParent.get(node.id) ?? []}
      stepIdx={stepIdx}
      activeId={activeId}
      depth={depth}
      renderChild={renderNode}
    />
  );

  return (
    <div className="max-h-[300px] min-h-[200px] space-y-2 overflow-y-auto rounded-lg border border-zinc-200 p-3 xl:max-h-none xl:h-[calc(100vh-18rem)] fc-scroll">
      <div className="flex items-center justify-between text-xs text-zinc-500">
        <span>
          {visible.length} call{visible.length === 1 ? "" : "s"} · depth {maxDepth}
        </span>
        {maxDepth > 1 && (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-700">
            recursive
          </span>
        )}
      </div>
      <div className="space-y-1.5">{(byParent.get(null) ?? []).map((n) => renderNode(n, 0))}</div>
    </div>
  );
}

function depthOf(c: CallNode, all: CallNode[]): number {
  let d = 0;
  let cur: CallNode | undefined = c;
  while (cur && cur.parentId !== null) {
    cur = all.find((x) => x.id === cur!.parentId);
    d++;
    if (d > 50) break;
  }
  return d;
}
