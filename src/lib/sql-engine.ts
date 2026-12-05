// ---------------------------------------------------------------------------
// Mini SQL engine: a teaching-oriented, in-browser database simulator.
//
// Parses a SQL script, executes each statement against an in-memory set of
// tables, and records a full snapshot of the database after every statement
// plus a description of exactly what changed — so the UI can step through
// the script like a debugger and animate rows being added, updated, removed.
//
// Supported (case-insensitive):
//   CREATE TABLE [IF NOT EXISTS] name (col TYPE [PRIMARY KEY] [NOT NULL], ...)
//   INSERT INTO name [(cols)] VALUES (...), (...)
//   SELECT cols|aggregates FROM name [WHERE ...] [ORDER BY col [ASC|DESC]] [LIMIT n]
//   UPDATE name SET col = val, ... [WHERE ...]
//   DELETE FROM name [WHERE ...]
//   DROP TABLE [IF EXISTS] name
// WHERE expressions: =, !=, <>, <, <=, >, >=, AND, OR, NOT, parentheses,
//   IN (...), IS [NOT] NULL, [NOT] LIKE '%pat', literals, column refs, NULL.
// SELECT aggregates: COUNT(*), COUNT(col), SUM, AVG, MIN, MAX.
// ---------------------------------------------------------------------------

import { CompileResult, ExecStep } from "@/lib/interpreter";

export type SqlValue = string | number | null;

export interface SqlTable {
  name: string;
  columns: string[];
  /** declared SQL type per column, if any (e.g. INT, TEXT) */
  types?: string[];
  rows: SqlValue[][];
}

/** One clause-level stage of how a statement processed the rows. */
export interface SqlPipelineStage {
  /** SQL clause this stage represents, e.g. FROM / WHERE / ORDER BY / LIMIT */
  clause: string;
  /** short human detail for the stage (condition text, sort key, ...) */
  detail: string;
  rowsIn: number;
  rowsOut: number;
}

/** What changed between the previous snapshot and this step's snapshot. */
export interface SqlChange {
  table: string;
  /** table was just created */
  newTable?: boolean;
  /** table was dropped (no longer present in the snapshot) */
  droppedTable?: boolean;
  /** indices of newly appended rows, relative to the current snapshot */
  added?: number[];
  /** indices of modified rows, relative to the current snapshot */
  updated?: number[];
  /** indices of deleted rows, relative to the PREVIOUS snapshot (ghost rows) */
  removed?: number[];
}

export type SqlKind = "create" | "insert" | "select" | "update" | "delete" | "drop";

export interface SqlStep {
  /** 1-based line the statement starts on */
  line: number;
  sql: string;
  kind: SqlKind;
  desc: string;
  target?: string;
  /** rows inserted/updated/deleted */
  affected?: number;
  resultColumns?: string[];
  resultRows?: SqlValue[][];
  /** clause-by-clause breakdown of how many rows flowed through each stage */
  pipeline?: SqlPipelineStage[];
  /** full database snapshot AFTER this statement */
  db: SqlTable[];
  change?: SqlChange;
  error?: string;
}

export interface SqlRunResult {
  steps: SqlStep[];
  /** fatal parse/runtime error that stopped the script */
  error?: { message: string; line: number };
}

class SqlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SqlError";
  }
}

// ----------------------------- tokenizer -----------------------------------

interface Tok {
  t: "word" | "num" | "str" | "punc" | "op";
  v: string;
}

const KEYWORDS = new Set([
  "SELECT", "FROM", "WHERE", "INSERT", "INTO", "VALUES", "CREATE", "TABLE", "UPDATE",
  "SET", "DELETE", "DROP", "AND", "OR", "NOT", "NULL", "IS", "IN", "LIKE", "ORDER",
  "BY", "ASC", "DESC", "LIMIT", "PRIMARY", "KEY", "IF", "EXISTS", "INT", "TEXT",
  "REAL", "INTEGER", "VARCHAR", "BOOLEAN", "TRUE", "FALSE", "AS",
]);

