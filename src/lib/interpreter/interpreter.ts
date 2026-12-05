// ---------------------------------------------------------------------------
// Step-by-step interpreter / tracer for the visualized JavaScript subset.
// Produces an array of ExecStep records: each shows the active flowchart node,
// a human-readable description, a snapshot of all variables and any output.
// ---------------------------------------------------------------------------

import { Expr, FuncDecl, Stmt, exprSrc } from "./parser";
import { FlowMeta } from "./flowchart";

export interface VarSnapshot {
  name: string;
  value: string;
  scope: string;
}

export interface ExecStep {
  nodeId: string;
  desc: string;
  line: number;
  vars: VarSnapshot[];
  output?: string;
  error?: string;
  stack?: StackFrame[];
  /** for decision-node steps: the evaluated boolean of the condition */
  decisionValue?: boolean;
}

export interface StackFrame {
  fn: string;
  args: string;
}

export interface CallNode {
  id: number;
  parentId: number | null;
  fn: string;
  args: string;
  ret: string | null;
  enterStep: number;
  exitStep: number | null;
}

export class RuntimeErrorX extends Error {
  line: number;
  constructor(message: string, line: number) {
    super(message);
    this.name = "RuntimeError";
    this.line = line;
  }
}

class BreakSignal {}
class ContinueSignal {}
class ReturnSignal {
  constructor(public value: unknown) {}
}

// ----------------------------- values ------------------------------------

type FnValue = { __fn: true; decl: FuncDecl; closure: Env; name: string };

function isFn(v: unknown): v is FnValue {
  return typeof v === "object" && v !== null && "__fn" in (v as Record<string, unknown>);
}

export function formatValue(v: unknown, depth = 0): string {
  if (typeof v === "number") {
    if (Number.isNaN(v)) return "NaN";
    if (!Number.isFinite(v)) return v > 0 ? "Infinity" : "-Infinity";
    return String(Math.round(v * 1e10) / 1e10);
  }
  if (typeof v === "string") {
    const s = v.length > 36 ? v.slice(0, 33) + "..." : v;
    return `"${s}"`;
  }
  if (typeof v === "boolean") return String(v);
  if (v === null) return "null";
  if (v === undefined) return "undefined";
  if (isFn(v)) return `fn ${v.name}()`;
  if (Array.isArray(v)) {
    if (depth > 1) return "[...]";
    const items = v.slice(0, 6).map((x) => formatValue(x, depth + 1));
    if (v.length > 6) items.push(`...(${v.length - 6} more)`);
    return `[${items.join(", ")}]`;
  }
  return String(v);
}

// ----------------------------- environment -------------------------------

class Env {
  vars = new Map<string, { value: unknown; isConst: boolean }>();

  constructor(
    public label: string,
    public parent: Env | null,
  ) {}

  lookup(name: string): { scope: Env; value: unknown } {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    let env: Env | null = this;
    while (env) {
      const entry = env.vars.get(name);
      if (entry) return { scope: env, value: entry.value };
      env = env.parent;
    }
    throw new RuntimeErrorX(`'${name}' is not defined`, 0);
  }

  has(name: string): boolean {
    try {
      this.lookup(name);
      return true;
    } catch {
      return false;
    }
  }

  declare(name: string, value: unknown, isConst: boolean) {
    this.vars.set(name, { value, isConst });
  }

  assign(name: string, value: unknown) {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    let env: Env | null = this;
    while (env) {
      const entry = env.vars.get(name);
      if (entry) {
        if (entry.isConst) throw new RuntimeErrorX(`Cannot reassign constant '${name}'`, 0);
        entry.value = value;
        return;
      }
      env = env.parent;
    }
    throw new RuntimeErrorX(`'${name}' is not defined`, 0);
  }
}

// ----------------------------- tracer ------------------------------------

const MAX_STEPS = 4000;
const MAX_CALL_DEPTH = 120;

class Tracer {
  steps: ExecStep[] = [];
  out: string[] = [];
  curEnv: Env;
  stack: StackFrame[] = [];

  constructor(env: Env) {
    this.curEnv = env;
  }

