import { CallNode, Program, Stmt, Expr } from "@/lib/interpreter";

export interface ComplexityReport {
  /** Estimated time complexity, e.g. "O(n^2)", or null when unknown */
  estimate: string | null;
  /** Why we think so (the basis of the estimate) */
  basis: string;
  /** Maximum nesting depth of loops (0 = no loops) */
  maxLoopDepth: number;
  /** Description of recursion found, e.g. "2 self-calls per call" */
  recursion: string | null;
  /** Measured facts for the current input */
  measured: {
    steps: number;
    calls: number;
    maxCallDepth: number;
    uniqueLines: number;
  };
}

// --------------------------- AST walking ---------------------------------

function stmtsIncludeCall(stmts: Stmt[], fnName: string): number {
  let count = 0;
  const visitStmt = (s: Stmt) => {
    switch (s.kind) {
      case "While":
        count += exprIncludeCall(s.test, fnName);
        s.body.forEach(visitStmt);
        break;
      case "For":
        if (s.init) visitStmt(s.init);
        if (s.test) count += exprIncludeCall(s.test, fnName);
        if (s.update) count += exprIncludeCall(s.update, fnName);
        s.body.forEach(visitStmt);
        break;
      case "If":
        count += exprIncludeCall(s.test, fnName);
        s.cons.forEach(visitStmt);
        if (s.alt) s.alt.forEach(visitStmt);
        break;
      case "ExprStmt":
        count += exprIncludeCall(s.expr, fnName);
        break;
      case "VarDecl":
        for (const d of s.decls) {
          if (d.init) count += exprIncludeCall(d.init, fnName);
        }
        break;
      case "Return":
        if (s.value) count += exprIncludeCall(s.value, fnName);
        break;
      default:
        break;
    }
  };
  stmts.forEach(visitStmt);
  return count;
}

function exprIncludeCall(e: Expr, fnName: string): number {
  let count = 0;
  const visitExpr = (x: Expr) => {
    switch (x.kind) {
      case "Call":
        if (x.callee.kind === "Ident" && x.callee.name === fnName) count++;
        x.args.forEach(visitExpr);
        break;
      case "Unary":
        visitExpr(x.arg);
        break;
      case "Binary":
      case "Logical":
        visitExpr(x.left);
        visitExpr(x.right);
        break;
      case "Assign":
        visitExpr(x.target);
        visitExpr(x.value);
        break;
      case "Ternary":
        visitExpr(x.test);
        visitExpr(x.cons);
        visitExpr(x.alt);
        break;
      case "Member":
        visitExpr(x.obj);
        if (x.computed && x.index) visitExpr(x.index);
        break;
      case "ArrayLit":
        x.items.forEach(visitExpr);
        break;
      default:
        break;
    }
  };
  visitExpr(e);
  return count;
}

function maxLoopDepthOf(stmts: Stmt[]): number {
  let max = 0;
  const visit = (body: Stmt[], depth: number) => {
    for (const s of body) {
      if (s.kind === "While" || s.kind === "For" || s.kind === "DoWhile" || s.kind === "ForOf" || s.kind === "ForIn") {
        max = Math.max(max, depth + 1);
        visit(s.body, depth + 1);
      } else if (s.kind === "If") {
        visit(s.cons, depth);
        if (s.alt) visit(s.alt, depth);
      } else if (s.kind === "Block") {
        visit(s.body, depth);
      } else if (s.kind === "Switch") {
        for (const c of s.cases) visit(c.body, depth);
      } else if (s.kind === "Try") {
        visit(s.body, depth);
        if (s.catchBody) visit(s.catchBody, depth);
        if (s.finallyBody) visit(s.finallyBody, depth);
      } else if (s.kind === "FuncDecl") {
        visit(s.body, depth);
      } else if (s.kind === "ClassDecl") {
        if (s.ctor) visit(s.ctor.body, depth);
        for (const m of s.methods) visit(m.body, depth);
      }
    }
  };
  visit(stmts, 0);
  return max;
}