function tokenize(s: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === "'" || c === '"') {
      // string literal (or quoted identifier) with doubled-quote escape
      const quote = c;
      let j = i + 1;
      let val = "";
      let closed = false;
      while (j < s.length) {
        if (s[j] === quote) {
          if (s[j + 1] === quote) {
            val += quote;
            j += 2;
          } else {
            closed = true;
            break;
          }
        } else {
          val += s[j];
          j++;
        }
      }
      if (!closed) throw new SqlError(`Unclosed quote starting at "${s.slice(i, i + 20)}..."`);
      toks.push({ t: c === "'" ? "str" : "word", v: val });
      i = j + 1;
      continue;
    }
    if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(s[i + 1] ?? ""))) {
      let j = i;
      while (j < s.length && /[0-9.]/.test(s[j])) j++;
      toks.push({ t: "num", v: s.slice(i, j) });
      i = j;
      continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i;
      while (j < s.length && /[A-Za-z0-9_$]/.test(s[j])) j++;
      toks.push({ t: "word", v: s.slice(i, j) });
      i = j;
      continue;
    }
    const two = s.slice(i, i + 2);
    if (two === "<=" || two === ">=" || two === "<>" || two === "!=" || two === "==") {
      toks.push({ t: "op", v: two === "==" ? "=" : two });
      i += 2;
      continue;
    }
    if (c === "=" || c === "<" || c === ">") {
      toks.push({ t: "op", v: c });
      i++;
      continue;
    }
    if (c === "(" || c === ")" || c === "," || c === "*" || c === ".") {
      toks.push({ t: "punc", v: c });
      i++;
      continue;
    }
    throw new SqlError(`Unexpected character "${c}"`);
  }
  return toks;
}

// ----------------------------- parser --------------------------------------

class Parser {
  toks: Tok[];
  pos = 0;
  constructor(toks: Tok[]) {
    this.toks = toks;
  }
  peek(): Tok | undefined {
    return this.toks[this.pos];
  }
  next(): Tok {
    const t = this.toks[this.pos++];
    if (!t) throw new SqlError("Unexpected end of statement");
    return t;
  }
  isKw(...kws: string[]): boolean {
    const t = this.peek();
    return !!t && t.t === "word" && KEYWORDS.has(t.v.toUpperCase()) && kws.includes(t.v.toUpperCase());
  }
  eatKw(kw: string): boolean {
    if (this.isKw(kw)) {
      this.pos++;
      return true;
    }
    return false;
  }
  expectKw(kw: string) {
    if (!this.eatKw(kw)) {
      const t = this.peek();
      throw new SqlError(`Expected ${kw} but found ${t ? `"${t.v}"` : "end of statement"}`);
    }
  }
  isPunc(p: string): boolean {
    const t = this.peek();
    return !!t && t.t === "punc" && t.v === p;
  }
  eatPunc(p: string): boolean {
    if (this.isPunc(p)) {
      this.pos++;
      return true;
    }
    return false;
  }
  expectPunc(p: string) {
    if (!this.eatPunc(p)) {
      const t = this.peek();
      throw new SqlError(`Expected "${p}" but found ${t ? `"${t.v}"` : "end of statement"}`);
    }
  }
  expectIdent(): string {
    const t = this.peek();
    if (!t || t.t !== "word") throw new SqlError(`Expected a name, found ${t ? `"${t.v}"` : "end of statement"}`);
    this.pos++;
    return t.v;
  }
  expectEnd() {
    const t = this.peek();
    if (t) throw new SqlError(`Unexpected token "${t.v}" after the statement`);
  }
}

// --------------------------- WHERE expressions ------------------------------

type Operand = { col?: string; val?: SqlValue; bool?: boolean };
type Cmp = {
  type: "cmp" | "isnull" | "in" | "like";
  left: Operand;
  op?: string;
  right?: Operand;
  negated?: boolean;
  list?: SqlValue[];
  pattern?: string;
};
type Pred = { type: "and" | "or" | "not"; parts: Pred[] } | Cmp;

function parseOperand(p: Parser): Operand {
  const t = p.peek();
  if (!t) throw new SqlError("Expected a value in the condition");
  if (t.t === "num") {
    p.next();
    return { val: Number(t.v) };
  }
  if (t.t === "str") {
    p.next();
    return { val: t.v };
  }
  if (t.t === "word") {
    const up = t.v.toUpperCase();
    p.next();
    if (up === "NULL") return { val: null };
    if (up === "TRUE") return { bool: true };
    if (up === "FALSE") return { bool: false };
    // treat any other word as a column reference
    return { col: t.v };
  }
  throw new SqlError(`Unexpected token "${t.v}" in the condition`);
}

