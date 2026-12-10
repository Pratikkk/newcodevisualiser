// ---------------------------------------------------------------------------
// Derived "core visualization upgrade" state for the flowchart canvas:
//  - on-node value badges (decision results, printed output, computed values)
//  - loop iteration counters for loop decision nodes
//  - the traversed-edge trail (which connections the execution has taken)
// Computed from the step trace up to the current step, so scrubbing backwards
// in time also rewinds the badges and the trail.
//
// The aggregate pass is CACHED: during forward playback the aggregates are
// extended incrementally from the previous step (O(1) per step) instead of
// re-scanning the whole trace on every playback tick. The on-node badge map
// is updated incrementally too — only the node touched by the new step gets
// its badge recomputed — so playback cost stays O(1) even for traces with
// thousands of steps. Rewinding past the cached position triggers a one-off
// full rebuild. Cache lives in a WeakMap keyed by the steps array, so a new
// run starts fresh automatically.
// ---------------------------------------------------------------------------

import { ExecStep } from "./interpreter/interpreter";
import { Flowchart } from "./interpreter/flowchart";

export type BadgeTone = "true" | "false" | "value" | "out" | "count";

export interface NodeBadge {
  text: string;
  tone: BadgeTone;
}

export interface VisualState {
  /** node id -> badges to render under the node */
  badges: Map<string, NodeBadge[]>;
  /** edge ids that the execution has traversed up to the current step */
  traversedEdges: Set<string>;
  /** id of the edge taken by the most recent transition (traveling-pulse target) */
  lastEdgeId: string | null;
}

const MAX_BADGE_CHARS = 18;

function truncate(text: string): string {
  const t = text.length > MAX_BADGE_CHARS ? `${text.slice(0, MAX_BADGE_CHARS - 1)}…` : text;
  // keep SVG text on a single line
  return t.replace(/\s+/g, " ");
}

/** value produced by a step, taken from the " → value" tail of its description */
function descTail(desc: string): string | null {
  const idx = desc.lastIndexOf("→");
  if (idx < 0) return null;
  const tail = desc.slice(idx + 1).trim();
  return tail.length > 0 ? tail : null;
}

const mapEnd = (id: string, flow?: Flowchart): string =>
  id === "__end__" && flow ? flow.mainEndId : id;

// incremental aggregate cache, keyed by the steps array identity
interface AggregateEntry {
  stepIdx: number; // last step index consumed
  flow: Flowchart | undefined;
  visits: Map<string, number>;
  lastDecision: Map<string, boolean>;
  lastTail: Map<string, string>;
  lastOut: Map<string, string>;
  /** decision node id → count of true evaluations (loop iteration counters) */
  trueEvals: Map<string, number>;
  traversedEdges: Set<string>;
  lastEdgeId: string | null;
  byPair: Map<string, string[]>;
  /** node id → badges currently shown under the node (maintained incrementally) */
  badges: Map<string, NodeBadge[]>;
}

const aggregateCache = new WeakMap<ExecStep[], AggregateEntry>();

// loop decision ids per flowchart: decision nodes that receive a loop-back
// edge. Cached per flow object identity — recomputing this per playback step
// would be O(E) per tick.
const loopDecisionCache = new WeakMap<Flowchart, Set<string>>();

function loopDecisionsOf(flow: Flowchart | undefined): Set<string> {
  if (!flow) return new Set();
  let s = loopDecisionCache.get(flow);
  if (!s) {
    s = new Set();
    for (const e of flow.edges) {
      if (e.kind === "loop") s.add(e.to);
    }
    loopDecisionCache.set(flow, s);
  }
  return s;
}

