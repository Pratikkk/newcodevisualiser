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
      kind: NODE_KINDS.has(n.kind) ? n.kind : "process",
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

  const flow: Flowchart = {
    nodes,
    edges,
    sections,
    width: Math.max(width, 500),
    mainEndId,
    mainStartId,
  };

  return { flow, steps };
}
