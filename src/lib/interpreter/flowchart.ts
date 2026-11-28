// ---------------------------------------------------------------------------
// Flowchart generation from a parsed program.
// Produces nodes laid out on a (col,row) grid, grouped into sections
// (one for the main program, one per function), plus typed edges.
// ---------------------------------------------------------------------------

import { Expr, Program, Stmt, exprSrc, stmtSrc } from "./parser";

export type NodeKind = "start" | "end" | "process" | "decision" | "io" | "return" | "break" | "continue" | "join";

export interface FlowNode {
  id: string;
  kind: NodeKind;
  label: string; // may contain \n
  line: number;
  col: number;
  row: number;
  section: string;
}

export type EdgeKind = "main" | "false" | "loop" | "break";

export interface FlowEdge {
  id: string;
  from: string;
  to: string;
  label?: "true" | "false";
  kind: EdgeKind;
}

export interface FlowSection {
  id: string;
  label: string;
  kind: "main" | "function";
  startY: number;
  height: number;
  cols: number;
}

export interface Flowchart {
  nodes: Map<string, FlowNode>;
  edges: FlowEdge[];
  sections: FlowSection[];
  width: number;
  mainEndId: string;
  mainStartId: string;
}

export interface StmtMeta {
  entry: string;
  decision?: string;
  init?: string;
  update?: string;
  fnStart?: string;
  fnEnd?: string;
  fnName?: string;
  isLog?: boolean;
  isCall?: boolean;
  callName?: string;
}

export type FlowMeta = Map<Stmt, StmtMeta>;

export const ROW_H = 104;
export const COL_W = 250;

interface Exit {
  id: string;
  kind: "main" | "false";
}

interface Ctx {
  col: number;
  row: number;
  loops: LoopCtx[];
}

interface LoopCtx {
  joinId: string;
  decisionId: string;
  updateId?: string;
}

class Builder {
  nodes = new Map<string, FlowNode>();
  edges: FlowEdge[] = [];
  meta: FlowMeta = new Map();
  private idCounter = 0;
  private edgeCounter = 0;
  private fnQueue: { stmt: Extract<Stmt, { kind: "FuncDecl" }>; section: string }[] = [];

  private nextId(): string {
    return `n${++this.idCounter}`;
  }

  addNode(kind: NodeKind, label: string, line: number, col: number, row: number, section: string): string {
    const id = this.nextId();
    this.nodes.set(id, { id, kind, label, line, col, row, section });
    return id;
  }

  addEdge(from: string, to: string, kind: EdgeKind, label?: "true" | "false") {
    this.edges.push({ id: `e${++this.edgeCounter}`, from, to, kind, label });
  }

  isLogCall(expr: Expr): boolean {
    return (
      expr.kind === "Call" &&
      expr.callee.kind === "Member" &&
      !expr.callee.computed &&
      expr.callee.obj.kind === "Ident" &&
      expr.callee.obj.name === "console" &&
      expr.callee.prop === "log"
    );
  }

  callInfo(expr: Expr): { isCall: boolean; callName?: string } {
    if (expr.kind !== "Call") return { isCall: false };
    if (expr.callee.kind === "Ident") return { isCall: true, callName: expr.callee.name };
    if (expr.callee.kind === "Member" && !expr.callee.computed) {
      return { isCall: true, callName: `${exprSrc(expr.callee.obj)}.${expr.callee.prop}` };
    }
    return { isCall: true };
  }

  /** Build a sequence of statements. Returns entry / exits / next free row. */
  buildSeq(stmts: Stmt[], ctx: Ctx, section: string, endTargets: { endId?: string }): { entry?: string; exits: Exit[]; nextRow: number } {
    let entry: string | undefined;
    let exits: Exit[] = [];
    let row = ctx.row;

    for (const stmt of stmts) {
      const res = this.buildStmt(stmt, { ...ctx, col: ctx.col, row }, section, endTargets);
      if (!entry && res.entry) entry = res.entry;

      // link previous exits into this statement's entry
      if (res.entry) {
        for (const ex of exits) {
          this.addEdge(ex.id, res.entry, ex.kind === "false" ? "false" : "main", ex.kind === "false" ? "false" : undefined);
        }
      }
      exits = res.exits;
      row = res.nextRow;
    }

    return { entry, exits, nextRow: row };
  }

