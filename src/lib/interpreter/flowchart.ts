// ---------------------------------------------------------------------------
// Flowchart generation from a parsed program.
// Produces nodes laid out on a (col,row) grid, grouped into sections
// (one for the main program, one per function), plus typed edges.
// ---------------------------------------------------------------------------

import { Expr, Program, Stmt, exprSrc, stmtSrc, BindingPattern } from "./parser";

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
  /** process node for implicit-return arrow bodies (expression body) */
  fnBodyNode?: string;
  isLog?: boolean;
  isCall?: boolean;
  callName?: string;
}

/** Keyed by Stmt for declared functions/statements and by Expr for arrow/fn-expr closures. */
export type FlowMeta = Map<Stmt | Expr, StmtMeta>;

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

interface QueuedFn {
  name: string;
  params: string[];
  body: Stmt[] | Expr;
  line: number;
  section: string;
  /** ArrowFn / FnExpr source node — meta is registered on it so the interpreter can route steps */
  fnExpr?: Expr;
  /** FuncDecl source node — fnStart/fnEnd are attached to its existing meta entry */
  decl?: Extract<Stmt, { kind: "FuncDecl" }>;
}

class Builder {
  nodes = new Map<string, FlowNode>();
  edges: FlowEdge[] = [];
  meta: FlowMeta = new Map();
  private idCounter = 0;
  private edgeCounter = 0;
  private fnQueue: QueuedFn[] = [];
  private queuedFns = new Set<Expr>();
  private usedSections = new Set<string>;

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

  private uniqueSection(name: string): string {
    let section = `fn:${name}`;
    let n = 2;
    while (this.usedSections.has(section)) section = `fn:${name} ${n++}`;
    this.usedSections.add(section);
    return section;
  }

  /** Register an arrow/function-expression closure so it gets its own flowchart section. */
  private queueClosure(e: Extract<Expr, { kind: "ArrowFn" }> | Extract<Expr, { kind: "FnExpr" }>, name: string): void {
    if (this.queuedFns.has(e)) return;
    this.queuedFns.add(e);
    const section = this.uniqueSection(name);
    this.fnQueue.push({ name, params: e.params, body: e.body, line: e.line, section, fnExpr: e });
  }

  /**
   * Scan an expression for arrow functions / function expressions so closures
   * (IIFEs, callbacks, assigned arrows, returned closures) get flowchart
   * sections of their own. `hint` names a directly-found arrow (e.g. the
   * variable it is assigned to, or "<callee> callback" for arguments).
   */
  scanExpr(e: Expr | undefined, hint?: string): void {
    if (!e) return;
    switch (e.kind) {
      case "ArrowFn":
      case "FnExpr":
        this.queueClosure(e, e.name ?? hint ?? "(anonymous)");
        return;
      case "Call": {
        if (e.callee.kind === "ArrowFn" || e.callee.kind === "FnExpr") {
          // immediately-invoked closure: the whole expression is its own program body
          this.queueClosure(e.callee, "(IIFE)");
        } else {
          this.scanExpr(e.callee, hint);
        }
        const callName = this.callInfo(e).callName;
        const argHint = callName ? `${callName} callback` : hint;
        for (const a of e.args) this.scanExpr(a, argHint);
        return;
      }
      case "New": {
        if (e.callee.kind === "ArrowFn" || e.callee.kind === "FnExpr") this.queueClosure(e.callee, "(anonymous)");
        else this.scanExpr(e.callee, hint);
        const ctorName = this.callInfo({ kind: "Call", callee: e.callee, args: e.args, line: e.line }).callName;
        const ctorHint = ctorName ? `${ctorName} callback` : hint;
        for (const a of e.args) this.scanExpr(a, ctorHint);
        return;
      }
      case "Unary":
        this.scanExpr(e.arg, hint);
        return;
      case "Binary":
        this.scanExpr(e.left, hint);
        this.scanExpr(e.right, hint);
        return;
      case "Logical":
        this.scanExpr(e.left, hint);
        this.scanExpr(e.right, hint);
        return;
      case "Assign": {
        const targetName = e.target.kind === "Ident" ? e.target.name : undefined;
        this.scanExpr(e.target, hint);
        this.scanExpr(e.value, targetName ?? hint);
        return;
      }
      case "Ternary":
        this.scanExpr(e.test, hint);
        this.scanExpr(e.cons, hint);
        this.scanExpr(e.alt, hint);
        return;
      case "Member":
        this.scanExpr(e.obj, hint);
        if (e.computed) this.scanExpr(e.index, hint);
        return;
      case "ArrayLit":
        for (const it of e.items) this.scanExpr(it, hint);
        return;
      case "ObjectLit":
        for (const p of e.props) {
          if (p.computed) this.scanExpr(p.computed, hint);
          this.scanExpr(p.value, hint);
        }
        return;
      case "Spread":
        this.scanExpr(e.arg, hint);
        return;
      case "Update":
        this.scanExpr(e.target, hint);
        return;
      case "Template":
        for (const part of e.parts) {
          if (typeof part !== "string") this.scanExpr(part, hint);
        }
        return;
      default:
        return;
    }
  }