function parsePredicate(p: Parser): Pred {
  if (p.isKw("NOT")) {
    p.next();
    return { type: "not", parts: [parsePredicate(p)] };
  }
  if (p.isPunc("(")) {
    p.next();
    const inner = parseOr(p);
    p.expectPunc(")");
    return inner;
  }
  const left = parseOperand(p);
  // IS [NOT] NULL
  if (p.isKw("IS")) {
    p.next();
    const negated = p.eatKw("NOT");
    p.expectKw("NULL");
    return { type: "isnull", left, negated };
  }
  // [NOT] IN (list)
  if (p.isKw("IN") || p.isKw("NOT")) {
    // careful: bare NOT handled above; here it must be followed by IN/LIKE
    const save = p.pos;
    const negated = p.eatKw("NOT");
    if (p.isKw("IN")) {
      p.next();
      p.expectPunc("(");
      const list: SqlValue[] = [];
      for (;;) {
        const v = parseOperand(p);
        list.push(v.col !== undefined ? null : (v.val ?? null));
        if (v.col !== undefined) throw new SqlError("IN (...) supports literal values only");
        if (!p.eatPunc(",")) break;
      }
      p.expectPunc(")");
      return { type: "in", left, negated, list };
    }
    if (negated && p.isKw("LIKE")) {
      p.next();
      const pat = p.next();
      if (pat.t !== "str") throw new SqlError("LIKE needs a pattern string like '%abc%'");
      return { type: "like", left, negated, pattern: pat.v };
    }
    p.pos = save;
  }
  if (p.isKw("LIKE")) {
    p.next();
    const pat = p.next();
    if (pat.t !== "str") throw new SqlError("LIKE needs a pattern string like '%abc%'");
    return { type: "like", left, pattern: pat.v };
  }
  // comparison operator
  const t = p.peek();
  if (t && t.t === "op") {
    p.next();
    const right = parseOperand(p);
    return { type: "cmp", left, op: t.v, right };
  }
  // bare operand: truthiness (non-null / true)
  return { type: "cmp", left, op: "truthy" };
}

function parseAnd(p: Parser): Pred {
  const parts = [parsePredicate(p)];
  while (p.isKw("AND")) {
    p.next();
    parts.push(parsePredicate(p));
  }
  return parts.length === 1 ? parts[0] : { type: "and", parts };
}

function parseOr(p: Parser): Pred {
  const parts = [parseAnd(p)];
  while (p.isKw("OR")) {
    p.next();
    parts.push(parseAnd(p));
  }
  return parts.length === 1 ? parts[0] : { type: "or", parts };
}

// ----------------------------- evaluation -----------------------------------

function resolveOperand(op: Operand, columns: string[], row: SqlValue[]): SqlValue | boolean {
  if (op.col !== undefined) {
    const idx = columns.findIndex((c) => c.toLowerCase() === op.col!.toLowerCase());
    if (idx < 0) throw new SqlError(`Unknown column "${op.col}"`);
    return row[idx] ?? null;
  }
  if (op.bool !== undefined) return op.bool;
  return op.val ?? null;
}

function likeToRegex(pattern: string): RegExp {
  const esc = pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".");
  return new RegExp(`^${esc}$`, "i");
}

function numbersEq(a: SqlValue, b: SqlValue): boolean {
  if (typeof a === "number" || typeof b === "number") {
    const na = Number(a);
    const nb = Number(b);
    if (!Number.isNaN(na) && !Number.isNaN(nb)) return na === nb;
  }
  return String(a) === String(b);
}

function evalPred(pred: Pred, columns: string[], row: SqlValue[]): boolean {
  if (pred.type === "and") return pred.parts.every((q) => evalPred(q, columns, row));
  if (pred.type === "or") return pred.parts.some((q) => evalPred(q, columns, row));
  if (pred.type === "not") return !evalPred(pred.parts[0], columns, row);

  const left = resolveOperand(pred.left, columns, row);
  switch (pred.type) {
    case "isnull": {
      const isNull = left === null;
      return pred.negated ? !isNull : isNull;
    }
    case "in": {
      if (left === null) return false;
      const found = pred.list!.some((v) => numbersEq(left, v));
      return pred.negated ? !found : found;
    }
    case "like": {
      if (typeof left !== "string" && left !== null) {
        return pred.negated ? !likeToRegex(pred.pattern!).test(String(left)) : likeToRegex(pred.pattern!).test(String(left));
      }
      if (left === null) return false;
      const m = likeToRegex(pred.pattern!).test(left);
      return pred.negated ? !m : m;
    }
    case "cmp": {
      if (pred.op === "truthy") return left !== null && left !== false && left !== 0;
      const right = resolveOperand(pred.right!, columns, row);
      if (left === null || right === null) return false; // SQL NULL semantics
      switch (pred.op) {
        case "=":
          return numbersEq(left, right);
        case "!=":
          return !numbersEq(left, right);
        case "<":
        case ">":
        case "<=":
        case ">=": {
          // numeric comparison when both numeric-ish, else string
          const na = Number(left);
          const nb = Number(right);
          if (!Number.isNaN(na) && !Number.isNaN(nb)) {
            if (pred.op === "<") return na < nb;
            if (pred.op === ">") return na > nb;
            if (pred.op === "<=") return na <= nb;
            return na >= nb;
          }
          const sa = String(left);
          const sb = String(right);
          if (pred.op === "<") return sa < sb;
          if (pred.op === ">") return sa > sb;
          if (pred.op === "<=") return sa <= sb;
          return sa >= sb;
        }
        default:
          throw new SqlError(`Unsupported operator "${pred.op}"`);
      }
    }
  }
}