  push(nodeId: string, desc: string, line: number, output?: string, error?: string, decisionValue?: boolean) {
    if (this.steps.length >= MAX_STEPS) {
      throw new RuntimeErrorX(
        "This program generates too many steps to visualize (limit 4000). Try smaller loops or input values.",
        line,
      );
    }
    const vars: VarSnapshot[] = [];
    // collect scopes from innermost up to global, then render global first
    const scopes: Env[] = [];
    let scope: Env | null = this.curEnv;
    while (scope) {
      scopes.push(scope);
      scope = scope.parent;
    }
    scopes.reverse();
    for (const sc of scopes) {
      for (const [name, entry] of sc.vars) {
        if (isFn(entry.value)) continue;
        vars.push({ name, value: formatValue(entry.value), scope: sc.label });
      }
    }
    this.steps.push({ nodeId, desc, line, vars, output, error, stack: [...this.stack], decisionValue });
  }
}

// ----------------------------- interpreter -------------------------------

export interface TraceResult {
  steps: ExecStep[];
  error?: string;
  errorLine?: number;
  calls: CallNode[];
}

const MATH_FNS: Record<string, (...args: number[]) => number> = {
  max: Math.max,
  min: Math.min,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  abs: Math.abs,
  sqrt: Math.sqrt,
  pow: Math.pow,
  random: () => Math.random(),
};

class Interpreter {
  tracer!: Tracer;
  meta: FlowMeta;
  depth = 0;
  nodeHint = "";
  calls: CallNode[] = [];
  private openCallIds: number[] = [];

  constructor(meta: FlowMeta) {
    this.meta = meta;
  }

  private m(stmt: Stmt) {
    return this.meta.get(stmt);
  }

  run(program: { body: Stmt[] }): TraceResult {
    const global = new Env("global", null);
    this.tracer = new Tracer(global);
    this.tracer.curEnv = global;
    let error: string | undefined;
    let errorLine: number | undefined;

    try {
      this.execSeq(program.body, global);
    } catch (e) {
      if (e instanceof ReturnSignal) {
        // top-level return — treat as end
      } else if (e instanceof BreakSignal || e instanceof ContinueSignal) {
        error = "'break'/'continue' used outside of a loop";
        errorLine = 0;
      } else if (e instanceof RuntimeErrorX) {
        error = e.message;
        errorLine = e.line;
      } else {
        error = String(e);
      }
    }

    // final step on END node
    const endStep: ExecStep = {
      nodeId: "__end__",
      desc: error ? "Program stopped with an error" : "Program finished",
      line: 0,
      vars: this.tracer.steps.length > 0 ? this.tracer.steps[this.tracer.steps.length - 1].vars : [],
      error,
    };
    this.tracer.steps.push(endStep);

    return { steps: this.tracer.steps, error, errorLine, calls: this.calls };
  }

  execSeq(stmts: Stmt[], env: Env) {
    for (const s of stmts) {
      this.execStmt(s, env);
    }
  }

  execStmt(stmt: Stmt, env: Env) {
    const meta = this.m(stmt);
    const prevHint = this.nodeHint;
    const prevEnv = this.tracer.curEnv;
    this.nodeHint = meta ? (meta.decision ?? meta.entry) : prevHint;
    this.tracer.curEnv = env;
    try {
      this.execStmtInner(stmt, env, meta);
    } finally {
      this.nodeHint = prevHint;
      this.tracer.curEnv = prevEnv;
    }
  }