/** Recompute the badge list for a single node from the aggregates. */
function refreshBadge(entry: AggregateEntry, id: string): void {
  const kind = entry.flow?.nodes.get(id)?.kind;

  if (kind === "decision") {
    const list: NodeBadge[] = [];
    if (loopDecisionsOf(entry.flow).has(id)) {
      list.push({ text: `iter ${entry.trueEvals.get(id) ?? 0}`, tone: "count" });
    }
    const dec = entry.lastDecision.get(id);
    if (typeof dec === "boolean") list.push({ text: dec ? "true" : "false", tone: dec ? "true" : "false" });
    if (list.length > 0) entry.badges.set(id, list);
    else entry.badges.delete(id);
    return;
  }

  if (kind === "io") {
    const out = entry.lastOut.get(id);
    if (out) entry.badges.set(id, [{ text: truncate(out), tone: "out" }]);
    else entry.badges.delete(id);
    return;
  }

  // process / return / others: show the last computed value
  if (kind !== "start" && kind !== "end" && kind !== "join") {
    const tail = entry.lastTail.get(id);
    if (tail) entry.badges.set(id, [{ text: truncate(tail), tone: "value" }]);
    else entry.badges.delete(id);
    return;
  }

  entry.badges.delete(id);
}

function consumeStep(entry: AggregateEntry, steps: ExecStep[], flow: Flowchart | undefined, i: number): void {
  const s = steps[i];
  if (!s) return;
  entry.flow = flow;
  const id = mapEnd(s.nodeId, flow);
  entry.visits.set(id, (entry.visits.get(id) ?? 0) + 1);
  if (typeof s.decisionValue === "boolean") {
    entry.lastDecision.set(id, s.decisionValue);
    if (s.decisionValue === true) entry.trueEvals.set(id, (entry.trueEvals.get(id) ?? 0) + 1);
  }
  if (s.output) entry.lastOut.set(id, s.output);
  const tail = descTail(s.desc);
  if (tail) entry.lastTail.set(id, tail);

  // traversed edge for the transition into this step
  if (i > 0) {
    const prev = mapEnd(steps[i - 1].nodeId, flow);
    if (id !== prev) {
      const eids = entry.byPair.get(`${prev}->${id}`) ?? [];
      for (const eid of eids) entry.traversedEdges.add(eid);
      if (eids.length > 0) entry.lastEdgeId = eids[0];
    }
  }

  // only the node touched by this step needs its badge refreshed — O(1)
  refreshBadge(entry, id);
}

function buildAggregates(steps: ExecStep[], end: number, flow: Flowchart | undefined, prev?: AggregateEntry): AggregateEntry {
  const entry: AggregateEntry =
    prev && prev.stepIdx < end && prev.flow === flow
      ? prev
      : {
          stepIdx: -1,
          flow,
          visits: new Map(),
          lastDecision: new Map(),
          lastTail: new Map(),
          lastOut: new Map(),
          trueEvals: new Map(),
          traversedEdges: new Set<string>(),
          lastEdgeId: null,
          byPair: buildByPair(flow),
          badges: new Map(),
        };
  // byPair may need rebuilding when the flow changed between entries
  if (prev && prev.flow !== flow) entry.byPair = buildByPair(flow);
  for (let i = Math.max(0, entry.stepIdx + 1); i <= end; i++) consumeStep(entry, steps, flow, i);
  entry.stepIdx = end;
  return entry;
}

function buildByPair(flow: Flowchart | undefined): Map<string, string[]> {
  const byPair = new Map<string, string[]>();
  if (flow) {
    for (const e of flow.edges) {
      const key = `${e.from}->${e.to}`;
      const arr = byPair.get(key);
      if (arr) arr.push(e.id);
      else byPair.set(key, [e.id]);
    }
  }
  return byPair;
}

export function computeVisualState(
  steps: ExecStep[],
  stepIdx: number,
  flow?: Flowchart,
): VisualState {
  if (steps.length === 0) {
    return { badges: new Map(), traversedEdges: new Set(), lastEdgeId: null };
  }

  const end = Math.min(Math.max(0, stepIdx), steps.length - 1);
  const cached = aggregateCache.get(steps);
  const entry = buildAggregates(steps, end, flow, cached);
  aggregateCache.set(steps, entry);

  // badges are maintained incrementally inside the aggregate entry — no
  // per-step rebuild of the whole map
  return { badges: entry.badges, traversedEdges: entry.traversedEdges, lastEdgeId: entry.lastEdgeId };
}