// --------------------------- script splitting -------------------------------

function splitStatements(src: string): { text: string; line: number }[] {
  const out: { text: string; line: number }[] = [];
  let cur = "";
  let startLine = 1;
  let line = 1;
  let inStr: string | null = null;
  let inLineComment = false;
  let inBlock = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    const n = src[i + 1] ?? "";
    if (c === "\n") line++;
    if (inLineComment) {
      if (c === "\n") inLineComment = false;
      else continue;
    }
    if (inBlock) {
      if (c === "*" && n === "/") {
        inBlock = false;
        i++;
      } else if (c === "\n") {
        cur += c;
      }
      continue;
    }
    if (inStr) {
      cur += c;
      if (c === inStr) inStr = null;
      continue;
    }
    if (c === "-" && n === "-") {
      inLineComment = true;
      i++;
      continue;
    }
    if (c === "/" && n === "*") {
      inBlock = true;
      i++;
      continue;
    }
    if (c === "'" || c === '"') {
      inStr = c;
      cur += c;
      continue;
    }
    if (cur.trim() === "" && c.trim() !== "" && startLine !== line) startLine = line;
    if (c === ";") {
      if (cur.trim()) out.push({ text: cur.trim(), line: startLine });
      cur = "";
      startLine = line;
      continue;
    }
    cur += c;
  }
  if (cur.trim()) out.push({ text: cur.trim(), line: startLine });
  return out;
}

// --------------------------- statement executors ----------------------------

const AGG_FUNCS = new Set(["COUNT", "SUM", "AVG", "MIN", "MAX"]);

function snapshot(db: SqlTable[]): SqlTable[] {
  return db.map((t) => ({
    name: t.name,
    columns: [...t.columns],
    types: t.types ? [...t.types] : undefined,
    rows: t.rows.map((r) => [...r]),
  }));
}

/** Extract the raw text of a clause (e.g. the WHERE condition) for display. */
function clauseText(sql: string, keyword: string, stopKeywords: string[]): string {
  const lower = sql.toLowerCase();
  const start = lower.indexOf(keyword.toLowerCase());
  if (start < 0) return "";
  let end = sql.length;
  for (const stop of stopKeywords) {
    const si = lower.indexOf(stop.toLowerCase(), start + keyword.length);
    if (si >= 0 && si < end) end = si;
  }
  return sql.slice(start + keyword.length, end).trim().replace(/;$/, "");
}

function findTable(db: SqlTable[], name: string, p: Parser): SqlTable {
  const t = db.find((x) => x.name.toLowerCase() === name.toLowerCase());
  if (!t) throw new SqlError(`Table "${name}" does not exist`);
  void p;
  return t;
}

function parseCreate(p: Parser, db: SqlTable[], line: number, text: string): SqlStep {
  p.expectKw("TABLE");
  const ifNotExists = p.isKw("IF") && (() => (p.next(), p.expectKw("NOT"), p.expectKw("EXISTS"), true))();
  const name = p.expectIdent();
  p.expectPunc("(");
  const columns: string[] = [];
  const types: string[] = [];
  for (;;) {
    const col = p.expectIdent();
    // optional type keyword(s)
    let type = "";
    while (p.peek() && p.peek()!.t === "word" && !p.isPunc(",") && !p.isPunc(")")) {
      const w = p.peek()!.v.toUpperCase();
      if (KEYWORDS.has(w) && w !== "PRIMARY" && w !== "NOT" && w !== "KEY" && !AGG_FUNCS.has(w)) {
        p.next();
        type = type ? `${type} ${w}` : w;
      } else break;
    }
    while (p.eatKw("PRIMARY")) p.expectKw("KEY"); // ignore constraints, accept syntax
    while (p.eatKw("NOT")) p.expectKw("NULL");
    columns.push(col);
    types.push(type || "TEXT");
    if (!p.eatPunc(",")) break;
  }
  p.expectPunc(")");
  p.expectEnd();

  if (!ifNotExists && db.some((t) => t.name.toLowerCase() === name.toLowerCase())) {
    throw new SqlError(`Table "${name}" already exists`);
  }
  db.push({ name, columns, types, rows: [] });
  return {
    line,
    sql: text,
    kind: "create",
    target: name,
    desc: `Created table ${name} with columns (${columns.join(", ")})`,
    pipeline: [{ clause: "CREATE", detail: `${columns.length} columns`, rowsIn: 0, rowsOut: 0 }],
    db: snapshot(db),
    change: { table: name, newTable: true },
  };
}