  buildStmt(stmt: Stmt, ctx: Ctx, section: string, endTargets: { endId?: string }): { entry?: string; exits: Exit[]; nextRow: number } {
    switch (stmt.kind) {
      case "VarDecl": {
        const id = this.addNode("process", stmtSrc(stmt), stmt.line, ctx.col, ctx.row, section);
        this.meta.set(stmt, { entry: id });
        return { entry: id, exits: [{ id, kind: "main" }], nextRow: ctx.row + 1 };
      }

      case "ExprStmt": {
        const isLog = this.isLogCall(stmt.expr);
        const info = this.callInfo(stmt.expr);
        const kind: NodeKind = isLog ? "io" : "process";
        const label = isLog ? `log(${stmtSrc(stmt).replace(/^console\.log\(|\)$/g, "")})` : stmtSrc(stmt);
        const id = this.addNode(kind, label, stmt.line, ctx.col, ctx.row, section);
        this.meta.set(stmt, { entry: id, isLog, isCall: info.isCall, callName: info.callName });
        return { entry: id, exits: [{ id, kind: "main" }], nextRow: ctx.row + 1 };
      }

      case "Return": {
        const id = this.addNode("return", stmtSrc(stmt), stmt.line, ctx.col, ctx.row, section);
        this.meta.set(stmt, { entry: id });
        if (endTargets.endId) {
          this.addEdge(id, endTargets.endId, "main");
        }
        return { entry: id, exits: [], nextRow: ctx.row + 1 };
      }

      case "Break": {
        const id = this.addNode("break", "break", stmt.line, ctx.col, ctx.row, section);
        this.meta.set(stmt, { entry: id });
        const loop = ctx.loops[ctx.loops.length - 1];
        if (loop) this.addEdge(id, loop.joinId, "break");
        return { entry: id, exits: [], nextRow: ctx.row + 1 };
      }

      case "Continue": {
        const id = this.addNode("continue", "continue", stmt.line, ctx.col, ctx.row, section);
        this.meta.set(stmt, { entry: id });
        const loop = ctx.loops[ctx.loops.length - 1];
        if (loop) this.addEdge(id, loop.updateId ?? loop.decisionId, "loop");
        return { entry: id, exits: [], nextRow: ctx.row + 1 };
      }

      case "If": {
        const decision = this.addNode("decision", exprSrc(stmt.test), stmt.line, ctx.col, ctx.row, section);
        this.meta.set(stmt, { entry: decision, decision });

        const innerCtx: Ctx = { ...ctx, col: ctx.col, row: ctx.row + 1, loops: ctx.loops };
        const consRes = this.buildSeq(stmt.cons, { ...innerCtx, col: ctx.col }, section, endTargets);
        if (consRes.entry) this.addEdge(decision, consRes.entry, "main", "true");

        let falseExits: Exit[];
        let altNextRow = innerCtx.row;
        if (stmt.alt && stmt.alt.length > 0) {
          const altRes = this.buildSeq(stmt.alt, { ...innerCtx, col: ctx.col + 1 }, section, endTargets);
          if (altRes.entry) this.addEdge(decision, altRes.entry, "false", "false");
          falseExits = altRes.exits;
          altNextRow = altRes.nextRow;
        } else {
          falseExits = [{ id: decision, kind: "false" }];
        }

        const nextRow = Math.max(consRes.nextRow, altNextRow);
        const exits = [...consRes.exits, ...falseExits];
        // tag false-path exits conservatively: keep their own kinds
        return { entry: decision, exits, nextRow };
      }

      case "While": {
        const decision = this.addNode("decision", exprSrc(stmt.test), stmt.line, ctx.col, ctx.row, section);
        const join = this.addNode("join", "", stmt.line, ctx.col, ctx.row + 1, section);
        this.addEdge(decision, join, "false", "false");
        this.meta.set(stmt, { entry: decision, decision });

        const loopCtx: LoopCtx = { joinId: join, decisionId: decision };
        const bodyRes = this.buildSeq(
          stmt.body,
          { ...ctx, col: ctx.col + 1, row: ctx.row + 1, loops: [...ctx.loops, loopCtx] },
          section,
          endTargets,
        );
        if (bodyRes.entry) this.addEdge(decision, bodyRes.entry, "main", "true");
        for (const ex of bodyRes.exits) {
          this.addEdge(ex.id, decision, "loop");
        }
        return { entry: decision, exits: [{ id: join, kind: "main" }], nextRow: Math.max(ctx.row + 2, bodyRes.nextRow + 1) };
      }

      case "For": {
        let currentRow = ctx.row;
        let entryNode: string | undefined;
        let prevExits: Exit[] = [];
        let decision = "";
        let updateId: string | undefined;
        const loopMeta: StmtMeta = { entry: "" };

        // init node
        if (stmt.init) {
          const initRes = this.buildStmt(stmt.init, { ...ctx, col: ctx.col, row: currentRow }, section, endTargets);
          entryNode = initRes.entry;
          if (stmt.init.kind === "VarDecl") this.meta.set(stmt.init, { entry: initRes.entry! });
          loopMeta.init = initRes.entry;
          prevExits = initRes.exits;
          currentRow = initRes.nextRow;
        }

        // condition node
        if (stmt.test) {
          decision = this.addNode("decision", exprSrc(stmt.test), stmt.line, ctx.col, currentRow, section);
        } else {
          decision = this.addNode("join", "", stmt.line, ctx.col, currentRow, section);
        }
        loopMeta.decision = decision;
        if (!entryNode) entryNode = decision;
        loopMeta.entry = entryNode;
        this.meta.set(stmt, loopMeta);
        for (const ex of prevExits) {
          this.addEdge(ex.id, decision, ex.kind === "false" ? "false" : "main", ex.kind === "false" ? "false" : undefined);
        }

        const join = this.addNode("join", "", stmt.line, ctx.col, currentRow + 1, section);
        this.addEdge(decision, join, "false", "false");

        const loopCtx: LoopCtx = { joinId: join, decisionId: decision };
        const bodyRes = this.buildSeq(
          stmt.body,
          { ...ctx, col: ctx.col + 1, row: currentRow + 1, loops: [...ctx.loops, loopCtx] },
          section,
          endTargets,
        );
        if (bodyRes.entry) this.addEdge(decision, bodyRes.entry, "main", "true");

        // update node
        let bodyEndRow = bodyRes.nextRow;
        if (stmt.update) {
          updateId = this.addNode("process", exprSrc(stmt.update), stmt.line, ctx.col + 1, bodyEndRow, section);
          loopMeta.update = updateId;
          for (const ex of bodyRes.exits) {
            this.addEdge(ex.id, updateId, "main");
          }
          this.addEdge(updateId, decision, "loop");
          bodyEndRow += 1;
        } else {
          for (const ex of bodyRes.exits) {
            this.addEdge(ex.id, decision, "loop");
          }
        }

        return { entry: entryNode, exits: [{ id: join, kind: "main" }], nextRow: Math.max(currentRow + 2, bodyEndRow + 1) };
      }

      case "FuncDecl": {
        const label = `${stmt.name}(${stmt.params.join(", ")})`;
        const id = this.addNode("process", `define ${label}`, stmt.line, ctx.col, ctx.row, section);
        this.meta.set(stmt, { entry: id, callName: stmt.name });
        this.fnQueue.push({ stmt, section: `fn:${stmt.name}` });
        return { entry: id, exits: [{ id, kind: "main" }], nextRow: ctx.row + 1 };
      }
    }
  }