  private execStmtInner(stmt: Stmt, env: Env, meta: ReturnType<Interpreter["m"]>) {
    switch (stmt.kind) {
      case "VarDecl": {
        const value = stmt.init ? this.evalExpr(stmt.init, env) : undefined;
        env.declare(stmt.name, value, stmt.decl === "const");
        this.tracer.push(meta!.entry, `${stmt.decl} ${stmt.name} = ${formatValue(value)}`, stmt.line);
        return;
      }

      case "ExprStmt": {
        const expr = stmt.expr;

        // console.log statement
        if (expr.kind === "Call" && expr.callee.kind === "Member" && !expr.callee.computed && expr.callee.obj.kind === "Ident" && expr.callee.obj.name === "console" && expr.callee.prop === "log") {
          const args = expr.args.map((a) => this.evalExpr(a, env));
          const text = args.map((a) => formatValue(a)).join(" ");
          this.tracer.push(meta!.entry, `print ${text}`, stmt.line, text);
          return;
        }

        if (expr.kind === "Assign") {
          const value = this.evalExpr(expr.value, env);
          const desc =
            expr.op === "="
              ? `${exprSrc(expr.target)} = ${formatValue(value)}`
              : `${exprSrc(expr)} → ${formatValue(value)}`;
          this.performAssign(expr, value, env);
          this.tracer.push(meta!.entry, desc, stmt.line);
          return;
        }

        const value = this.evalExpr(expr, env);
        const desc = meta!.isCall ? `${exprSrc(expr)} → ${formatValue(value)}` : `${exprSrc(expr)} → ${formatValue(value)}`;
        this.tracer.push(meta!.entry, desc, stmt.line);
        return;
      }

      case "If": {
        const test = this.evalExpr(stmt.test, env);
        const truthy = Boolean(test);
        this.tracer.push(meta!.decision!, `${exprSrc(stmt.test)} → ${formatValue(truthy)}`, stmt.line, undefined, undefined, truthy);
        if (truthy) {
          this.execSeq(stmt.cons, env);
        } else if (stmt.alt) {
          this.execSeq(stmt.alt, env);
        }
        return;
      }

      case "While": {
        while (true) {
          const test = stmt.test ? this.evalExpr(stmt.test, env) : true;
          this.tracer.push(meta!.decision!, `${exprSrc(stmt.test)} → ${formatValue(Boolean(test))}`, stmt.line, undefined, undefined, Boolean(test));
          if (!test) break;
          try {
            this.execSeq(stmt.body, env);
          } catch (e) {
            if (e instanceof BreakSignal) break;
            if (e instanceof ContinueSignal) continue;
            throw e;
          }
        }
        return;
      }

      case "For": {
        if (stmt.init) this.execStmt(stmt.init, env);
        while (true) {
          const test = stmt.test ? this.evalExpr(stmt.test, env) : true;
          this.tracer.push(meta!.decision!, `${exprSrc(stmt.test)} → ${formatValue(Boolean(test))}`, stmt.line, undefined, undefined, Boolean(test));
          if (!test) break;
          try {
            this.execSeq(stmt.body, env);
          } catch (e) {
            if (e instanceof BreakSignal) break;
            if (e instanceof ContinueSignal) {
              // fall through to update
            } else {
              throw e;
            }
          }
          if (stmt.update) {
            const v = this.evalExpr(stmt.update, env);
            this.tracer.push(meta!.update!, `${exprSrc(stmt.update)} → ${formatValue(v)}`, stmt.line);
          }
        }
        return;
      }

      case "Break": {
        this.tracer.push(meta!.entry, "break out of loop", stmt.line);
        throw new BreakSignal();
      }

      case "Continue": {
        this.tracer.push(meta!.entry, "continue to next iteration", stmt.line);
        throw new ContinueSignal();
      }

      case "Return": {
        const value = stmt.value ? this.evalExpr(stmt.value, env) : undefined;
        this.tracer.push(meta!.entry, `return ${formatValue(value)}`, stmt.line);
        throw new ReturnSignal(value);
      }

      case "FuncDecl": {
        env.declare(stmt.name, { __fn: true, decl: stmt, closure: env, name: stmt.name }, false);
        // no visible step: declaration is set up silently
        return;
      }
    }
  }

  performAssign(expr: Extract<Expr, { kind: "Assign" }>, value: unknown, env: Env) {
    if (expr.target.kind === "Ident") {
      if (expr.op === "=") {
        env.assign(expr.target.name, value);
        return;
      }
      const binOp = expr.op.slice(0, -1); // "+=" -> "+"
      const current = env.lookup(expr.target.name).value;
      const result = this.applyBinary(binOp, current, value, expr.line);
      env.assign(expr.target.name, result);
      return;
    }
    if (expr.target.kind === "Member" && expr.target.computed) {
      const obj = this.evalExpr(expr.target.obj, env);
      const index = this.evalExpr(expr.target.index!, env);
      if (!Array.isArray(obj)) throw new RuntimeErrorX("Cannot index a non-array value", expr.line);
      if (typeof index !== "number" || index < 0 || !Number.isInteger(index)) {
        throw new RuntimeErrorX("Array index must be a non-negative integer", expr.line);
      }
      if (expr.op === "=") {
        obj[index] = value;
        return;
      }
      const binOp = expr.op.slice(0, -1);
      const result = this.applyBinary(binOp, obj[index], value, expr.line);
      obj[index] = result;
      return;
    }
    throw new RuntimeErrorX("Invalid assignment target", expr.line);
  }

