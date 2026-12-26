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
//   SELECT [DISTINCT] cols|aggregates FROM name [WHERE ...] [GROUP BY cols]
//     [HAVING <agg predicate>] [ORDER BY col [ASC|DESC]] [LIMIT n]
//   UPDATE name SET col = val, ... [WHERE ...]
//   DELETE FROM name [WHERE ...]
//   DROP TABLE [IF EXISTS] name
// WHERE expressions: =, !=, <>, <, <=, >, >=, AND, OR, NOT, parentheses,
//   IN (...), IS [NOT] NULL, [NOT] LIKE '%pat', literals, column refs, NULL.
// SELECT aggregates: COUNT(*), COUNT(col), SUM, AVG, MIN, MAX — usable with
//   GROUP BY; non-grouped plain columns raise a teaching error. HAVING may
//   reference aggregates (e.g. HAVING COUNT(*) > 2) and group columns.
// SELECT ... FROM a [INNER|LEFT [OUTER]|RIGHT [OUTER]] JOIN b ON <condition>
//   [WHERE ...] [GROUP BY ...] [HAVING ...] [ORDER BY ...] [LIMIT n] — records
//   a join-flow breakdown for the UI.
// CREATE TABLE columns may carry [PRIMARY KEY] [NOT NULL] [UNIQUE] [DEFAULT v]
//   and [REFERENCES other [(col)]] — the schema (PK/FK) is surfaced to the UI.
//   PRIMARY KEY and UNIQUE constraints are enforced on INSERT with teaching
//   error messages so learners see constraint violations happen live.
// ---------------------------------------------------------------------------

import { CompileResult, ExecStep } from "@/lib/interpreter";

export type SqlValue = string | number | null;

export interface SqlTable {
  name: string;
  columns: string[];
  /** declared SQL type per column, if any (e.g. INT, TEXT) */
  types?: string[];
  rows: SqlValue[][];
  /** columns tagged PRIMARY KEY in the DDL */
  pk?: string[];
  /** columns tagged UNIQUE in the DDL (enforced on INSERT) */
  uniques?: string[];
  /** foreign keys declared with REFERENCES in the DDL */
  fks?: SqlForeignKey[];
}

export interface SqlForeignKey {
  col: string;
  refTable: string;
  refCol?: string;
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

export type SqlKind =
  | "create"
  | "insert"
  | "select"
  | "update"
  | "delete"
  | "drop"
  | "begin"
  | "commit"
  | "rollback";

/** Transaction bookkeeping carried on BEGIN / COMMIT / ROLLBACK steps. */
export interface SqlTxnInfo {
  action: "begin" | "commit" | "rollback";
  /** number of statements between BEGIN and COMMIT/ROLLBACK */
  staged: number;
}

/** Row-matching breakdown for a SELECT that used a JOIN. */
export interface SqlJoinInfo {
  type: "inner" | "left" | "right";
  leftTable: string;
  rightTable: string;
  /** raw ON condition text */
  on: string;
  leftRows: number;
  rightRows: number;
  /** combined rows emitted by the join (before WHERE) */
  pairs: number;
  /** left rows with at least one match */
  matchedLeft: number;
  /** left rows with no match */
  unmatchedLeft: number;
  /** NULL-padded rows added by a LEFT JOIN */
  nullPadded: number;
  /** match count per left row (aligned with the left table row order) */
  leftMatchCounts: number[];
  /** match count per right row — present for RIGHT JOINs */
  rightMatchCounts?: number[];
}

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
  /** present when the statement executed a JOIN */
  join?: SqlJoinInfo;
  /** full database snapshot AFTER this statement */
  db: SqlTable[];
  change?: SqlChange;
  /** present on BEGIN / COMMIT / ROLLBACK statements */
  txn?: SqlTxnInfo;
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
  /** double-quoted token — commonly a beginner's string literal, though
   *  standard SQL uses double quotes for identifiers */
  q?: boolean;
}