  buildFunctionSection(fn: Extract<Stmt, { kind: "FuncDecl" }>): void {
    const section = `fn:${fn.name}`;
    const start = this.addNode("start", `call ${fn.name}(${fn.params.join(", ")})`, fn.line, 0, 0, section);
    const end = this.addNode("end", `return ${fn.name}`, fn.line, 0, 1, section);
    const meta = this.meta.get(fn);
    if (meta) {
      meta.fnStart = start;
      meta.fnEnd = end;
      meta.fnName = fn.name;
    }

    const bodyRes = this.buildSeq(fn.body, { col: 0, row: 1, loops: [] }, section, { endId: end });
    if (bodyRes.entry) this.addEdge(start, bodyRes.entry, "main");
    for (const ex of bodyRes.exits) {
      this.addEdge(ex.id, end, "main");
    }
    // place the end node after the whole body
    const endNode = this.nodes.get(end);
    if (endNode) endNode.row = Math.max(bodyRes.nextRow, 1);
  }

  build(program: Program): Flowchart {
    const start = this.addNode("start", "START", 0, 0, 0, "main");
    const end = this.addNode("end", "END", program.body.length, 0, 0, "main");

    const res = this.buildSeq(program.body, { col: 0, row: 1, loops: [] }, "main", { endId: end });
    if (res.entry) this.addEdge(start, res.entry, "main");
    for (const ex of res.exits) {
      this.addEdge(ex.id, end, "main");
    }
    // place the main END node below everything
    const endNode = this.nodes.get(end);
    if (endNode) endNode.row = Math.max(res.nextRow, 1);

    // build function sections queued during main build (and nested ones)
    while (this.fnQueue.length > 0) {
      const queued = this.fnQueue.shift()!;
      this.buildFunctionSection(queued.stmt);
    }

    // compute section geometry
    const sectionIds: string[] = [];
    for (const node of this.nodes.values()) {
      if (!sectionIds.includes(node.section)) sectionIds.push(node.section);
    }
    const sections: FlowSection[] = [];
    let y = 0;
    let width = 0;
    for (const secId of sectionIds) {
      const secNodes = [...this.nodes.values()].filter((n) => n.section === secId);
      const maxRow = Math.max(...secNodes.map((n) => n.row));
      const maxCol = Math.max(...secNodes.map((n) => n.col));
      const isMain = secId === "main";
      const label = isMain ? "main program" : secId.replace("fn:", "");
      const titleH = 34;
      const startY = y + titleH;
      const height = (maxRow + 1) * ROW_H + 28;
      sections.push({ id: secId, label, kind: isMain ? "main" : "function", startY, height, cols: maxCol + 1 });
      y = startY + height + 40;
      width = Math.max(width, (maxCol + 1) * COL_W);
      if (isMain) this.mainEndId = end;
    }

    // attach section offsets to nodes? renderer computes from section startY
    return {
      nodes: this.nodes,
      edges: this.edges,
      sections,
      width: Math.max(width, 500),
      mainEndId: end,
      mainStartId: start,
    };
  }

  mainEndId = "";
  mainStartId = "";
}

export function buildFlowchart(program: Program): { flow: Flowchart; meta: FlowMeta } {
  const builder = new Builder();
  const flow = builder.build(program);
  return { flow, meta: builder.meta };
}
