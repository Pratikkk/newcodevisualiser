// ---------------------------------------------------------------------------
// Scalability layer for the flowchart canvas. Everything here is *derived
// graph state* computed once per flowchart (or per collapse change), never per
// playback step:
//   - GraphIndex: pre-bucketed nodes/edges for O(1) lookups
//   - LoopFrames: code-frame grouping — each loop body becomes a collapsible
//     frame that can hide its members behind a single summary node
//   - CollapsedView: visible nodes/edges after collapsing (edges re-routed
//     through frame proxies)
//   - node search + trace-step filtering helpers
// ---------------------------------------------------------------------------

import { Flowchart, FlowNode, FlowEdge } from "./interpreter/flowchart";
import { ExecStep } from "./interpreter/interpreter";

// ---------------------------------------------------------------- GraphIndex

export interface GraphIndex {
  nodeList: FlowNode[];
  bySection: Map<string, FlowNode[]>;
  sectionById: Map<string, FlowSectionLite>;
  edgesByFrom: Map<string, FlowEdge[]>;
  edgesByTo: Map<string, FlowEdge[]>;
  edgeById: Map<string, FlowEdge>;
}

export interface FlowSectionLite {
  id: string;
  label: string;
  kind: "main" | "function";
  nodeCount: number;
}

/** Pre-bucket the flowchart once; memoize per flow object identity. */
const indexCache = new WeakMap<Flowchart, GraphIndex>();

export function deriveGraphIndex(flow: Flowchart): GraphIndex {
  const cached = indexCache.get(flow);
  if (cached) return cached;

  const nodeList = [...flow.nodes.values()];
  const bySection = new Map<string, FlowNode[]>();
  const sectionById = new Map<string, FlowSectionLite>();
  const sectionOrder: string[] = [];
  for (const n of nodeList) {
    let arr = bySection.get(n.section);
    if (!arr) {
      arr = [];
      bySection.set(n.section, arr);
      sectionOrder.push(n.section);
    }
    arr.push(n);
  }
  for (const sec of flow.sections) {
    sectionById.set(sec.id, {
      id: sec.id,
      label: sec.label,
      kind: sec.kind,
      nodeCount: bySection.get(sec.id)?.length ?? 0,
    });
  }
  const edgesByFrom = new Map<string, FlowEdge[]>();
  const edgesByTo = new Map<string, FlowEdge[]>();
  const edgeById = new Map<string, FlowEdge>();
  for (const e of flow.edges) {
    let a = edgesByFrom.get(e.from);
    if (!a) edgesByFrom.set(e.from, (a = []));
    a.push(e);
    let b = edgesByTo.get(e.to);
    if (!b) edgesByTo.set(e.to, (b = []));
    b.push(e);
    edgeById.set(e.id, e);
  }

  const index: GraphIndex = { nodeList, bySection, sectionById, edgesByFrom, edgesByTo, edgeById };
  indexCache.set(flow, index);
  return index;
}

// --------------------------------------------------------------- LoopFrames

export interface LoopFrame {
  /** stable id: `frame:<decisionId>` */
  id: string;
  decisionId: string;
  section: string;
  /** body nodes hidden when the frame collapses (includes nested frames) */
  memberIds: string[];
  /** loop test label, used for the collapsed summary node */
  label: string;
  /** median body row → collapsed proxy row */
  row: number;
  col: number;
}

/**
 * Detect loop constructs from the graph: a decision node that receives a
 * "loop"-kind back edge is a loop header; its body is everything reachable
 * from it without passing through the decision itself or its join node, and
 * staying at a deeper column (same section).
 */