  applyBinary(op: string, left: unknown, right: unknown, line: number): unknown {
    switch (op) {
      case "+": {
        if (typeof left === "string" || typeof right === "string") return formatValue(left).replace(/"/g, "") + formatValue(right).replace(/"/g, "");
        this.assertNum(left, line, "+");
        this.assertNum(right, line, "+");
        return (left as number) + (right as number);
      }
      case "-":
        this.assertNum(left, line, "-");
        this.assertNum(right, line, "-");
        return (left as number) - (right as number);
      case "*":
        this.assertNum(left, line, "*");
        this.assertNum(right, line, "*");
        return (left as number) * (right as number);
      case "/":
        this.assertNum(left, line, "/");
        this.assertNum(right, line, "/");
        if ((right as number) === 0) throw new RuntimeErrorX("Division by zero", line);
        return (left as number) / (right as number);
      case "%":
        this.assertNum(left, line, "%");
        this.assertNum(right, line, "%");
        if ((right as number) === 0) throw new RuntimeErrorX("Modulo by zero", line);
        return (left as number) % (right as number);
      case "**":
        this.assertNum(left, line, "**");
        this.assertNum(right, line, "**");
        return Math.pow(left as number, right as number);
    }
    throw new RuntimeErrorX(`Unsupported operator '${op}'`, line);
  }

  assertNum(v: unknown, line: number, op: string): asserts v is number {
    if (typeof v !== "number" || Number.isNaN(v)) {
      throw new RuntimeErrorX(`Operator '${op}' requires numbers, got ${formatValue(v)}`, line);
    }
  }

  evalExpr(e: Expr, env: Env): unknown {
    switch (e.kind) {
      case "Num":
        return e.value;
      case "Str":
        return e.value;
      case "Bool":
        return e.value;
      case "Null":
        return null;
      case "Undef":
        return undefined;

      case "Ident": {
        const fn = env.lookup(e.name);
        return fn.value;
      }

      case "Unary": {
        const v = this.evalExpr(e.arg, env);
        if (e.op === "!") return !v;
        this.assertNum(v, e.line, e.op);
        return e.op === "-" ? -v : +v;
      }

      case "Binary": {
        const l = this.evalExpr(e.left, env);
        const r = this.evalExpr(e.right, env);
        switch (e.op) {
          case "+":
          case "-":
          case "*":
          case "/":
          case "%":
          case "**":
            return this.applyBinary(e.op, l, r, e.line);
          case "<":
          case ">":
          case "<=":
          case ">=": {
            this.assertNum(l, e.line, e.op);
            this.assertNum(r, e.line, e.op);
            switch (e.op) {
              case "<":
                return l < r;
              case ">":
                return l > r;
              case "<=":
                return l <= r;
              default:
                return l >= r;
            }
          }
          case "==":
            return l == r;
          case "===":
            return l === r;
          case "!=":
            return l != r;
          case "!==":
            return l !== r;
        }
        throw new RuntimeErrorX(`Unsupported operator '${e.op}'`, e.line);
      }

      case "Logical": {
        const l = this.evalExpr(e.left, env);
        if (e.op === "&&") {
          return l ? this.evalExpr(e.right, env) : l;
        }
        return l ? l : this.evalExpr(e.right, env);
      }

      case "Ternary":
        return this.evalExpr(e.test, env) ? this.evalExpr(e.cons, env) : this.evalExpr(e.alt, env);

      case "ArrayLit":
        return e.items.map((it) => this.evalExpr(it, env));

      case "Update": {
        if (e.target.kind === "Ident") {
          const cur = env.lookup(e.target.name).value;
          this.assertNum(cur, e.line, e.op);
          const next = e.op === "++" ? cur + 1 : cur - 1;
          env.assign(e.target.name, next);
          return e.prefix ? next : cur;
        }
        if (e.target.kind === "Member" && e.target.computed) {
          const obj = this.evalExpr(e.target.obj, env);
          const index = this.evalExpr(e.target.index!, env);
          if (!Array.isArray(obj)) throw new RuntimeErrorX("Cannot index a non-array value", e.line);
          const cur = obj[index as number];
          this.assertNum(cur, e.line, e.op);
          const next = e.op === "++" ? cur + 1 : cur - 1;
          obj[index as number] = next;
          return e.prefix ? next : cur;
        }
        throw new RuntimeErrorX("Invalid target for update", e.line);
      }

      case "Assign": {
        const value = this.evalExpr(e.value, env);
        this.performAssign(e, value, env);
        return value;
      }

      case "Member": {
        const obj = this.evalExpr(e.obj, env);
        if (e.computed) {
          const index = this.evalExpr(e.index!, env);
          if (Array.isArray(obj)) {
            if (typeof index !== "number" || !Number.isInteger(index) || index < 0) {
              throw new RuntimeErrorX("Array index must be a non-negative integer", e.line);
            }
            return obj[index];
          }
          if (typeof obj === "string") {
            if (typeof index !== "number") throw new RuntimeErrorX("String index must be a number", e.line);
            return obj[index];
          }
          throw new RuntimeErrorX(`${formatValue(obj)} cannot be indexed`, e.line);
        }
        // properties
        if (e.prop === "length") {
          if (Array.isArray(obj)) return obj.length;
          if (typeof obj === "string") return obj.length;
          throw new RuntimeErrorX(`${formatValue(obj)} has no length`, e.line);
        }
        throw new RuntimeErrorX(`Unknown property '.${e.prop}' on ${formatValue(obj)}`, e.line);
      }

      case "Call":
        return this.evalCall(e, env);
    }
  }