function parseInsert(p: Parser, db: SqlTable[], line: number, text: string): SqlStep {
  p.expectKw("INTO");
  const name = p.expectIdent();
  const table = findTable(db, name, p);
  let colIdxs: number[] | null = null;
  if (p.eatPunc("(")) {
    colIdxs = [];
    for (;;) {
      const col = p.expectIdent();
      const idx = table.columns.findIndex((c) => c.toLowerCase() === col.toLowerCase());
      if (idx < 0) throw new SqlError(`Table "${name}" has no column "${col}"`);
      colIdxs.push(idx);
      if (!p.eatPunc(",")) break;
    }
    p.expectPunc(")");
  }
  p.expectKw("VALUES");
  const inserted: number[] = [];
  for (;;) {
    p.expectPunc("(");
    const vals: SqlValue[] = [];
    for (;;) {
      const t = p.next();
      if (t.t === "num") vals.push(Number(t.v));
      else if (t.t === "str") vals.push(t.v);
      else if (t.t === "word") {
        const up = t.v.toUpperCase();
        if (up === "NULL") vals.push(null);
        else if (up === "TRUE") vals.push(1);
        else if (up === "FALSE") vals.push(0);
        else throw new SqlError(`Use a literal value, not "${t.v}", inside VALUES`);
      } else throw new SqlError(`Unexpected token "${t.v}" inside VALUES`);
      if (!p.eatPunc(",")) break;
    }
    p.expectPunc(")");
    const target = table.columns.map(() => null);
    if (colIdxs) {
      if (colIdxs.length !== vals.length) {
        throw new SqlError(`${vals.length} values do not match ${colIdxs.length} columns`);
      }
      colIdxs.forEach((idx, k) => (target[idx] = vals[k]));
    } else {
      if (vals.length !== table.columns.length) {
        throw new SqlError(`${vals.length} values do not match ${table.columns.length} columns of ${name}`);
      }
      for (let k = 0; k < vals.length; k++) target[k] = vals[k];
    }
    table.rows.push(target);
    inserted.push(table.rows.length - 1);
    if (!p.eatPunc(",")) break;
  }
  p.expectEnd();
  const pipeline: SqlPipelineStage[] = [
    {
      clause: "INSERT",
      detail: `${inserted.length} row${inserted.length === 1 ? "" : "s"} appended`,
      rowsIn: table.rows.length - inserted.length,
      rowsOut: table.rows.length,
    },
  ];
  return {
    line,
    sql: text,
    kind: "insert",
    target: name,
    affected: inserted.length,
    desc: `Inserted ${inserted.length} row${inserted.length === 1 ? "" : "s"} into ${name}`,
    pipeline,
    db: snapshot(db),
    change: { table: name, added: inserted },
  };
}

interface SelectItem {
  col?: string;
  agg?: string;
  aggArg?: string; // "*" or column name
  alias?: string;
}

