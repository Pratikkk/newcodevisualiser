// ---------------------------------------------------------------------------
// Derived "core visualization upgrade" state for the flowchart canvas:
//  - on-node value badges (decision results, printed output, computed values)
//  - loop iteration counters for loop decision nodes
//  - the traversed-edge trail (which connections the execution has taken)
// Computed from the step trace up to the current step, so scrubbing backwards
// in time also rewinds the badges and the trail.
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

export function computeVisualState(
  steps: ExecStep[],
  stepIdx: number,
  flow?: Flowchart,
): VisualState {
  const badges = new Map<string, NodeBadge[]>();
  const traversedEdges = new Set<string>();

  if (steps.length === 0) return { badges, traversedEdges, lastEdgeId: null };

  const end = Math.min(stepIdx, steps.length - 1);

  // ---- pass 1: per-node aggregates from the executed steps -----------------
  const visits = new Map<string, number>();
  const lastDecision = new Map<string, boolean>();
  const lastTail = new Map<string, string>();
  const lastOut = new Map<string, string>();

  for (let i = 0; i <= end; i++) {
    const s = steps[i];
    if (!s) continue;
    const id = mapEnd(s.nodeId, flow);
    visits.set(id, (visits.get(id) ?? 0) + 1);
    if (typeof s.decisionValue === "boolean") lastDecision.set(id, s.decisionValue);
    if (s.output) lastOut.set(id, s.output);
    const tail = descTail(s.desc);
    if (tail) lastTail.set(id, tail);
  }

  // ---- loop decision ids: decision nodes that receive a loop-back edge -----
  const loopDecisions = new Set<string>();
  if (flow) {
    for (const e of flow.edges) {
      if (e.kind === "loop") loopDecisions.add(e.to);
    }
  }

  const setBadges = (id: string, list: NodeBadge[]) => {
    if (list.length > 0) badges.set(id, list);
  };

  for (const [id, n] of visits) {
    const kind = flow?.nodes.get(id)?.kind;

    if (kind === "decision") {
      const list: NodeBadge[] = [];
      if (loopDecisions.has(id)) {
        // iterations completed = number of true evaluations so far
        let iters = 0;
        for (let i = 0; i <= end; i++) {
          const s = steps[i];
          if (s && mapEnd(s.nodeId, flow) === id && s.decisionValue === true) iters++;
        }
        list.push({ text: `iter ${iters}`, tone: "count" });
      }
      const dec = lastDecision.get(id);
      if (typeof dec === "boolean") list.push({ text: dec ? "true" : "false", tone: dec ? "true" : "false" });
      setBadges(id, list);
      continue;
    }

    if (kind === "io") {
      const out = lastOut.get(id);
      if (out) setBadges(id, [{ text: truncate(out), tone: "out" }]);
      continue;
    }

    // process / return / others: show the last computed value
    if (kind !== "start" && kind !== "end" && kind !== "join") {
      const tail = lastTail.get(id);
      if (tail) setBadges(id, [{ text: truncate(tail), tone: "value" }]);
    }
  }

  // ---- pass 2: traversed edges (consecutive node transitions) --------------
  let lastEdgeId: string | null = null;
  if (flow) {
    const byPair = new Map<string, string[]>();
    for (const e of flow.edges) {
      const key = `${e.from}->${e.to}`;
      const arr = byPair.get(key);
      if (arr) arr.push(e.id);
      else byPair.set(key, [e.id]);
    }
    let prev = mapEnd(steps[0].nodeId, flow);
    for (let i = 1; i <= end; i++) {
      const cur = mapEnd(steps[i].nodeId, flow);
      if (cur !== prev) {
        const eids = byPair.get(`${prev}->${cur}`) ?? [];
        for (const eid of eids) traversedEdges.add(eid);
        if (eids.length > 0) lastEdgeId = eids[0];
      }
      prev = cur;
    }
  }

  return { badges, traversedEdges, lastEdgeId };
}