  evalCall(e: Extract<Expr, { kind: "Call" }>, env: Env): unknown {
    const callee = e.callee;

    // method calls: obj.method(...)
    if (callee.kind === "Member" && !callee.computed) {
      // Math.* namespace (not a real variable)
      if (callee.obj.kind === "Ident" && callee.obj.name === "Math") {
        const fn = MATH_FNS[callee.prop];
        if (!fn) throw new RuntimeErrorX(`Math.${callee.prop} is not supported`, e.line);
        const args = e.args.map((a) => {
          const v = this.evalExpr(a, env);
          this.assertNum(v, e.line, `Math.${callee.prop}`);
          return v;
        });
        return fn(...args);
      }

      const obj = this.evalExpr(callee.obj, env);

      // console.log nested in an expression
      if (callee.obj.kind === "Ident" && callee.obj.name === "console") {
        if (callee.prop === "log") {
          const args = e.args.map((a) => this.evalExpr(a, env));
          const text = args.map((a) => formatValue(a)).join(" ");
          this.tracer.out.push(text);
          return undefined;
        }
        throw new RuntimeErrorX(`console.${callee.prop} is not supported`, e.line);
      }

      // array methods
      if (Array.isArray(obj)) {
        const args = e.args.map((a) => this.evalExpr(a, env));
        switch (callee.prop) {
          case "push":
            obj.push(...args);
            return obj.length;
          case "pop":
            return obj.pop();
          case "indexOf":
            return obj.findIndex((x) => x === args[0]);
          case "includes":
            return obj.some((x) => x === args[0]);
          case "join":
            return obj.map((x) => formatValue(x).replace(/^"|"$/g, "")).join(typeof args[0] === "string" ? args[0] : ",");
          case "reverse": {
            const copy = [...obj].reverse();
            obj.length = 0;
            obj.push(...copy);
            return obj;
          }
          case "shift":
            return obj.shift();
          case "unshift":
            obj.unshift(...args);
            return obj.length;
          case "slice": {
            const start = typeof args[0] === "number" ? args[0] : 0;
            const end = typeof args[1] === "number" ? args[1] : obj.length;
            return obj.slice(start, end);
          }
          case "sort": {
            const copy = [...obj].sort((a, b) => {
              if (typeof a === "number" && typeof b === "number") return a - b;
              return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
            });
            obj.length = 0;
            obj.push(...copy);
            return obj;
          }
          default:
            throw new RuntimeErrorX(`Array method '.${callee.prop}()' is not supported`, e.line);
        }
      }

      // string methods
      if (typeof obj === "string") {
        const args = e.args.map((a) => this.evalExpr(a, env));
        switch (callee.prop) {
          case "toUpperCase":
            return obj.toUpperCase();
          case "toLowerCase":
            return obj.toLowerCase();
          case "includes":
            return obj.includes(String(args[0]));
          case "indexOf":
            return obj.indexOf(String(args[0]));
          case "charAt":
            return obj.charAt(args[0] as number);
          case "repeat":
            return obj.repeat(args[0] as number);
          default:
            throw new RuntimeErrorX(`String method '.${callee.prop}()' is not supported`, e.line);
        }
      }

      throw new RuntimeErrorX(`${formatValue(obj)} has no method '.${callee.prop}()'`, e.line);
    }

    // plain function call
    if (callee.kind === "Ident") {
      const fnVal = env.lookup(callee.name).value;
      if (!isFn(fnVal)) {
        throw new RuntimeErrorX(`'${callee.name}' is not a function`, e.line);
      }
      const args = e.args.map((a) => this.evalExpr(a, env));
      return this.callFunction(fnVal, args, e.line, this.ownerIndex.get(e) ?? this.nodeHint);
    }

    throw new RuntimeErrorX("Unsupported call expression", e.line);
  }