function parseSelect(p: Parser, db: SqlTable[], line: number, text: string): SqlStep {
  // column spec
  const items: SelectItem[] = [];
  let star = false;
  if (p.eatPunc("*")) {
    star = true;
  } else {
    for (;;) {
      const t = p.peek();
      if (!t) throw new SqlError("Unexpected end of SELECT");
      if (t.t === "word" && AGG_FUNCS.has(t.v.toUpperCase())) {
        const agg = t.v.toUpperCase();
        p.next();
        p.expectPunc("(");
        let arg = "*";
        if (!p.eatPunc("*")) arg = p.expectIdent();
        p.expectPunc(")");
        let alias: string | undefined;
        if (p.eatKw("AS")) alias = p.expectIdent();
        items.push({ agg, aggArg: arg, alias: alias ?? `${agg.toLowerCase()}(${arg})` });
      } else {
        const col = p.expectIdent();
        let alias: string | undefined;
        if (p.eatKw("AS")) alias = p.expectIdent();
        items.push({ col, alias: alias ?? col });
      }
      if (!p.eatPunc(",")) break;
    }
  }
  p.expectKw("FROM");
  const name = p.expectIdent();
  const table = findTable(db, name, p);

  let pred: Pred | null = null;
  if (p.eatKw("WHERE")) pred = parseOr(p);

  // ORDER BY col [ASC|DESC]
  let orderCol: string | null = null;
  let orderDesc = false;
  if (p.eatKw("ORDER")) {
    p.expectKw("BY");
    orderCol = p.expectIdent();
    if (p.eatKw("DESC")) orderDesc = true;
    else p.eatKw("ASC");
  }
  let limit: number | null = null;
  if (p.eatKw("LIMIT")) {
    const t = p.next();
    if (t.t !== "num") throw new SqlError("LIMIT expects a number");
    limit = Number(t.v);
  }
  p.expectEnd();

  const hasAgg = items.some((it) => it.agg);
  // WHERE filter
  let matched: { idx: number; row: SqlValue[] }[] = [];
  table.rows.forEach((row, idx) => {
    if (!pred || evalPred(pred, table.columns, row)) matched.push({ idx, row });
  });

  let resultColumns: string[];
  let resultRows: SqlValue[][];

  if (hasAgg) {
    resultColumns = items.map((it) => it.alias ?? it.agg!);
    resultRows = [
      items.map((it) => {
        const vals = matched.map((m) => {
          if (it.aggArg === "*") return null;
          const ci = table.columns.findIndex((c) => c.toLowerCase() === it.aggArg!.toLowerCase());
          if (ci < 0) throw new SqlError(`Unknown column "${it.aggArg}"`);
          return m.row[ci] ?? null;
        });
        const nums = vals.filter((v): v is number => typeof v === "number");
        switch (it.agg) {
          case "COUNT":
            return it.aggArg === "*" ? matched.length : vals.filter((v) => v !== null).length;
          case "SUM":
            return nums.length ? nums.reduce((a, b) => a + b, 0) : 0;
          case "AVG":
            return nums.length ? Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100 : null;
          case "MIN":
            return nums.length ? Math.min(...nums) : null;
          case "MAX":
            return nums.length ? Math.max(...nums) : null;
          default:
            return null;
        }
      }),
    ];
  } else {
    const colIdxs = star
      ? table.columns.map((_, i) => i)
      : items.map((it) => {
          const ci = table.columns.findIndex((c) => c.toLowerCase() === (it.col ?? "").toLowerCase());
          if (ci < 0) throw new SqlError(`Unknown column "${it.col}"`);
          return ci;
        });
    // ORDER BY sorts on the SOURCE column so you may order by a column that
    // is not part of the projection (SELECT name ... ORDER BY id works)
    if (orderCol) {
      const ci = table.columns.findIndex((c) => c.toLowerCase() === orderCol!.toLowerCase());
      if (ci < 0) throw new SqlError(`Unknown column "${orderCol}"`);
      matched.sort((a, b) => {
        const av = a.row[ci] ?? null;
        const bv = b.row[ci] ?? null;
        if (av === null) return 1;
        if (bv === null) return -1;
        const na = Number(av);
        const nb = Number(bv);
        const cmp =
          !Number.isNaN(na) && !Number.isNaN(nb) ? na - nb : String(av).localeCompare(String(bv));
        return orderDesc ? -cmp : cmp;
      });
    }
    resultColumns = star ? table.columns : items.map((it) => it.alias ?? it.col!);
    resultRows = matched.map((m) => colIdxs.map((cidx) => m.row[cidx] ?? null));
    if (limit !== null) resultRows = resultRows.slice(0, limit);
  }

  // clause-by-clause pipeline for the UI (how rows flow through the query)
  const pipeline: SqlPipelineStage[] = [
    { clause: "FROM", detail: name, rowsIn: table.rows.length, rowsOut: table.rows.length },
  ];
  if (pred) {
    pipeline.push({
      clause: "WHERE",
      detail: clauseText(text, "WHERE", ["ORDER BY", "LIMIT"]) || "condition",
      rowsIn: table.rows.length,
      rowsOut: matched.length,
    });
  }
  if (hasAgg) {
    pipeline.push({
      clause: "AGGREGATE",
      detail: items.map((it) => it.alias ?? it.agg!).join(", "),
      rowsIn: matched.length,
      rowsOut: resultRows.length,
    });
  } else {
    if (orderCol) {
      pipeline.push({
        clause: "ORDER BY",
        detail: `${orderCol} ${orderDesc ? "DESC" : "ASC"}`,
        rowsIn: matched.length,
        rowsOut: matched.length,
      });
    }
    if (limit !== null) {
      pipeline.push({
        clause: "LIMIT",
        detail: String(limit),
        rowsIn: matched.length,
        rowsOut: resultRows.length,
      });
    }
    pipeline.push({
      clause: "SELECT",
      detail: star ? "*" : items.map((it) => it.alias ?? it.col!).join(", "),
      rowsIn: resultRows.length,
      rowsOut: resultRows.length,
    });
  }

  const whereNote = pred ? " matching the WHERE condition" : "";
  return {
    line,
    sql: text,
    kind: "select",
    target: name,
    affected: resultRows.length,
    desc: `SELECT returned ${resultRows.length} row${resultRows.length === 1 ? "" : "s"} from ${name}${whereNote}`,
    resultColumns,
    resultRows,
    pipeline,
    db: snapshot(db),
  };
}

