// ---------------------------------------------------------------------------
// Execution-graph builder: converts the raw events captured by the REAL
// CPython tracer (src/lib/runtime/python-trace.py) into the same AiTraceJson
// shape the AI simulator produces, so the existing aiTraceToResult adapter and
// the whole UI render it identically.
//
// Unlike AI simulation, every step / variable value / output line here comes
// from the actual program run. The graph is an *execution graph*: it shows the
// paths that were actually executed in this run (not statically inferred
// branches), and true/false edge labels are assigned by first/second observed
// successor — a heuristic worth disclosing in the UI.
// ---------------------------------------------------------------------------

import type { AiNode, AiEdge, AiStep, AiTraceJson } from "@/lib/ai-trace";

export interface RawEvent {
  t: "call" | "line" | "ret" | "exc" | "end";
  fn: string | null;
  depth: number;
  line?: number;
  vars?: { name: string; value: string; scope: string }[];
  del?: { name: string; scope: string }[];
  args?: { name: string; value: string }[];
  value?: string;
  msg?: string;
  caller?: [string | null, number] | null;
}

export interface RawTraceDoc {
  events: RawEvent[];
  outputs: { at: number; text: string }[];
  truncated: boolean;
  version: string;
  error: { message: string; line: number } | null;
}

interface GNode extends AiNode {
  order: number; // global discovery order (for loop-edge detection)
  successors: string[]; // distinct forward successors in observed order
}

const MAX_LABEL = 44;
const MAX_EVENTS = 450;

function lineLabel(src: string): string {
  const t = src.trim().replace(/\s+/g, " ");
  if (!t) return "…";
  return t.length > MAX_LABEL ? t.slice(0, MAX_LABEL - 1) + "…" : t;
}

/** Column from source indentation: 4 spaces (or a tab) per flowchart column. */
function indentCol(src: string): number {
  let n = 0;
  for (const ch of src) {
    if (ch === " ") n++;
    else if (ch === "\t") n += 4;
    else break;
  }
  return Math.min(6, Math.floor(n / 4));
}