  // statement-level call exprs registered here so evalCall can find their flow node
  private ownerIndex = new Map<Expr, string>();

  callFunction(fn: FnValue, args: unknown[], line: number, callNodeId: string): unknown {
    if (this.depth >= MAX_CALL_DEPTH) {
      throw new RuntimeErrorX("Maximum call depth exceeded (possible infinite recursion)", line);
    }
    const { decl, closure, name } = fn;
    const paramList = args.map((a) => formatValue(a)).join(", ");
    if (callNodeId) {
      this.tracer.push(callNodeId, `call ${name}(${paramList})`, line);
    }

    const local = new Env(`fn ${name}()`, closure);
    decl.params.forEach((p, i) => {
      local.declare(p, i < args.length ? args[i] : undefined, false);
    });
    const prevEnv = this.tracer.curEnv;
    this.tracer.curEnv = local;

    // register this call in the call tree and on the call stack
    const callNode: CallNode = {
      id: this.calls.length,
      parentId: this.openCallIds.length > 0 ? this.openCallIds[this.openCallIds.length - 1] : null,
      fn: name,
      args: paramList,
      ret: null,
      enterStep: -1,
      exitStep: null,
    };
    this.calls.push(callNode);
    this.openCallIds.push(callNode.id);
    this.tracer.stack.push({ fn: name, args: paramList });

    this.depth++;
    const fnMeta = this.meta.get(decl);
    try {
      if (fnMeta?.fnStart) {
        this.tracer.push(fnMeta.fnStart, `enter ${name}(${paramList})`, decl.line);
        callNode.enterStep = this.tracer.steps.length - 1;
      }
      let result: unknown = undefined;
      try {
        this.execSeq(decl.body, local);
      } catch (err) {
        if (err instanceof ReturnSignal) {
          result = err.value;
        } else {
          throw err;
        }
      }
      if (fnMeta?.fnEnd) {
        this.tracer.push(fnMeta.fnEnd, `exit ${name} → ${formatValue(result)}`, decl.line);
        callNode.ret = formatValue(result);
        callNode.exitStep = this.tracer.steps.length - 1;
      }
      return result;
    } finally {
      this.depth--;
      this.tracer.stack.pop();
      this.openCallIds.pop();
      this.tracer.curEnv = prevEnv;
    }
  }
}

// Patch: allow ExprStmt-level calls to know their flow node when pushing call steps.
// We intercept execStmt for calls by passing meta.entry through ownerIndex.

export function traceProgram(program: { body: Stmt[] }, meta: FlowMeta): TraceResult {
  const interp = new Interpreter(meta);
  // register statement-level call exprs so evalCall can find their node id
  const register = (stmts: Stmt[]) => {
    for (const s of stmts) {
      if (s.kind === "ExprStmt" && s.expr.kind === "Call") {
        const m = meta.get(s);
        if (m) {
          (interp as unknown as { ownerIndex: Map<Expr, string> }).ownerIndex.set(s.expr, m.entry);
        }
      }
      if (s.kind === "If") {
        register(s.cons);
        if (s.alt) register(s.alt);
      } else if (s.kind === "While") {
        register(s.body);
      } else if (s.kind === "For") {
        register(s.body);
      } else if (s.kind === "FuncDecl") {
        register(s.body);
      }
    }
  };
  register(program.body);
  return interp.run(program);
}