function parseUpdate(p: Parser, db: SqlTable[], line: number, text: string): SqlStep {
  const name = p.expectIdent();
  const table = findTable(db, name, p);
  p.expectKw("SET");
  const sets: { col: string; val: SqlValue }[] = [];
  for (;;) {
    const col = p.expectIdent();
    const eq = p.next();
    if (!(eq.t === "op" && eq.v === "=")) {
      throw new SqlError(`Expected "=" after "${col}" in SET`);
    }
    const t = p.next();
    let val: SqlValue;
    if (t.t === "num") val = Number(t.v);
    else if (t.t === "str") val = t.v;
    else if (t.t === "word") {
      const up = t.v.toUpperCase();
      if (up === "NULL") val = null;
      else if (up === "TRUE") val = 1;
      else if (up === "FALSE") val = 0;
      else throw new SqlError(`SET needs a literal value, not "${t.v}"`);
    } else throw new SqlError(`Unexpected token "${t.v}" in SET`);
    sets.push({ col, val });
    if (!p.eatPunc(",")) break;
  }
  let pred: Pred | null = null;
  if (p.eatKw("WHERE")) pred = parseOr(p);
  p.expectEnd();

  const updated: number[] = [];
  table.rows.forEach((row, idx) => {
    if (pred && !evalPred(pred, table.columns, row)) return;
    for (const s of sets) {
      const ci = table.columns.findIndex((c) => c.toLowerCase() === s.col.toLowerCase());
      if (ci < 0) throw new SqlError(`Table "${name}" has no column "${s.col}"`);
      row[ci] = s.val;
    }
    updated.push(idx);
  });
  const fmtVal = (v: SqlValue) => (typeof v === "string" ? `'${v}'` : v === null ? "NULL" : String(v));
  const pipeline: SqlPipelineStage[] = [
    { clause: "SCAN", detail: name, rowsIn: table.rows.length, rowsOut: table.rows.length },
  ];
  if (pred) {
    pipeline.push({
      clause: "WHERE",
      detail: clauseText(text, "WHERE", []) || "condition",
      rowsIn: table.rows.length,
      rowsOut: updated.length,
    });
  }
  pipeline.push({
    clause: "SET",
    detail: sets.map((s) => `${s.col} = ${fmtVal(s.val)}`).join(", "),
    rowsIn: updated.length,
    rowsOut: updated.length,
  });

  return {
    line,
    sql: text,
    kind: "update",
    target: name,
    affected: updated.length,
    desc: `Updated ${updated.length} row${updated.length === 1 ? "" : "s"} in ${name}`,
    pipeline,
    db: snapshot(db),
    change: { table: name, updated },
  };
}

function parseDelete(p: Parser, db: SqlTable[], line: number, text: string): SqlStep {
  p.expectKw("FROM");
  const name = p.expectIdent();
  const table = findTable(db, name, p);
  let pred: Pred | null = null;
  if (p.eatKw("WHERE")) pred = parseOr(p);
  p.expectEnd();

  const removed: number[] = [];
  const kept: SqlValue[][] = [];
  table.rows.forEach((row, idx) => {
    if (!pred || evalPred(pred, table.columns, row)) removed.push(idx);
    else kept.push(row);
  });
  table.rows = kept;
  const scanned = removed.length + kept.length;
  const pipeline: SqlPipelineStage[] = [
    { clause: "SCAN", detail: name, rowsIn: scanned, rowsOut: scanned },
  ];
  if (pred) {
    pipeline.push({
      clause: "WHERE",
      detail: clauseText(text, "WHERE", []) || "condition",
      rowsIn: scanned,
      rowsOut: removed.length,
    });
  }
  pipeline.push({
    clause: "DELETE",
    detail: `${removed.length} row${removed.length === 1 ? "" : "s"} removed`,
    rowsIn: removed.length,
    rowsOut: kept.length,
  });

  return {
    line,
    sql: text,
    kind: "delete",
    target: name,
    affected: removed.length,
    desc: `Deleted ${removed.length} row${removed.length === 1 ? "" : "s"} from ${name}`,
    pipeline,
    db: snapshot(db),
    change: { table: name, removed },
  };
}