export function deriveLoopFrames(flow: Flowchart, index: GraphIndex): LoopFrame[] {
  const loopDecisions = new Set<string>();
  for (const e of flow.edges) {
    if (e.kind === "loop") loopDecisions.add(e.to);
  }

  const frames: LoopFrame[] = [];
  for (const decisionId of loopDecisions) {
    const d = flow.nodes.get(decisionId);
    if (!d) continue;

    // join node = target of the false edge leaving the decision
    let joinId: string | null = null;
    for (const e of index.edgesByFrom.get(decisionId) ?? []) {
      if (e.kind === "false") {
        joinId = e.to;
        break;
      }
    }

    // BFS from the decision's forward successors, staying inside the body
    const members: string[] = [];
    const seen = new Set<string>([decisionId]);
    const queue: string[] = [];
    for (const e of index.edgesByFrom.get(decisionId) ?? []) {
      if (e.kind === "false") continue; // the exit path leaves the frame
      queue.push(e.to);
    }
    while (queue.length > 0) {
      const id = queue.pop()!;
      if (id === decisionId || id === joinId || seen.has(id)) continue;
      const node = flow.nodes.get(id);
      if (!node || node.section !== d.section || node.col <= d.col) continue;
      seen.add(id);
      members.push(id);
      for (const e of index.edgesByFrom.get(id) ?? []) queue.push(e.to);
    }

    if (members.length < 2) continue; // nothing worth framing

    const rows = members
      .map((id) => flow.nodes.get(id)?.row ?? 0)
      .sort((a, b) => a - b);
    frames.push({
      id: `frame:${decisionId}`,
      decisionId,
      section: d.section,
      memberIds: members,
      label: d.label,
      row: rows[Math.floor(rows.length / 2)],
      col: d.col + 1,
    });
  }
  return frames;
}

// ------------------------------------------------------------ CollapsedView

export interface CollapsedView {
  /** visible nodes after collapsing (includes frame proxy nodes) */
  nodes: FlowNode[];
  /** visible edges after collapsing (re-routed through proxies, deduped) */
  edges: FlowEdge[];
  /** ids of proxy nodes (one per collapsed frame) */
  proxyIds: Set<string>;
  /** ids of every hidden node (members of collapsed frames) */
  hiddenIds: Set<string>;
  /** hidden node id → the proxy node that stands in for it */
  hiddenToProxy: Map<string, string>;
  /** frames that should render their dashed body rect (expanded, visible) */
  expandedFrames: LoopFrame[];
}

const proxyCache = new WeakMap<Flowchart, Map<string, FlowNode>>();

function proxyNode(flow: Flowchart, frame: LoopFrame): FlowNode {
  let m = proxyCache.get(flow);
  if (!m) proxyCache.set(flow, (m = new Map()));
  let p = m.get(frame.id);
  if (!p) {
    const memberCount = frame.memberIds.length;
    p = {
      id: `proxy:${frame.decisionId}`,
      kind: "process",
      label: `loop — ${memberCount} node${memberCount === 1 ? "" : "s"}`,
      line: flow.nodes.get(frame.decisionId)?.line ?? 0,
      col: frame.col,
      row: frame.row,
      section: frame.section,
    };
    m.set(frame.id, p);
  }
  return p;
}

/**
 * Build the visible graph. `collapsed` holds frame ids whose body should be
 * hidden. Pure computation, memoized by the caller with useMemo — it only
 * re-runs when the collapse set or the flowchart changes, never per step.
 */