// --------------------------- text fallback --------------------------------
// For AI-simulated languages (Python / C++) we don't have a JS AST, so we do
// a lightweight structural scan: track brace or indentation nesting while
// looking for loop keywords.

function textMaxLoopDepth(code: string): number {
  const lines = code.split("\n");
  let max = 0;
  let braceDepth = 0; // for brace languages (js / c++)
  const pyLoopIndents: number[] = []; // indent levels of open python loops

  for (const raw of lines) {
    const line = raw.replace(/\/\/.*$/, "").replace(/#.*$/, "").trimEnd().trim();
    const indent = raw.length - raw.trimStart().length;
    // close python loops that are now out-dented
    while (pyLoopIndents.length > 0 && indent <= pyLoopIndents[pyLoopIndents.length - 1]) pyLoopIndents.pop();

    // a loop line starts with the for/while keyword (comment already stripped)
    if (/^(for|while)\b/.test(line)) {
      const depth = braceDepth + pyLoopIndents.length + 1;
      max = Math.max(max, depth);
      if (line.endsWith("{")) braceDepth++; // c-style loop opened its body
      else pyLoopIndents.push(indent); // python loop opened an indented body
      continue;
    }
    if (line.endsWith("{")) {
      braceDepth++;
    } else if (line === "}" || line === "};") {
      braceDepth = Math.max(0, braceDepth - 1);
    }
  }
  return max;
}

function textRecursionHint(code: string): string | null {
  const decls = [
    ...[...code.matchAll(/function\s+(\w+)\s*\(/g)].map((m) => m[1]),
    ...[...code.matchAll(/def\s+(\w+)\s*\(/g)].map((m) => m[1]),
    ...[...code.matchAll(/^\w+\s+(\w+)\s*\([^)]*\)\s*\{/gm)].map((m) => m[1]), // cpp: int main() / int factorial(int n)
  ];
  for (const fn of new Set(decls)) {
    if (["if", "for", "while", "switch", "return", "main"].includes(fn)) continue;
    // count self-calls excluding the declaration itself
    const callRe = new RegExp(`(?<![\\w.$])${fn}\\s*\\(`, "g");
    const declRe = new RegExp(`(?:function\\s+${fn}\\s*\\(|def\\s+${fn}\\s*\\()`);
    const callMatches = code.match(callRe)?.length ?? 0;
    const declMatch = declRe.test(code) ? 1 : 0;
    const selfCalls = Math.max(0, callMatches - declMatch);
    if (selfCalls > 0) return `${selfCalls} self-call${selfCalls === 1 ? "" : "s"} per path`;
  }
  return null;
}

// --------------------------- main entry -----------------------------------

function classify(maxLoopDepth: number, recursion: string | null): { estimate: string | null; basis: string } {
  if (recursion) {
    const multi = recursion.startsWith("2 ") || /2 self-calls|3 self-calls|4 self-calls/.test(recursion);
    if (multi) {
      return { estimate: "O(2^n)", basis: `recursive with branching (${recursion}) — each call spawns multiple sub-calls` };
    }
    return { estimate: "O(n)", basis: `single-path recursion (${recursion}) — one sub-call per level` };
  }
  switch (maxLoopDepth) {
    case 0:
      return { estimate: "O(1)", basis: "no loops or recursion detected" };
    case 1:
      return { estimate: "O(n)", basis: "a single loop over the input" };
    case 2:
      return { estimate: "O(n^2)", basis: "loops nested 2 levels deep" };
    case 3:
      return { estimate: "O(n^3)", basis: "loops nested 3 levels deep" };
    default:
      return { estimate: `O(n^${maxLoopDepth})`, basis: `loops nested ${maxLoopDepth} levels deep` };
  }
}

// --------------------------- ops / time estimation -------------------------

/** Extract the machine-readable key from an estimate string like "O(n^2)". */
export function complexityKey(estimate: string | null): string | null {
  if (!estimate) return null;
  const m = estimate.match(/^O\((.+)\)$/);
  return m ? m[1] : null;
}

/** Estimated elementary operations for a given input size n, per complexity class. */
export function opsForClass(cls: string, n: number): number {
  switch (cls) {
    case "1":
      return 1;
    case "log n":
      return Math.max(1, Math.log2(Math.max(n, 1)));
    case "n":
      return n;
    case "n log n":
      return n * Math.max(1, Math.log2(Math.max(n, 1)));
    case "n^2":
      return n * n;
    case "n^3":
      return n * n * n;
    default: {
      const pow = cls.match(/^n\^(\d+)$/);
      if (pow) return Math.pow(n, Number(pow[1]));
      const expo = cls.match(/^2\^n$/);
      if (expo) return Math.pow(2, n);
      return n;
    }
  }
}

/** Short human format for huge operation counts. */
export function formatOps(ops: number): string {
  if (!Number.isFinite(ops)) return "≈ ∞";
  if (ops < 1000) return Math.round(ops).toLocaleString();
  if (ops < 1e6) return `${(ops / 1e3).toFixed(1)}K`;
  if (ops < 1e9) return `${(ops / 1e6).toFixed(1)}M`;
  if (ops < 1e12) return `${(ops / 1e9).toFixed(1)}B`;
  if (ops < 1e15) return `${(ops / 1e12).toFixed(1)}T`;
  return ops.toExponential(1).replace("e+", "e");
}

/**
 * Format estimated wall-clock time for `ops` elementary operations,
 * assuming ~10M operations per second (a rough interpretive-language pace).
 */
export function formatTime(ops: number): string {
  if (!Number.isFinite(ops)) return "practically forever";
  const seconds = ops / 1e7;
  if (seconds < 1e-6) return "instant";
  if (seconds < 1e-3) return `${(seconds * 1e6).toFixed(0)} µs`;
  if (seconds < 1) return `${(seconds * 1e3).toFixed(1)} ms`;
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)} h`;
  const days = seconds / 86400;
  if (days < 365) return `${Math.round(days)} days`;
  const years = seconds / 3.156e7;
  if (years < 1e6) return `${years < 10 ? years.toFixed(1) : Math.round(years).toLocaleString()} years`;
  return `${years.toExponential(0).replace("e+", "e")} years`;
}

/** Color tier for an operations count: fast / moderate / slow / dangerous. */
export function opsTier(ops: number): "fast" | "ok" | "slow" | "danger" {
  if (ops < 1e4) return "fast";
  if (ops < 1e7) return "ok";
  if (ops < 1e9) return "slow";
  return "danger";
}

export function analyzeComplexity(
  code: string,
  program: Program | undefined,
  calls: CallNode[] | undefined,
  steps: { line: number }[] | undefined
): ComplexityReport {
  // --- structural analysis ---
  let maxLoopDepth = 0;
  let recursion: string | null = null;

  if (program) {
    maxLoopDepth = maxLoopDepthOf(program.body);
    for (const fn of program.body) {
      if (fn.kind === "FuncDecl") {
        const selfCalls = stmtsIncludeCall(fn.body, fn.name);
        if (selfCalls > 0) recursion = `${selfCalls} self-call${selfCalls === 1 ? "" : "s"} per path`;
      }
    }
  } else {
    maxLoopDepth = textMaxLoopDepth(code);
    recursion = textRecursionHint(code);
  }

  const { estimate, basis } = classify(maxLoopDepth, recursion);

  // --- measured profile ---
  const total = steps?.length ?? 0;
  let maxCallDepth = 0;
  if (calls && calls.length > 0) {
    const byId = new Map(calls.map((c) => [c.id, c]));
    for (const c of calls) {
      let d = 0;
      let cur: CallNode | undefined = c;
      while (cur && cur.parentId !== null) {
        cur = byId.get(cur.parentId);
        d++;
        if (d > 200) break;
      }
      maxCallDepth = Math.max(maxCallDepth, d);
    }
  }
  const uniqueLines = new Set((steps ?? []).map((s) => s.line).filter((l) => l > 0)).size;

  return {
    estimate,
    basis,
    maxLoopDepth,
    recursion,
    measured: {
      steps: total,
      calls: calls?.length ?? 0,
      maxCallDepth,
      uniqueLines,
    },
  };
}