function parseDrop(p: Parser, db: SqlTable[], line: number, text: string): SqlStep {
  const ifExists = p.isKw("IF") && (() => (p.next(), p.expectKw("EXISTS"), true))();
  const name = p.expectIdent();
  p.expectEnd();
  const idx = db.findIndex((t) => t.name.toLowerCase() === name.toLowerCase());
  if (idx < 0) {
    if (ifExists) {
      return {
        line,
        sql: text,
        kind: "drop",
        target: name,
        desc: `Table ${name} did not exist (IF EXISTS)`,
        db: snapshot(db),
      };
    }
    throw new SqlError(`Table "${name}" does not exist`);
  }
  const rowCount = db[idx].rows.length;
  db.splice(idx, 1);
  return {
    line,
    sql: text,
    kind: "drop",
    target: name,
    desc: `Dropped table ${name}`,
    pipeline: [{
      clause: "DROP",
      detail: `${rowCount} row${rowCount === 1 ? "" : "s"} discarded`,
      rowsIn: rowCount,
      rowsOut: 0,
    }],
    db: snapshot(db),
    change: { table: name, droppedTable: true },
  };
}

// ------------------------------ entry point ---------------------------------

function execStatement(text: string, line: number, db: SqlTable[]): SqlStep {
  const p = new Parser(tokenize(text));
  const first = p.peek();
  if (!first || first.t !== "word") throw new SqlError("Empty or unreadable statement");
  const kw = first.v.toUpperCase();
  p.next();
  switch (kw) {
    case "CREATE":
      return parseCreate(p, db, line, text);
    case "INSERT":
      return parseInsert(p, db, line, text);
    case "SELECT":
      return parseSelect(p, db, line, text);
    case "UPDATE":
      return parseUpdate(p, db, line, text);
    case "DELETE":
      return parseDelete(p, db, line, text);
    case "DROP":
      return parseDrop(p, db, line, text);
    default:
      throw new SqlError(`Unsupported statement "${kw}" — try CREATE TABLE, INSERT, SELECT, UPDATE, DELETE or DROP`);
  }
}

export function runSqlScript(src: string): SqlRunResult {
  const stmts = splitStatements(src);
  const db: SqlTable[] = [];
  const steps: SqlStep[] = [];
  for (const st of stmts) {
    try {
      steps.push(execStatement(st.text, st.line, db));
    } catch (e) {
      const message = e instanceof SqlError ? e.message : `Could not run the statement: ${String(e)}`;
      return {
        steps,
        error: { message, line: st.line },
      };
    }
  }
  return { steps };
}

// --------------------------- CompileResult bridge ---------------------------

function fmtCell(v: SqlValue): string {
  if (v === null) return "NULL";
  return String(v);
}

function stepOutputText(s: SqlStep): string | undefined {
  if (s.resultRows) {
    const cols = s.resultColumns ?? [];
    const lines = [cols.join(" | "), "-".repeat(Math.max(cols.join(" | ").length, 8))];
    for (const r of s.resultRows.slice(0, 25)) lines.push(r.map(fmtCell).join(" | "));
    if (s.resultRows.length > 25) lines.push(`... ${s.resultRows.length - 25} more rows`);
    return lines.join("\n");
  }
  if (s.kind === "create") return `table ${s.target} created`;
  if (s.kind === "drop") return `table ${s.target} dropped`;
  if (s.affected !== undefined) return `${s.affected} row${s.affected === 1 ? "" : "s"} affected`;
  return undefined;
}

/** Run a SQL script and shape the result as a generic CompileResult so the
 *  existing playback engine (timeline, breakpoints, predict mode, narration)
 *  works unchanged. */
export function sqlToCompileResult(src: string): { result: CompileResult; run: SqlRunResult } {
  const run = runSqlScript(src);
  const steps: ExecStep[] = run.steps.map((s, i) => ({
    nodeId: `sql-${i}`,
    desc: s.error ?? s.desc,
    line: s.line,
    vars: s.db.map((t) => ({ name: t.name, value: `${t.rows.length} rows`, scope: "table" })),
    output: stepOutputText(s),
    error: s.error,
  }));
  return {
    run,
    result: {
      steps,
      parseError: run.error ? { message: run.error.message, line: run.error.line } : undefined,
    },
  };
}