export function buildCollapsedView(
  flow: Flowchart,
  index: GraphIndex,
  frames: LoopFrame[],
  collapsed: Set<string>,
): CollapsedView {
  const collapsedFrames = frames.filter((f) => collapsed.has(f.id));

  // every node inside a collapsed frame is hidden (nested frames included:
  // an outer frame's members already contain the inner frame's members)
  const hiddenIds = new Set<string>();
  for (const f of collapsedFrames) {
    for (const id of f.memberIds) hiddenIds.add(id);
  }

  // a frame renders its body rect only if its decision is not itself hidden
  const expandedFrames = frames.filter(
    (f) => !collapsed.has(f.id) && !hiddenIds.has(f.decisionId),
  );

  const nodes: FlowNode[] = [];
  for (const n of index.nodeList) {
    if (!hiddenIds.has(n.id)) nodes.push(n);
  }
  for (const f of collapsedFrames) nodes.push(proxyNode(flow, f));

  // re-route edges through proxies and drop internal ones
  // node → proxy id for every hidden node (precomputed, O(1) per edge)
  const nodeToProxy = new Map<string, string>();
  for (const f of collapsedFrames) {
    const pid = `proxy:${f.decisionId}`;
    for (const id of f.memberIds) nodeToProxy.set(id, pid);
  }

  const edges: FlowEdge[] = [];
  const seen = new Set<string>();
  for (const e of flow.edges) {
    const from = nodeToProxy.get(e.from) ?? e.from;
    const to = nodeToProxy.get(e.to) ?? e.to;
    if (from === to) continue; // internal to one collapsed frame
    const key = `${from}|${to}|${e.kind}|${e.label ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    edges.push({ ...e, from, to });
  }

  return {
    nodes,
    edges,
    proxyIds: new Set(collapsedFrames.map((f) => `proxy:${f.decisionId}`)),
    hiddenIds,
    hiddenToProxy: nodeToProxy,
    expandedFrames,
  };
}

// -------------------------------------------------------------- node search

export function searchNodes(index: GraphIndex, query: string, visible: Set<string>): FlowNode[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const hits: FlowNode[] = [];
  for (const n of index.nodeList) {
    if (!visible.has(n.id)) continue;
    if (n.label.toLowerCase().includes(q) || (n.line > 0 && String(n.line).startsWith(q.replace(/^:/, "")))) {
      hits.push(n);
    }
  }
  return hits;
}

// ------------------------------------------------------------- trace filter

export type StepFilterKey = "all" | "changes" | "decisions" | "io" | "output" | "calls";

export const STEP_FILTERS: { key: StepFilterKey; label: string; hint: string }[] = [
  { key: "all", label: "All", hint: "Every executed step" },
  { key: "changes", label: "Changes", hint: "Steps that modified a variable" },
  { key: "decisions", label: "Decisions", hint: "Loop/if condition evaluations" },
  { key: "io", label: "I/O", hint: "Print / log statements" },
  { key: "output", label: "Output", hint: "Steps that produced console output" },
  { key: "calls", label: "Calls", hint: "Function calls and entries" },
];

/**
 * Indices of steps matching the filter. Filtered navigation (next/prev/play)
 * walks these indices; the raw scrubber still shows every step.
 * Memoized by the caller — depends only on [steps, filter, flow].
 */
export function applyStepFilter(steps: ExecStep[], key: StepFilterKey, flow?: Flowchart | null): number[] {
  if (key === "all") return steps.map((_, i) => i);
  const idxs: number[] = [];
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    const id = s.nodeId === "__end__" && flow ? flow.mainEndId : s.nodeId;
    const kind = flow?.nodes.get(id)?.kind;
    switch (key) {
      case "changes":
        if ((s.vars?.length ?? 0) > 0) idxs.push(i);
        break;
      case "decisions":
        if (kind === "decision") idxs.push(i);
        break;
      case "io":
        if (kind === "io") idxs.push(i);
        break;
      case "output":
        if (s.output) idxs.push(i);
        break;
      case "calls": {
        const d = s.desc ?? "";
        if (d.startsWith("call ") || d.startsWith("enter ") || d.startsWith("return ")) idxs.push(i);
        break;
      }
    }
  }
  return idxs;
}

/** nearest filtered index in `dir` from `cur`; null when none remains */
export function nearestFiltered(idxs: number[], cur: number, dir: 1 | -1): number | null {
  if (idxs.length === 0) return null;
  if (dir === 1) {
    for (const i of idxs) if (i > cur) return i;
    return null;
  }
  for (let k = idxs.length - 1; k >= 0; k--) {
    if (idxs[k] < cur) return idxs[k];
  }
  return null;
}