export function buildTraceFromRealRun(doc: RawTraceDoc, source: string): AiTraceJson {
  const srcLines = source.split("\n");

  if (doc.error && doc.events.length === 0) {
    return { nodes: [], edges: [], steps: [], error: doc.error };
  }

  const nodes = new Map<string, GNode>();
  const edges = new Map<string, AiEdge>();
  const sectionRows = new Map<string, number>();
  let orderCounter = 0;

  const sectionOf = (fn: string | null) => (fn ? `fn:${fn}` : "main");

  const getOrCreate = (
    section: string,
    line: number,
    fallbackLabel: string,
    col?: number,
  ): GNode => {
    const key = `${section}|${line}`;
    const found = nodes.get(key);
    if (found) return found;
    const row = sectionRows.get(section) ?? 0;
    sectionRows.set(section, row + 1);
    const node: GNode = {
      id: `n${orderCounter}`,
      kind: "process",
      label: fallbackLabel || (line > 0 && srcLines[line - 1] ? lineLabel(srcLines[line - 1]) : "…"),
      line,
      col: col ?? (line > 0 && srcLines[line - 1] ? indentCol(srcLines[line - 1]) : 0),
      row,
      section,
      order: orderCounter++,
      successors: [],
    };
    nodes.set(key, node);
    return node;
  };

  // group outputs by the event index they occurred at
  const outputsAt = new Map<number, string[]>();
  for (const o of doc.outputs ?? []) {
    const arr = outputsAt.get(o.at);
    if (arr) arr.push(o.text);
    else outputsAt.set(o.at, [o.text]);
  }

  // ---- walk events → steps + nodes ----
  const steps: AiStep[] = [];
  let excDepth: number | null = null; // unwinding: skip ret noise until back above this depth
  let mainEntered = false;

  const outAt = (idx: number): string | undefined => {
    const chunks = outputsAt.get(idx);
    return chunks && chunks.length > 0 ? chunks.join("") : undefined;
  };

  for (let i = 0; i < doc.events.length; i++) {
    const ev = doc.events[i];
    const output = outAt(i);
    const section = sectionOf(ev.fn);

    if (ev.t === "call") {
      // synthetic "call fn(args)" step at the caller's node (main-side convention)
      let callerNodeId: string | undefined;
      let callerLine = 0;
      if (ev.caller) {
        const [callerFn, callerLn] = ev.caller;
        const callerSection = sectionOf(callerFn);
        callerLine = callerLn;
        const cn = getOrCreate(callerSection, callerLn, callerLn > 0 && srcLines[callerLn - 1] ? lineLabel(srcLines[callerLn - 1]) : `call ${ev.fn}(…)`);
        callerNodeId = cn.id;
      }
      const fnSection = sectionOf(ev.fn);
      const startNode = getOrCreate(fnSection, 0, `call ${ev.fn}(${(ev.args ?? []).map((a) => a.value).join(", ")})`, 0);
      startNode.kind = "start";

      const argVars = (ev.args ?? []).map((a) => ({ name: a.name, value: a.value, scope: ev.fn ?? "global" }));
      if (callerNodeId) {
        const argsStr = (ev.args ?? []).map((a) => a.value).join(", ");
        steps.push({ nodeId: callerNodeId, desc: `call ${ev.fn}(${argsStr})`, line: callerLine, vars: [], output });
      }
      steps.push({
        nodeId: startNode.id,
        desc: `enter ${ev.fn}(${(ev.args ?? []).map((a) => `${a.name}=${a.value}`).join(", ")})`,
        line: 0,
        vars: argVars,
      });
      continue;
    }

    if (ev.t === "ret") {
      if (excDepth !== null && ev.depth >= excDepth) continue; // unwind noise
      const node = getOrCreate(section, ev.line ?? 0, `return ${ev.value ?? ""}`);
      node.kind = "return";
      steps.push({ nodeId: node.id, desc: `return ${ev.value ?? "None"}`, line: ev.line ?? 0, vars: [], output });
      continue;
    }

    if (ev.t === "exc") {
      excDepth = ev.depth;
      const node = getOrCreate(section, ev.line ?? 0, ev.msg ?? "error");
      const vars = [...(ev.vars ?? [])];
      steps.push({ nodeId: node.id, desc: lineLabel(srcLines[(ev.line ?? 0) - 1] ?? ev.msg ?? "error"), line: ev.line ?? 0, vars, output, error: ev.msg });
      continue;
    }

    if (ev.t === "end") {
      const endNode = getOrCreate("main", 0, "END", 0);
      endNode.kind = "end";
      endNode.label = "END";
      const desc = doc.truncated
        ? `(trace truncated at ${MAX_EVENTS} events — the real program kept running)`
        : "program finished";
      steps.push({ nodeId: endNode.id, desc, line: 0, vars: [], output });
      continue;
    }

    // ---- line event ----
    excDepth = null; // normal execution resumed
    if (ev.line && ev.line > 0) {
      const node = getOrCreate(section, ev.line, lineLabel(srcLines[ev.line - 1] ?? "…"));
      if (section === "main" && !mainEntered) {
        mainEntered = true;
        node.kind = "start";
      }
      const vars = [...(ev.vars ?? [])];
      for (const d of ev.del ?? []) {
        vars.push({ name: d.name, value: "__del__", scope: d.scope });
      }
      steps.push({ nodeId: node.id, desc: node.label, line: ev.line, vars, output });
    }
  }

  // ---- edges from observed transitions between consecutive steps ----
  const nodeById = new Map<string, GNode>();
  for (const n of nodes.values()) nodeById.set(n.id, n);

  for (let i = 0; i < steps.length - 1; i++) {
    const a = nodeById.get(steps[i].nodeId);
    const b = nodeById.get(steps[i + 1].nodeId);
    if (!a || !b || a.id === b.id) continue;
    if (!a.successors.includes(b.id)) a.successors.push(b.id);

    const key = `${a.id}->${b.id}`;
    if (edges.has(key)) continue;
    const backward = b.order <= a.order;
    edges.set(key, {
      id: `e${edges.size + 1}`,
      from: a.id,
      to: b.id,
      kind: backward ? "loop" : "main",
    });
  }

  // ---- classify kinds & decision labels ----
  for (const node of nodeById.values()) {
    const forward = node.successors.filter((s) => {
      const t = nodeById.get(s);
      return t && t.order > node.order;
    });
    if (forward.length >= 2 && node.kind === "process") {
      node.kind = "decision";
    } else if (node.kind === "process" && outputsAtHasAny(node, steps)) {
      node.kind = "io";
    }
  }

  // label decision edges true/false by first/second observed successor
  for (const node of nodeById.values()) {
    if (node.kind !== "decision") continue;
    const labeled = new Set<string>();
    let branch = 0;
    for (const s of node.successors) {
      const e = edges.get(`${node.id}->${s}`);
      if (!e || labeled.has(s)) continue;
      if (e.kind === "loop") continue;
      branch++;
      e.label = branch === 1 ? "true" : "false";
      if (branch >= 2) e.kind = "false";
      labeled.add(s);
      if (branch >= 2) break;
    }
  }

  // ensure sections are non-empty before handing over to the adapter
  if (nodes.size === 0) {
    return {
      nodes: [],
      edges: [],
      steps: [],
      error: { message: "The program produced no traceable execution (empty file?)", line: 0 },
    };
  }

  return { nodes: [...nodes.values()], edges: [...edges.values()], steps };
}

function outputsAtHasAny(node: GNode, steps: AiStep[]): boolean {
  return steps.some((s) => s.nodeId === node.id && typeof s.output === "string" && s.output.length > 0);
}
