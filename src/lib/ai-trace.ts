// ---------------------------------------------------------------------------
// Adapter: converts a plain-JSON execution trace produced by the AI analyzer
// (for Python / C++) into the same CompileResult shape that the local
// JavaScript interpreter produces, so the whole UI renders identically.
// ---------------------------------------------------------------------------

import {
  CompileResult,
  FlowNode,
  FlowEdge,
  FlowSection,
  Flowchart,
  ROW_H,
  COL_W,
  ExecStep,
  StackFrame,
  CallNode,
  type NodeKind,
} from "@/lib/interpreter";

export interface AiNode {
  id: string;
  kind: string;
  label: string;
  line?: number;
  col?: number;
  row?: number;
  section?: string;
}

export interface AiEdge {
  id?: string;
  from: string;
  to: string;
  kind?: string;
  label?: string;
}

export interface AiVar {
  name: string;
  value: string;
  scope?: string;
}

const DELETE_SENTINEL = "__del__";

export interface AiStep {
  nodeId: string;
  desc: string;
  line?: number;
  vars?: AiVar[];
  output?: string;
  error?: string;
}

export interface AiTraceJson {
  nodes?: AiNode[];
  edges?: AiEdge[];
  steps?: AiStep[];
  error?: { message: string; line?: number };
}

const NODE_KINDS = new Set([
  "start",
  "end",
  "process",
  "decision",
  "io",
  "return",
  "break",
  "continue",
  "join",
]);

const EDGE_KINDS = new Set(["main", "false", "loop", "break"]);

export function aiTraceToResult(trace: AiTraceJson): CompileResult {
  if (trace?.error?.message) {
    return { parseError: { message: trace.error.message, line: trace.error.line ?? 0 } };
  }

  // ---- nodes ----
  const nodes = new Map<string, FlowNode>();
  for (const n of trace?.nodes ?? []) {
    if (!n || typeof n.id !== "string") continue;
    nodes.set(n.id, {
      id: n.id,
      kind: (NODE_KINDS.has(n.kind) ? n.kind : "process") as NodeKind,
      label: String(n.label ?? ""),
      line: Math.max(0, Math.floor(Number(n.line) || 0)),
      col: Math.max(0, Math.floor(Number(n.col) || 0)),
      row: Math.max(0, Math.floor(Number(n.row) || 0)),
      section: typeof n.section === "string" && n.section ? n.section : "main",
    });
  }
  if (nodes.size === 0) {
    return {
      parseError: { message: "The AI analyzer could not build a flowchart for this code. Try simpler code.", line: 0 },
    };
  }

  // ---- sections (same geometry formula as the local flowchart builder) ----
  const sectionIds: string[] = [];
  for (const node of nodes.values()) {
    if (!sectionIds.includes(node.section)) sectionIds.push(node.section);
  }
  const sections: FlowSection[] = [];
  let y = 0;
  let width = 0;
  let mainStartId = "";
  let mainEndId = "";
  for (const secId of sectionIds) {
    const secNodes = [...nodes.values()].filter((n) => n.section === secId);
    const maxRow = Math.max(...secNodes.map((n) => n.row));
    const maxCol = Math.max(...secNodes.map((n) => n.col));
    const isMain = secId === "main";
    const label = isMain ? "main program" : secId.replace(/^fn:/, "");
    const titleH = 34;
    const startY = y + titleH;
    const height = (maxRow + 1) * ROW_H + 28;
    sections.push({ id: secId, label, kind: isMain ? "main" : "function", startY, height, cols: maxCol + 1 });
    y = startY + height + 40;
    width = Math.max(width, (maxCol + 1) * COL_W);
    for (const n of secNodes) {
      if (isMain && n.kind === "start") mainStartId = mainStartId || n.id;
      if (isMain && n.kind === "end") mainEndId = n.id;
    }
  }

  // ---- edges ----
  const edges: FlowEdge[] = [];
  for (const e of trace?.edges ?? []) {
    if (!e || !nodes.has(e.from) || !nodes.has(e.to)) continue;
    edges.push({
      id: typeof e.id === "string" ? e.id : `e${edges.length + 1}`,
      from: e.from,
      to: e.to,
      kind: EDGE_KINDS.has(e.kind ?? "") ? (e.kind as FlowEdge["kind"]) : "main",
      label: e.label === "true" || e.label === "false" ? e.label : undefined,
    });
  }

  // ---- steps (AI sends only changed vars; merge them cumulatively into full snapshots) ----
  const running = new Map<string, { name: string; value: string; scope: string }>();
  const steps: ExecStep[] = [];
  for (const s of trace?.steps ?? []) {
    if (!s || typeof s.nodeId !== "string" || !nodes.has(s.nodeId)) continue;
    for (const v of s.vars ?? []) {
      if (!v || typeof v.name !== "string") continue;
      const key = `${v.scope || "global"}|${v.name}`;
      if (v.value === DELETE_SENTINEL) {
        running.delete(key);
      } else {
        running.set(key, {
          name: v.name,
          value: String(v.value ?? ""),
          scope: v.scope || "global",
        });
      }
    }
    steps.push({
      nodeId: s.nodeId,
      desc: String(s.desc ?? ""),
      line: Math.max(0, Math.floor(Number(s.line) || 0)),
      vars: [...running.values()],
      output: typeof s.output === "string" ? s.output : undefined,
      error: typeof s.error === "string" ? s.error : undefined,
    });
  }
  if (steps.length === 0) {
    return {
      flow: { nodes, edges, sections, width: Math.max(width, 500), mainEndId, mainStartId },
      steps,
      parseError: { message: "The AI built a flowchart but produced no execution steps. Try again.", line: 0 },
    };
  }

  // derive call stacks + call tree heuristically from step descriptions and sections
  const calls = deriveCalls(steps, nodes);

  const flow: Flowchart = {
    nodes,
    edges,
    sections,
    width: Math.max(width, 500),
    mainEndId,
    mainStartId,
  };

  return { flow, steps, calls };
}