const KEYWORDS = new Set([
  "BEGIN", "COMMIT", "ROLLBACK", "TRANSACTION", "WORK",
  "SELECT", "FROM", "WHERE", "INSERT", "INTO", "VALUES", "CREATE", "TABLE", "UPDATE",
  "SET", "DELETE", "DROP", "AND", "OR", "NOT", "NULL", "IS", "IN", "LIKE", "ORDER",
  "BY", "ASC", "DESC", "LIMIT", "PRIMARY", "KEY", "IF", "EXISTS", "INT", "TEXT",
  "DISTINCT", "GROUP", "HAVING",
  "REAL", "INTEGER", "VARCHAR", "BOOLEAN", "TRUE", "FALSE", "AS",
  // joins
  "JOIN", "INNER", "LEFT", "RIGHT", "OUTER", "ON", "CROSS",
  // schema / constraints
  "REFERENCES", "FOREIGN", "UNIQUE", "CHECK", "CONSTRAINT", "DEFAULT", "CASCADE",
  "AUTOINCREMENT", "AUTO_INCREMENT",
  // extra common types
  "DOUBLE", "FLOAT", "DECIMAL", "NUMERIC", "BIGINT", "SMALLINT", "CHAR", "SERIAL",
  "TIMESTAMP", "DATETIME", "DATE", "TIME", "JSON", "BLOB", "UUID",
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
      const tok: Tok = { t: c === "'" ? "str" : "word", v: val };
      if (c === '"') tok.q = true;
      toks.push(tok);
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

type Operand = {
  col?: string;
  val?: SqlValue;
  bool?: boolean;
  /** literal fallback for a double-quoted token: try the column first, then
   *  treat the quoted text as a beginner-style string literal */
  lit?: SqlValue;
  /** aggregate expression, e.g. COUNT(*) — allowed in HAVING */
  agg?: { fn: string; arg: string };
};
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
    // aggregate function call, e.g. COUNT(*) or SUM(price) — allowed in HAVING
    if (p.isPunc("(") && AGG_FUNCS.has(up)) {
      p.next();
      let arg = "*";
      if (!p.eatPunc("*")) arg = parseColumnName(p);
      p.expectPunc(")");
      return { agg: { fn: up, arg } };
    }
    if (up === "NULL") return { val: null };
    if (up === "TRUE") return { bool: true };
    if (up === "FALSE") return { bool: false };
    // double-quoted token: usually a beginner writing "Ada" as a string
    // literal — resolve as a column when one matches, else fall back to the
    // literal text
    if (t.q) return { col: t.v, lit: t.v };
    // qualified column reference like users.id
    if (p.isPunc(".")) {
      p.next();
      const part = p.next();
      if (part.t !== "word") throw new SqlError(`Expected a column name after "."`);
      return { col: `${t.v}.${part.v}` };
    }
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

function resolveOperand(
  op: Operand,
  columns: string[],
  row: SqlValue[],
  resolver?: (n: string) => number,
  aggEval?: (fn: string, arg: string) => SqlValue,
): SqlValue | boolean {
  if (op.agg) {
    // when a group's raw rows are available (HAVING), compute the aggregate
    // directly; otherwise fall back to the SELECT-list alias column
    if (aggEval) return aggEval(op.agg.fn, op.agg.arg);
    const alias = `${op.agg.fn.toLowerCase()}(${op.agg.arg})`;
    const idx = resolver
      ? resolver(alias)
      : columns.findIndex((c) => c.toLowerCase() === alias.toLowerCase());
    if (idx < 0) {
      throw new SqlError(
        `Unknown aggregate "${op.agg.fn}(${op.agg.arg})" — it must appear in the SELECT list (e.g. SELECT ${op.agg.fn}(${op.agg.arg}) ...)`,
      );
    }
    return row[idx] ?? null;
  }
  if (op.col !== undefined) {
    const idx = resolver
      ? resolver(op.col)
      : columns.findIndex((c) => c.toLowerCase() === op.col!.toLowerCase());
    if (idx < 0) {
      // a double-quoted token that matched no column is a string literal
      if (op.lit !== undefined) return op.lit;
      throw new SqlError(`Unknown column "${op.col}"`);
    }
    return row[idx] ?? null;
  }
  if (op.bool !== undefined) return op.bool;
  return op.val ?? null;
}

/** Case-insensitive column-name key, ignoring any table qualifier. */
function colKey(c: string): string {
  const bare = c.includes(".") ? c.slice(c.indexOf(".") + 1) : c;
  return bare.toLowerCase();
}

/** Column lookup that supports qualified "table.col" names via an optional resolver. */
function colIndexOf(columns: string[], name: string, resolver?: (n: string) => number): number {
  if (resolver) {
    const i = resolver(name);
    if (i >= 0) return i;
  }
  const i = columns.findIndex((c) => c.toLowerCase() === name.toLowerCase());
  if (i < 0) throw new SqlError(`Unknown column "${name}"`);
  return i;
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

function evalPred(
  pred: Pred,
  columns: string[],
  row: SqlValue[],
  resolver?: (n: string) => number,
  aggEval?: (fn: string, arg: string) => SqlValue,
): boolean {
  if (pred.type === "and") return pred.parts.every((q) => evalPred(q, columns, row, resolver, aggEval));
  if (pred.type === "or") return pred.parts.some((q) => evalPred(q, columns, row, resolver, aggEval));
  if (pred.type === "not") return !evalPred(pred.parts[0], columns, row, resolver, aggEval);

  const left = resolveOperand((pred as Cmp).left, columns, row, resolver, aggEval) as SqlValue;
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
      if (pred.op === "truthy") return left !== null && left !== 0;
      const right = resolveOperand((pred as Cmp).right!, columns, row, resolver, aggEval) as SqlValue;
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
    pk: t.pk ? [...t.pk] : undefined,
    uniques: t.uniques ? [...t.uniques] : undefined,
    fks: t.fks ? t.fks.map((f) => ({ ...f })) : undefined,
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

/** Column name, optionally table-qualified: name or table.name */
function parseColumnName(p: Parser): string {
  const first = p.expectIdent();
  if (p.isPunc(".")) {
    p.next();
    return `${first}.${p.expectIdent()}`;
  }
  return first;
}

function parseCreate(p: Parser, db: SqlTable[], line: number, text: string): SqlStep {
  p.expectKw("TABLE");
  const ifNotExists = p.isKw("IF") && (() => (p.next(), p.expectKw("NOT"), p.expectKw("EXISTS"), true))();
  const name = p.expectIdent();
  p.expectPunc("(");
  const columns: string[] = [];
  const types: string[] = [];
  const pk: string[] = [];
  const uniques: string[] = [];
  const fks: SqlForeignKey[] = [];

  // skip a balanced "(...)" group, e.g. VARCHAR(50) or DECIMAL(10,2)
  const skipParens = () => {
    if (!p.isPunc("(")) return;
    let depth = 0;
    do {
      const t = p.next();
      if (t.t === "punc" && t.v === "(") depth++;
      else if (t.t === "punc" && t.v === ")") depth--;
    } while (depth > 0);
  };

  for (;;) {
    // table-level constraints: PRIMARY KEY (a, b) / FOREIGN KEY (c) REFERENCES t (c)
    if (p.isKw("PRIMARY")) {
      p.next();
      p.expectKw("KEY");
      p.expectPunc("(");
      for (;;) {
        pk.push(p.expectIdent());
        if (!p.eatPunc(",")) break;
      }
      p.expectPunc(")");
      if (!p.eatPunc(",")) break;
      continue;
    }
    if (p.isKw("FOREIGN")) {
      p.next();
      p.expectKw("KEY");
      p.expectPunc("(");
      const fkCol = p.expectIdent();
      p.expectPunc(")");
      p.expectKw("REFERENCES");
      const refTable = p.expectIdent();
      let refCol: string | undefined;
      if (p.eatPunc("(")) {
        refCol = p.expectIdent();
        p.expectPunc(")");
      }
      fks.push({ col: fkCol, refTable, refCol });
      if (!p.eatPunc(",")) break;
      continue;
    }
    if (p.isKw("UNIQUE") || p.isKw("CHECK") || p.isKw("CONSTRAINT")) {
      // skip tokens up to the next top-level comma or closing paren
      let depth = 0;
      for (;;) {
        const t = p.peek();
        if (!t) break;
        if (depth === 0 && t.t === "punc" && (t.v === "," || t.v === ")")) break;
        p.next();
        if (t.t === "punc" && t.v === "(") depth++;
        if (t.t === "punc" && t.v === ")") depth--;
      }
      if (!p.eatPunc(",")) break;
      continue;
    }
    const col = p.expectIdent();
    // optional type keyword(s) — possibly with (n) or (p,s) parameters.
    // constraint keywords are never part of the type
    const NOT_TYPE = new Set([
      "PRIMARY", "NOT", "KEY", "REFERENCES", "UNIQUE", "CHECK", "DEFAULT", "CONSTRAINT",
      "FOREIGN", "ON", "AND", "OR", "IN", "LIKE", "IS", "NULL",
    ]);
    let type = "";
    for (;;) {
      const t = p.peek();
      if (t && t.t === "word" && !p.isPunc(",") && !p.isPunc(")")) {
        const w = t.v.toUpperCase();
        if (KEYWORDS.has(w) && !NOT_TYPE.has(w) && !AGG_FUNCS.has(w)) {
          p.next();
          type = type ? `${type} ${w}` : w;
        } else break;
      } else break;
    }
    skipParens();
    let isPk = false;
    let isUnique = false;
    while (p.eatKw("PRIMARY")) {
      p.expectKw("KEY");
      isPk = true;
    }
    while (p.eatKw("NOT")) p.expectKw("NULL");
    while (p.eatKw("UNIQUE")) {
      isUnique = true;
    }
    if (isUnique && !isPk) uniques.push(col);
    if (p.isKw("CHECK")) {
      p.next();
      skipParens();
    }
    if (p.eatKw("DEFAULT")) p.next(); // skip the default literal
    if (isPk) pk.push(col);
    // inline [REFERENCES other [(col)] [ON DELETE ...]]
    if (p.eatKw("REFERENCES")) {
      const refTable = p.expectIdent();
      let refCol: string | undefined;
      if (p.eatPunc("(")) {
        refCol = p.expectIdent();
        p.expectPunc(")");
      }
      while (p.isKw("ON")) {
        p.next(); // ON
        p.next(); // DELETE / UPDATE
        p.next(); // CASCADE / SET / ... (best effort)
      }
      fks.push({ col, refTable, refCol });
    }
    columns.push(col);
    types.push(type || "TEXT");
    if (!p.eatPunc(",")) break;
  }
  p.expectPunc(")");
  p.expectEnd();

  if (!ifNotExists && db.some((t) => t.name.toLowerCase() === name.toLowerCase())) {
    throw new SqlError(`Table "${name}" already exists`);
  }
  const created: SqlTable = { name, columns, types, rows: [] };
  if (pk.length) created.pk = pk;
  if (uniques.length) created.uniques = uniques;
  if (fks.length) created.fks = fks;
  db.push(created);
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
  const fmtLit = (v: SqlValue) => (typeof v === "string" ? `'${v}'` : v === null ? "NULL" : String(v));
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
        // double-quoted token inside VALUES: beginner-style string literal
        else if (t.q) vals.push(t.v);
        else throw new SqlError(`Use a literal value, not "${t.v}", inside VALUES`);
      } else throw new SqlError(`Unexpected token "${t.v}" inside VALUES`);
      if (!p.eatPunc(",")) break;
    }
    p.expectPunc(")");
    const target: SqlValue[] = table.columns.map(() => null);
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
    // PRIMARY KEY constraint: reject duplicate keys (NULL keys are skipped)
    if (table.pk?.length) {
      const pkIdxs = table.pk.map((pc) =>
        table.columns.findIndex((c) => c.toLowerCase() === pc.toLowerCase()),
      );
      const keyDesc = pkIdxs.map((ci, k) => `${table.pk![k]} = ${fmtLit(target[ci])}`).join(", ");
      if (target[pkIdxs[0]] !== null) {
        const dup = table.rows.find((r) =>
          pkIdxs.every((ci) => target[ci] !== null && r[ci] !== null && numbersEq(r[ci], target[ci])),
        );
        if (dup) {
          throw new SqlError(
            `PRIMARY KEY constraint violated — a row with ${keyDesc} already exists in ${name}`,
          );
        }
      }
    }
    // UNIQUE constraints: reject duplicate values in any UNIQUE column
    for (const uc of table.uniques ?? []) {
      const ci = table.columns.findIndex((c) => c.toLowerCase() === uc.toLowerCase());
      const val = target[ci];
      if (val === null) continue;
      if (table.rows.some((r) => r[ci] !== null && numbersEq(r[ci], val))) {
        throw new SqlError(
          `UNIQUE constraint violated — column ${name}.${uc} already contains ${fmtLit(val)}`,
        );
      }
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
  // [DISTINCT] flag
  const distinct = p.eatKw("DISTINCT");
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
        if (!p.eatPunc("*")) arg = parseColumnName(p);
        p.expectPunc(")");
        let alias: string | undefined;
        if (p.eatKw("AS")) alias = p.expectIdent();
        items.push({ agg, aggArg: arg, alias: alias ?? `${agg.toLowerCase()}(${arg})` });
      } else {
        const col = parseColumnName(p);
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

  // optional JOIN: FROM a [INNER|LEFT [OUTER]|RIGHT [OUTER]] JOIN b ON <condition>
  let joinSpec: {
    type: "inner" | "left" | "right";
    name: string;
    table: SqlTable;
    pred: Pred;
    onText: string;
  } | null = null;
  if (p.isKw("INNER") || p.isKw("LEFT") || p.isKw("RIGHT") || p.isKw("JOIN")) {
    let jtype: "inner" | "left" | "right" = "inner";
    if (p.eatKw("LEFT")) {
      p.eatKw("OUTER");
      jtype = "left";
    } else if (p.eatKw("RIGHT")) {
      p.eatKw("OUTER");
      jtype = "right";
    } else {
      p.eatKw("INNER");
    }
    p.expectKw("JOIN");
    const jname = p.expectIdent();
    const jtable = findTable(db, jname, p);
    p.expectKw("ON");
    const onText = (() => {
      const m = /\bon\b/i.exec(text);
      if (!m) return "";
      let end = text.length;
      for (const stop of ["WHERE", "ORDER BY", "LIMIT", "GROUP BY"]) {
        const si = text.toLowerCase().indexOf(stop.toLowerCase(), m.index + 2);
        if (si >= 0 && si < end) end = si;
      }
      return text.slice(m.index + 2, end).trim().replace(/;$/, "");
    })();
    const jpred = parseOr(p);
    joinSpec = { type: jtype, name: jname, table: jtable, pred: jpred, onText };
  }

  let pred: Pred | null = null;
  if (p.eatKw("WHERE")) pred = parseOr(p);

  // GROUP BY col1, col2 — groups rows so aggregates apply per group
  let groupBy: string[] | null = null;
  if (p.eatKw("GROUP")) {
    p.expectKw("BY");
    groupBy = [parseColumnName(p)];
    while (p.eatPunc(",")) groupBy.push(parseColumnName(p));
  }
  // HAVING <predicate> — filters groups; may reference aggregates
  let having: Pred | null = null;
  if (p.eatKw("HAVING")) having = parseOr(p);

  // ORDER BY col [ASC|DESC]
  let orderCol: string | null = null;
  let orderDesc = false;
  if (p.eatKw("ORDER")) {
    p.expectKw("BY");
    orderCol = parseColumnName(p);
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

  // Build the working table: for a JOIN this is the combined left×right rows.
  let vtable = table;
  let resolver: ((n: string) => number) | undefined;
  let joinInfo: SqlJoinInfo | undefined;
  if (joinSpec) {
    const leftCount = table.columns.length;
    const combined = [...table.columns];
    joinSpec.table.columns.forEach((c) => {
      // disambiguate columns that exist in both tables with table-qualified names
      combined.push(
        table.columns.some((x) => x.toLowerCase() === c.toLowerCase())
          ? `${joinSpec!.name}.${c}`
          : c,
      );
    });
    const lt = table.name.toLowerCase();
    const jt = joinSpec.name.toLowerCase();
    resolver = (nm: string): number => {
      const exact = combined.findIndex((c) => c.toLowerCase() === nm.toLowerCase());
      if (exact >= 0) return exact;
      const dot = nm.indexOf(".");
      if (dot > 0) {
        const t = nm.slice(0, dot).toLowerCase();
        const c = nm.slice(dot + 1).toLowerCase();
        if (t === lt) {
          const i = table.columns.findIndex((x) => x.toLowerCase() === c);
          if (i >= 0) return i;
        }
        if (t === jt) {
          const i = joinSpec!.table.columns.findIndex((x) => x.toLowerCase() === c);
          if (i >= 0) return leftCount + i;
        }
      }
      return -1;
    };
    const joinedRows: SqlValue[][] = [];
    const leftMatchCounts: number[] = [];
    const rightMatchCounts: number[] = [];
    let matchedLeft = 0;
    let unmatchedLeft = 0;
    let nullPadded = 0;
    if (joinSpec.type === "right") {
      // RIGHT JOIN keeps every right row; unmatched ones get NULL-padded lefts
      for (const rrow of joinSpec.table.rows) {
        let m = 0;
        for (const lrow of table.rows) {
          const row = [...lrow, ...rrow];
          if (evalPred(joinSpec.pred, combined, row, resolver)) {
            joinedRows.push(row);
            m++;
          }
        }
        rightMatchCounts.push(m);
        if (m > 0) matchedLeft++;
        else {
          unmatchedLeft++;
          joinedRows.push([...table.columns.map(() => null), ...rrow]);
          nullPadded++;
        }
      }
    } else {
      for (const lrow of table.rows) {
        let m = 0;
        for (const rrow of joinSpec.table.rows) {
          const row = [...lrow, ...rrow];
          if (evalPred(joinSpec.pred, combined, row, resolver)) {
            joinedRows.push(row);
            m++;
          }
        }
        if (m > 0) matchedLeft++;
        else {
          unmatchedLeft++;
          if (joinSpec.type === "left") {
            joinedRows.push([...lrow, ...joinSpec.table.columns.map(() => null)]);
            nullPadded++;
          }
        }
        leftMatchCounts.push(m);
      }
    }
    vtable = { name: table.name, columns: combined, rows: joinedRows };
    joinInfo = {
      type: joinSpec.type,
      leftTable: table.name,
      rightTable: joinSpec.name,
      on: joinSpec.onText,
      leftRows: table.rows.length,
      rightRows: joinSpec.table.rows.length,
      pairs: joinedRows.length,
      matchedLeft,
      unmatchedLeft,
      nullPadded,
      leftMatchCounts,
      ...(joinSpec.type === "right" ? { rightMatchCounts } : {}),
    };
  }

  const hasAgg = items.some((it) => it.agg);
  // WHERE filter
  let matched: { idx: number; row: SqlValue[] }[] = [];
  vtable.rows.forEach((row, idx) => {
    if (!pred || evalPred(pred, vtable.columns, row, resolver)) matched.push({ idx, row });
  });

  let resultColumns: string[];
  let resultRows: SqlValue[][];

  /** Compute one aggregate over a group's rows. */
  const computeAgg = (it: SelectItem, rows: SqlValue[][]): SqlValue => {
    const vals = rows.map((r) => {
      if (it.aggArg === "*") return null;
      const ci = colIndexOf(vtable.columns, it.aggArg!, resolver);
      return r[ci] ?? null;
    });
    const nums = vals.filter((v): v is number => typeof v === "number");
    switch (it.agg) {
      case "COUNT":
        return it.aggArg === "*" ? rows.length : vals.filter((v) => v !== null).length;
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
  };

  /** NULLs-last comparator for two cell values. */
  const compareCells = (av: SqlValue, bv: SqlValue, desc: boolean): number => {
    if (av === null) return 1;
    if (bv === null) return -1;
    const na = Number(av);
    const nb = Number(bv);
    const cmp =
      !Number.isNaN(na) && !Number.isNaN(nb) ? na - nb : String(av).localeCompare(String(bv));
    return desc ? -cmp : cmp;
  };

  /** Sort rows by a column index (NULLs last), honouring ASC/DESC. */
  const sortRows = (rows: SqlValue[][], ci: number, desc: boolean) => {
    rows.sort((a, b) => compareCells(a[ci] ?? null, b[ci] ?? null, desc));
  };

  /** Deduplicate rows (DISTINCT), keeping the first occurrence of each. */
  const dedupeRows = (rows: SqlValue[][]): SqlValue[][] => {
    const seen = new Set<string>();
    return rows.filter((r) => {
      const k = JSON.stringify(r);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  };

  const grouped = !!groupBy || hasAgg;

  // counters surfaced in the clause pipeline for the UI
  let preHaving = matched.length; // rows/groups entering GROUP BY / AGGREGATE
  let postHaving = matched.length; // groups after HAVING (before ORDER/LIMIT)
  let preDistinct = matched.length; // rows entering DISTINCT
  let afterDistinct = matched.length; // rows after DISTINCT

  if (grouped) {
    // Teaching rule: any plain column must be part of GROUP BY.
    if (groupBy) {
      const bad = items.find((it) => it.col && !groupBy.some((g) => colKey(g) === colKey(it.col!)));
      if (bad) {
        throw new SqlError(
          `Column "${bad.col}" must appear in GROUP BY or be used in an aggregate function`,
        );
      }
    } else if (items.some((it) => it.col)) {
      const bad = items.find((it) => it.col)!;
      throw new SqlError(
        `Column "${bad.col}" must appear in GROUP BY or be used in an aggregate function`,
      );
    }

    let outColumns: string[];
    let outRows: SqlValue[][];
    // group key values per output row (aligned by index) — lets HAVING look
    // up the raw rows of the group it is evaluating
    const rowKeys: (SqlValue[] | null)[] = [];
    let bucketsLookup: ((keyVals: SqlValue[]) => SqlValue[][] | undefined) | null = null;

    if (groupBy) {
      // bucket the WHERE-filtered rows by the group key
      const gIdxs = groupBy.map((c) => colIndexOf(vtable.columns, c, resolver));
      const buckets = new Map<string, SqlValue[][]>();
      const keyOrder: SqlValue[][] = [];
      for (const m of matched) {
        const keyVals = gIdxs.map((i) => m.row[i] ?? null);
        const key = JSON.stringify(keyVals);
        if (!buckets.has(key)) {
          buckets.set(key, []);
          keyOrder.push(keyVals);
        }
        buckets.get(key)!.push(m.row);
      }
      bucketsLookup = (keyVals) => buckets.get(JSON.stringify(keyVals));
      outColumns = items.map((it) => it.alias ?? (it.col ?? it.agg!));
      outRows = keyOrder.map((keyVals) => {
        rowKeys.push(keyVals);
        const rows = buckets.get(JSON.stringify(keyVals))!;
        return items.map((it) => {
          if (it.col) {
            // plain column: read its value from the group key
            const gi = groupBy!.findIndex((g) => colKey(g) === colKey(it.col!));
            return keyVals[gi] ?? null;
          }
          return computeAgg(it, rows);
        });
      });
    } else {
      // aggregates over the whole (filtered) table — one output row
      outColumns = items.map((it) => it.alias ?? it.agg!);
      outRows = [items.map((it) => computeAgg(it, matched.map((m) => m.row)))];
      rowKeys.push(null);
    }

    preHaving = outRows.length;
    if (having) {
      // HAVING evaluates against the group output row; aggregates compute
      // directly over the group's rows (works with or without an alias)
      const aggItem = (fn: string, arg: string): SelectItem => ({ agg: fn, aggArg: arg });
      outRows = outRows.filter((r, gi) =>
        evalPred(having, outColumns, r, undefined, (fn, arg) => {
          const rows = groupBy && rowKeys[gi]
            ? bucketsLookup?.(rowKeys[gi]!) ?? []
            : matched.map((m) => m.row);
          return computeAgg(aggItem(fn, arg), rows);
        }),
      );
    }
    postHaving = outRows.length;

    if (orderCol) {
      const ci = outColumns.findIndex((c) => colKey(c) === colKey(orderCol));
      if (ci < 0) throw new SqlError(`Unknown column "${orderCol}" in ORDER BY`);
      sortRows(outRows, ci, orderDesc);
    }
    preDistinct = outRows.length;
    if (distinct) outRows = dedupeRows(outRows);
    afterDistinct = outRows.length;
    if (limit !== null) outRows = outRows.slice(0, limit);

    resultColumns = outColumns;
    resultRows = outRows;
  } else {
    const colIdxs = star
      ? vtable.columns.map((_, i) => i)
      : items.map((it) => colIndexOf(vtable.columns, it.col ?? "", resolver));
    // ORDER BY sorts on the SOURCE column so you may order by a column that
    // is not part of the projection (SELECT name ... ORDER BY id works)
    if (orderCol) {
      const ci = colIndexOf(vtable.columns, orderCol, resolver);
      matched.sort((a, b) => compareCells(a.row[ci] ?? null, b.row[ci] ?? null, orderDesc));
    }
    resultColumns = star ? vtable.columns : items.map((it) => it.alias ?? it.col!);
    let projected = matched.map((m) => colIdxs.map((cidx) => m.row[cidx] ?? null));
    preDistinct = projected.length;
    if (distinct) projected = dedupeRows(projected);
    afterDistinct = projected.length;
    if (limit !== null) projected = projected.slice(0, limit);
    resultRows = projected;
  }

  // clause-by-clause pipeline for the UI (how rows flow through the query)
  const pipeline: SqlPipelineStage[] = [
    { clause: "FROM", detail: name, rowsIn: table.rows.length, rowsOut: table.rows.length },
  ];
  if (joinSpec) {
    pipeline.push({
      clause: "JOIN",
      detail: `${joinSpec.type.toUpperCase()} JOIN ${joinSpec.name} ON ${joinSpec.onText || "condition"}`,
      rowsIn: table.rows.length,
      rowsOut: vtable.rows.length,
    });
  }
  if (pred) {
    pipeline.push({
      clause: "WHERE",
      detail: clauseText(text, "WHERE", ["GROUP BY", "HAVING", "ORDER BY", "LIMIT"]) || "condition",
      rowsIn: vtable.rows.length,
      rowsOut: matched.length,
    });
  }
  if (groupBy) {
    pipeline.push({
      clause: "GROUP",
      detail: `by ${groupBy.join(", ")} → ${items.map((it) => it.alias ?? (it.col ?? it.agg!)).join(", ")}`,
      rowsIn: matched.length,
      rowsOut: preHaving,
    });
  } else if (hasAgg) {
    pipeline.push({
      clause: "AGGREGATE",
      detail: items.map((it) => it.alias ?? it.agg!).join(", "),
      rowsIn: matched.length,
      rowsOut: postHaving,
    });
  }
  if (having) {
    pipeline.push({
      clause: "HAVING",
      detail: clauseText(text, "HAVING", ["ORDER BY", "LIMIT"]) || "condition",
      rowsIn: preHaving,
      rowsOut: postHaving,
    });
  }
  if (orderCol) {
    pipeline.push({
      clause: "ORDER BY",
      detail: `${orderCol} ${orderDesc ? "DESC" : "ASC"}`,
      rowsIn: postHaving,
      rowsOut: preDistinct,
    });
  }
  if (limit !== null) {
    pipeline.push({
      clause: "LIMIT",
      detail: String(limit),
      rowsIn: afterDistinct,
      rowsOut: resultRows.length,
    });
  }
  pipeline.push({
    clause: "SELECT",
    detail: star ? "*" : items.map((it) => it.alias ?? (it.col ?? it.agg!)).join(", "),
    rowsIn: resultRows.length,
    rowsOut: resultRows.length,
  });
  if (distinct) {
    pipeline.push({
      clause: "DISTINCT",
      detail: "removed duplicate rows",
      rowsIn: preDistinct,
      rowsOut: afterDistinct,
    });
  }

  const joinNote = joinInfo
    ? joinInfo.type === "right"
      ? ` — right-joined ${joinInfo.leftTable} (${joinInfo.matchedLeft}/${joinInfo.rightRows} ${joinInfo.rightTable} rows matched)`
      : ` — joined ${joinInfo.rightTable} (${joinInfo.matchedLeft}/${joinInfo.leftRows} ${joinInfo.leftTable} rows matched)`
    : "";
  const whereNote = pred ? " matching the WHERE condition" : "";
  return {
    line,
    sql: text,
    kind: "select",
    target: name,
    affected: resultRows.length,
    desc: `SELECT returned ${resultRows.length} row${resultRows.length === 1 ? "" : "s"} from ${name}${joinNote}${whereNote}`,
    resultColumns,
    resultRows,
    pipeline,
    join: joinInfo,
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
      // double-quoted token in SET: beginner-style string literal
      else if (t.q) val = t.v;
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
  // accept both "DROP TABLE IF EXISTS t" and "DROP IF EXISTS TABLE t"
  let ifExists = false;
  if (p.isKw("IF") && (() => (p.next(), p.expectKw("EXISTS"), true))()) ifExists = true;
  if (p.isKw("TABLE")) p.next();
  if (!ifExists && p.isKw("IF") && (() => (p.next(), p.expectKw("EXISTS"), true))()) ifExists = true;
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

/** Uppercase first keyword of an already comment-stripped statement. */
function firstKeyword(text: string): string | null {
  try {
    const f = tokenize(text)[0];
    return f && f.t === "word" ? f.v.toUpperCase() : null;
  } catch {
    return null;
  }
}

/** Names of tables that differ between two database states. */
function changedTableNames(before: SqlTable[], after: SqlTable[]): string[] {
  const key = (t: SqlTable) => `${t.name}::${t.columns.join(",")}::${t.rows.map((r) => r.join(",")).join(";")}`;
  const b = new Map(before.map((t) => [t.name.toLowerCase(), key(t)]));
  const a = new Map(after.map((t) => [t.name.toLowerCase(), key(t)]));
  const names: string[] = [];
  for (const t of before) if (a.get(t.name.toLowerCase()) !== key(t)) names.push(t.name);
  for (const t of after) if (!b.has(t.name.toLowerCase())) names.push(t.name);
  return names;
}

export function runSqlScript(src: string): SqlRunResult {
  const stmts = splitStatements(src);
  let db: SqlTable[] = [];
  const steps: SqlStep[] = [];
  let txnSave: SqlTable[] | null = null;
  let txnStartStep = 0;
  for (const st of stmts) {
    try {
      const kw = firstKeyword(st.text);
      if (kw === "BEGIN" || kw === "COMMIT" || kw === "ROLLBACK") {
        // tolerate the optional "TRANSACTION" / "WORK" trailer
        const rest = tokenize(st.text).slice(1).filter((t) => t.t === "word");
        const validTrailers = new Set(["TRANSACTION", "WORK", "TRAN"]);
        if (rest.some((t) => !validTrailers.has(t.v.toUpperCase()))) {
          throw new SqlError(`Unexpected token after ${kw} — use ${kw} [TRANSACTION]`);
        }
        if (kw === "BEGIN") {
          if (txnSave) throw new SqlError("Transaction already in progress — COMMIT or ROLLBACK before starting another");
          txnSave = snapshot(db);
          txnStartStep = steps.length + 1;
          steps.push({
            line: st.line,
            sql: st.text,
            kind: "begin",
            desc: "Transaction started — every change from here on is staged and can be undone",
            txn: { action: "begin", staged: 0 },
            db: snapshot(db),
          });
          continue;
        }
        if (kw === "COMMIT") {
          if (!txnSave) throw new SqlError("No transaction to COMMIT — run BEGIN first");
          const staged = steps.length - txnStartStep;
          steps.push({
            line: st.line,
            sql: st.text,
            kind: "commit",
            desc: `Transaction committed — ${staged} statement${staged === 1 ? "" : "s"} are now permanent`,
            txn: { action: "commit", staged },
            db: snapshot(db),
          });
          txnSave = null;
          continue;
        }
        // ROLLBACK
        if (!txnSave) throw new SqlError("No transaction to ROLLBACK — run BEGIN first");
        const staged = steps.length - txnStartStep;
        const changed = changedTableNames(db, txnSave);
        db = snapshot(txnSave);
        txnSave = null;
        steps.push({
          line: st.line,
          sql: st.text,
          kind: "rollback",
          desc: `Transaction rolled back — ${staged} statement${staged === 1 ? "" : "s"} undone, ${changed.length ? `table${changed.length === 1 ? "" : "s"} ${changed.join(", ")} restored` : "database restored"}`,
          txn: { action: "rollback", staged },
          db: snapshot(db),
          change: changed.length ? { table: changed[0] } : undefined,
        });
        continue;
      }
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
  if (s.kind === "begin") return "transaction started — changes are staged";
  if (s.kind === "commit") return "transaction committed";
  if (s.kind === "rollback") return "transaction rolled back — database restored";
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