  /** Scan all expressions of a statement for closures (called once per built statement). */
  scanStmt(stmt: Stmt): void {
    switch (stmt.kind) {
      case "VarDecl":
        for (const d of stmt.decls) {
          const direct = d.init?.kind === "ArrowFn" || d.init?.kind === "FnExpr";
          this.scanExpr(d.init, direct ? d.name : d.pattern ? undefined : d.name);
        }
        return;
      case "ExprStmt":
        this.scanExpr(stmt.expr);
        return;
      case "If":
        this.scanExpr(stmt.test);
        return;
      case "While":
      case "DoWhile":
        this.scanExpr(stmt.test);
        return;
      case "For":
        if (stmt.init) this.scanStmt(stmt.init);
        this.scanExpr(stmt.test);
        this.scanExpr(stmt.update);
        return;
      case "ForOf":
        this.scanExpr(stmt.iterable);
        return;
      case "ForIn":
        this.scanExpr(stmt.object);
        return;
      case "Switch":
        this.scanExpr(stmt.discriminant);
        for (const c of stmt.cases) this.scanExpr(c.test);
        return;
      case "Return":
        this.scanExpr(stmt.value, "(closure)");
        return;
      case "Throw":
        this.scanExpr(stmt.expr);
        return;
      default:
        return;
    }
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
    this.scanStmt(stmt);
    switch (stmt.kind) {
      case "VarDecl": {
        const arrowInit = stmt.decls.length === 1 && (stmt.decls[0].init?.kind === "ArrowFn" || stmt.decls[0].init?.kind === "FnExpr")
          ? (stmt.decls[0].init as Extract<Expr, { kind: "ArrowFn" }> | Extract<Expr, { kind: "FnExpr" }>)
          : undefined;
        const label = arrowInit ? `define ${stmt.decls[0].name ?? "(anonymous)"}(${arrowInit.params.join(", ")})` : stmtSrc(stmt);
        const id = this.addNode("process", label, stmt.line, ctx.col, ctx.row, section);
        this.meta.set(stmt, { entry: id });
        return { entry: id, exits: [{ id, kind: "main" }], nextRow: ctx.row + 1 };
      }

      case "Block": {
        return this.buildSeq(stmt.body, ctx, section, endTargets);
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

      case "DoWhile": {
        // same shape as While: decision up front, loop edges back to it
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

      case "ForOf":
      case "ForIn": {
        const isOf = stmt.kind === "ForOf";
        const bindingLabel =
          typeof stmt.pattern === "string" ? stmt.pattern : bindingLabelOf(stmt.pattern);
        const iterSrc = isOf ? exprSrc(stmt.iterable) : exprSrc(stmt.object);
        const decision = this.addNode(
          "decision",
          `${bindingLabel} ${isOf ? "of" : "in"} ${iterSrc}`,
          stmt.line,
          ctx.col,
          ctx.row,
          section,
        );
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

      case "Switch": {
        // chained decisions: each case tests, false-edge goes to next case
        let currentExits: Exit[] = [];
        let entryNode: string | undefined;
        let nextRow = ctx.row;
        const join = this.addNode("join", "", stmt.line, ctx.col, ctx.row, section);
        const caseCtx: Ctx = { ...ctx, loops: ctx.loops, row: ctx.row + 1 };

        // pre-create decision nodes so we can chain them in order
        const decisions: Array<string | null> = stmt.cases.map((c) =>
          c.test
            ? this.addNode("decision", exprSrc(c.test), c.body[0]?.line ?? stmt.line, ctx.col, 0, section)
            : null,
        );

        stmt.cases.forEach((c, idx) => {
          const decision = decisions[idx];
          const nextDecision = decisions.slice(idx + 1).find((d) => d !== null) ?? null;
          if (decision) {
            if (!entryNode) entryNode = decision;
            if (currentExits.length > 0) {
              for (const ex of currentExits) {
                this.addEdge(ex.id, decision, ex.kind === "false" ? "false" : "main");
              }
            } else if (idx === 0) {
              // entry — nothing before
            }
            const bodyRes = this.buildSeq(c.body, { ...caseCtx, col: ctx.col + 1, row: caseCtx.row }, section, endTargets);
            caseCtx.row = bodyRes.nextRow;
            if (bodyRes.entry) this.addEdge(decision, bodyRes.entry, "main", "true");
            // true path: after body, break edges exit via loop ctx or fall to join
            const loop = ctx.loops[ctx.loops.length - 1];
            for (const ex of bodyRes.exits) {
              if (loop) this.addEdge(ex.id, loop.joinId, ex.kind);
              else this.addEdge(ex.id, join, ex.kind);
            }
            // false edge: to next case decision or join
            if (nextDecision) this.addEdge(decision, nextDecision, "false", "false");
            else this.addEdge(decision, join, "false", "false");
            currentExits = []; // falls through only via explicit edges above
            nextRow = Math.max(nextRow, bodyRes.nextRow);
          } else {
            // default case — body runs when nothing matched
            const bodyRes = this.buildSeq(c.body, { ...caseCtx, col: ctx.col + 1, row: caseCtx.row }, section, endTargets);
            caseCtx.row = bodyRes.nextRow;
            if (currentExits.length > 0) {
              for (const ex of currentExits) {
                if (bodyRes.entry) this.addEdge(ex.id, bodyRes.entry, ex.kind === "false" ? "false" : "main");
              }
            } else if (entryNode) {
              // reachable only as fallthrough; interpreter handles semantics
            } else {
              entryNode = bodyRes.entry;
            }
            for (const ex of bodyRes.exits) {
              const loop = ctx.loops[ctx.loops.length - 1];
              if (loop) this.addEdge(ex.id, loop.joinId, ex.kind);
              else if (join) this.addEdge(ex.id, join, ex.kind);
            }
            nextRow = Math.max(nextRow, bodyRes.nextRow);
            currentExits = [];
          }
        });

        // link the switch decision chain start: the discriminant feeds the first case
        // (handled by currentExits chaining above); if no cases at all, straight to join
        if (!entryNode) entryNode = join;
        // fix node rows for decisions (they were created with row 0 placeholders)
        let dRow = ctx.row;
        for (const d of decisions) {
          if (d) {
            const node = this.nodes.get(d);
            if (node) node.row = dRow;
            dRow += 2;
          }
        }
        const joinNode = this.nodes.get(join);
        if (joinNode) joinNode.row = Math.max(nextRow, ctx.row + 1);
        return { entry: entryNode, exits: [{ id: join, kind: "main" }], nextRow: Math.max(nextRow + 1, dRow) };
      }

      case "Try": {
        const tryId = this.addNode("process", "try", stmt.line, ctx.col, ctx.row, section);
        this.meta.set(stmt, { entry: tryId });
        const bodyRes = this.buildSeq(
          stmt.body,
          { ...ctx, col: ctx.col + 1, row: ctx.row },
          section,
          endTargets,
        );
        if (bodyRes.entry) this.addEdge(tryId, bodyRes.entry, "main");
        let exits = bodyRes.exits;
        let nextRow = Math.max(ctx.row + 1, bodyRes.nextRow);

        if (stmt.catchBody) {
          const catchId = this.addNode(
            "process",
            `catch${stmt.catchParam ? ` (${stmt.catchParam})` : ""}`,
            stmt.line,
            ctx.col,
            nextRow,
            section,
          );
          const catchRes = this.buildSeq(
            stmt.catchBody,
            { ...ctx, col: ctx.col + 1, row: nextRow },
            section,
            endTargets,
          );
          if (catchRes.entry) this.addEdge(catchId, catchRes.entry, "main");
          // catch is reached on error; represent as an alternate path edge
          this.addEdge(tryId, catchId, "false", "false");
          exits = [...exits, ...catchRes.exits];
          nextRow = Math.max(nextRow + 1, catchRes.nextRow);
        }

        if (stmt.finallyBody) {
          const finId = this.addNode("process", "finally", stmt.line, ctx.col, nextRow, section);
          const finRes = this.buildSeq(
            stmt.finallyBody,
            { ...ctx, col: ctx.col + 1, row: nextRow },
            section,
            endTargets,
          );
          if (finRes.entry) {
            this.addEdge(finId, finRes.entry, "main");
            for (const ex of exits) this.addEdge(ex.id, finRes.entry, "main");
          }
          exits = finRes.exits;
          nextRow = Math.max(nextRow + 1, finRes.nextRow);
        }
        return { entry: tryId, exits, nextRow };
      }

      case "Throw": {
        const id = this.addNode("return", stmtSrc(stmt), stmt.line, ctx.col, ctx.row, section);
        this.meta.set(stmt, { entry: id });
        return { entry: id, exits: [], nextRow: ctx.row + 1 };
      }

      case "ClassDecl": {
        const label = `class ${stmt.name}`;
        const id = this.addNode("process", `define ${label}`, stmt.line, ctx.col, ctx.row, section);
        this.meta.set(stmt, { entry: id });
        for (const m of [stmt.ctor, ...stmt.methods].filter(Boolean) as Extract<Stmt, { kind: "FuncDecl" }>[]) {
          this.fnQueue.push({ name: `${stmt.name}.${m.name}`, params: m.params, body: m.body, line: m.line, section: this.uniqueSection(`${stmt.name}.${m.name}`), decl: m });
        }
        return { entry: id, exits: [{ id, kind: "main" }], nextRow: ctx.row + 1 };
      }

      case "FuncDecl": {
        const label = `${stmt.name}(${stmt.params.join(", ")})`;
        const id = this.addNode("process", `define ${label}`, stmt.line, ctx.col, ctx.row, section);
        this.meta.set(stmt, { entry: id, callName: stmt.name });
        this.fnQueue.push({ name: stmt.name, params: stmt.params, body: stmt.body, line: stmt.line, section: this.uniqueSection(stmt.name), decl: stmt });
        return { entry: id, exits: [{ id, kind: "main" }], nextRow: ctx.row + 1 };
      }
    }
  }

  buildFunctionSection(fn: QueuedFn): void {
    const section = fn.section;
    const start = this.addNode("start", `call ${fn.name}(${fn.params.join(", ")})`, fn.line, 0, 0, section);
    const end = this.addNode("end", `return ${fn.name}`, fn.line, 0, 1, section);
    if (fn.decl) {
      const meta = this.meta.get(fn.decl);
      if (meta) {
        meta.fnStart = start;
        meta.fnEnd = end;
        meta.fnName = fn.name;
      }
    } else if (fn.fnExpr) {
      this.meta.set(fn.fnExpr, { entry: start, fnStart: start, fnEnd: end, fnName: fn.name });
    }

    let nextRow = 1;
    if (Array.isArray(fn.body)) {
      const bodyRes = this.buildSeq(fn.body, { col: 0, row: 1, loops: [] }, section, { endId: end });
      if (bodyRes.entry) this.addEdge(start, bodyRes.entry, "main");
      for (const ex of bodyRes.exits) {
        this.addEdge(ex.id, end, "main");
      }
      nextRow = Math.max(bodyRes.nextRow, 1);
    } else {
      // implicit-return arrow: a single process node for the expression
      const bodyNode = this.addNode("process", exprSrc(fn.body), fn.line, 0, 1, section);
      this.addEdge(start, bodyNode, "main");
      this.addEdge(bodyNode, end, "main");
      nextRow = 2;
      if (fn.fnExpr) {
        const m = this.meta.get(fn.fnExpr);
        if (m) m.fnBodyNode = bodyNode;
      }
    }
    // place the end node after the whole body
    const endNode = this.nodes.get(end);
    if (endNode) endNode.row = Math.max(nextRow, 1);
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
      this.buildFunctionSection(queued);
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

function bindingLabelOf(p: BindingPattern): string {
  return p.kind === "array"
    ? `[${p.entries.map((e) => e.name).join(", ")}]`
    : `{ ${p.entries.map((e) => (e.prop ? `${e.prop}: ${e.name}` : e.name)).join(", ")} }`;
}