/**
 * Heuristically derive per-step call stacks and a call tree from an AI trace.
 * The AI prompt requires each function to live in its own "fn:<name>" section,
 * and call sites to appear as "call <name>(args)" labels/descriptions, so we can
 * reconstruct when frames are entered and exited.
 */
function deriveCalls(steps: ExecStep[], nodes: Map<string, FlowNode>): CallNode[] {
  const calls: CallNode[] = [];
  const open: CallNode[] = [];
  const stack: StackFrame[] = [];
  let pending: { fn: string; args: string } | null = null;
  let lastSec = "main";
  let lastReturn: string | null = null;

  const sectionOf = (i: number): string => nodes.get(steps[i]?.nodeId ?? "")?.section ?? "main";

  const pushFrame = (fn: string, args: string, i: number) => {
    const cn: CallNode = {
      id: calls.length,
      parentId: open.length > 0 ? open[open.length - 1].id : null,
      fn,
      args,
      ret: null,
      enterStep: i,
      exitStep: null,
    };
    calls.push(cn);
    open.push(cn);
    stack.push({ fn, args });
    lastReturn = null;
  };

  const popFrame = (i: number) => {
    const cn = open.pop();
    stack.pop();
    if (cn) {
      cn.ret = lastReturn;
      cn.exitStep = i;
    }
    lastReturn = null;
  };

  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    const node = nodes.get(s.nodeId);
    const sec = node?.section ?? "main";

    if (open.length > 0 && /^return\b/.test(s.desc)) {
      lastReturn = s.desc.slice(7).trim();
    }

    // detect a call: either an explicit "call name(args)" or a bare "name(...)" right
    // before entering the callee's section. Skip enter/exit/define/return markers.
    const callRe = /(?:^|[\s>])call\s+([\w$]+)\s*\((.*)\)\s*;?$/;
    const explicit =
      callRe.exec(s.desc) ?? (node?.label ? callRe.exec(node.label) : null);
    const bare =
      !explicit && !/^(?:enter|exit|define|return)\b/.test(s.desc.trim()) && sectionOf(i + 1).startsWith("fn:")
        ? /^(?:[\s>])?([\w$]+)\s*\(.*\)\s*;?$/.exec(s.desc.trim())
        : null;
    const cm = explicit ?? bare;
    if (cm) {
      const fn = cm[1];
      const args = (cm[2] ?? "").trim();
      if (sectionOf(i + 1) === `fn:${fn}`) {
        pushFrame(fn, args, i);
        pending = null;
      } else {
        pending = { fn, args };
      }
    } else if (sec.startsWith("fn:") && sec !== lastSec && (stack.length === 0 || stack[stack.length - 1].fn !== sec.slice(3))) {
      pushFrame(sec.slice(3), pending?.fn === sec.slice(3) ? pending.args : "", i);
      pending = null;
    }

    // pops: the function-section end node, or any jump back out of a function section
    if (stack.length > 0 && node?.kind === "end" && sec.startsWith("fn:")) {
      popFrame(i);
    } else if (stack.length > 0 && !sec.startsWith("fn:") && lastSec.startsWith("fn:")) {
      popFrame(i);
    }

    lastSec = sec;
    s.stack = stack.length > 0 ? [...stack] : undefined;
  }

  return calls;
}
