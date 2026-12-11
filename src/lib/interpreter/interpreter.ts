// ---------------------------------------------------------------------------
// Step-by-step interpreter / tracer for the visualized JavaScript subset.
// Produces an array of ExecStep records: each shows the active flowchart node,
// a human-readable description, a snapshot of all variables and any output.
// Supports objects, classes (with `this`), arrow/function expressions,
// for-of/for-in, do-while, switch, try/catch/finally, destructuring, spread,
// template literals, nullish coalescing, native globals (parseInt, JSON,
// Object, Array.isArray, ...), Set/Map, and a tiny virtual DOM: programs can
// call document.createElement / appendChild / setAttribute / ... and every
// mutation snapshots the DOM tree into the trace for the DOM tab.
// ---------------------------------------------------------------------------

import { Expr, FuncDecl, Stmt, exprSrc, stmtSrc } from "./parser";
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
  /** virtual DOM tree snapshot (stable object reference between mutations) */
  dom?: DomSnapNode;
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

export type FnValue = {
  __fn: true;
  name: string;
  params: string[];
  /** Stmt[] = block body; Expr = arrow implicit-return body */
  body: Stmt[] | Expr;
  closure: Env;
  /** flowchart nodes for FuncDecl-backed functions and arrow/fn-expr closures */
  fnMeta?: { fnStart?: string; fnEnd?: string; fnBodyNode?: string };
};

type NativeFn = { __native: true; name: string; fn: (args: unknown[]) => unknown };
type ClassValue = { __class: true; name: string; ctor?: FuncDecl; methods: FuncDecl[]; closure: Env };

function isFn(v: unknown): v is FnValue {
  return typeof v === "object" && v !== null && "__fn" in (v as Record<string, unknown>);
}

function isNative(v: unknown): v is NativeFn {
  return typeof v === "object" && v !== null && "__native" in (v as Record<string, unknown>);
}

function isClass(v: unknown): v is ClassValue {
  return typeof v === "object" && v !== null && "__class" in (v as Record<string, unknown>);
}

/** A plain JS record (object literal / class instance / error object). */
function isRecord(v: unknown): boolean {
  return (
    typeof v === "object" &&
    v !== null &&
    !Array.isArray(v) &&
    !isFn(v) &&
    !isNative(v) &&
    !isClass(v)
  );
}

/**
 * Set/Map are represented as tagged records so they stay JSON-serializable
 * through the trace pipeline (steps → vars → UI) with zero conversion, and so
 * real host Set/Map objects never leak into the visualized state.
 */
export type SetVal = { __set: unknown[] };
export type MapVal = { __map: Array<[unknown, unknown]> };

function isSetVal(v: unknown): v is SetVal {
  return typeof v === "object" && v !== null && !isClass(v) && Array.isArray((v as SetVal).__set);
}

function isMapVal(v: unknown): v is MapVal {
  return typeof v === "object" && v !== null && !isClass(v) && Array.isArray((v as MapVal).__map);
}

/**
 * The virtual DOM: elements built through `document.createElement` inside the
 * sandbox. Tagged records keep the shape JSON-serializable for the trace
 * pipeline and let the DOM tab render the growing tree step by step.
 */
export type DomVal = {
  __dom: true;
  tag: string; // lowercase tag name; "#text" for text nodes; "#fragment" for fragments
  text: string; // text content (textContent backing store)
  attrs: Record<string, string>;
  children: DomVal[];
  style: Record<string, string>;
  /** event handlers registered via addEventListener (type → handlers) */
  handlers?: Record<string, unknown[]>;
  /** dunder key so JSON.stringify cleanup skips the parent back-reference */
  __parent: DomVal | null;
};

/** JSON-serializable snapshot of one DOM node, attached to ExecStep.dom */
export interface DomSnapNode {
  tag: string;
  id?: string;
  cls?: string;
  text?: string;
  /** extra attributes beyond id/class (href, data-*, type, …) */
  attrs?: Record<string, string>;
  /** inline style declarations */
  style?: Record<string, string>;
  children: DomSnapNode[];
}

function isDomVal(v: unknown): v is DomVal {
  return typeof v === "object" && v !== null && (v as DomVal).__dom === true;
}

function newEl(tag: string): DomVal {
  const el: DomVal = {
    __dom: true,
    tag: tag.toLowerCase(),
    text: "",
    attrs: {},
    children: [],
    style: {},
    __parent: null,
  };
  // hidden marker so `el.style.color = ...` writes can touch the DOM snapshot
  (el.style as Record<string, unknown>).__styleOf = el;
  return el;
}

const MAX_DOM_DEPTH = 12;
const MAX_DOM_CHILDREN = 40;
const MAX_DOM_ATTRS = 4;
const MAX_DOM_STYLE = 4;

/** Snapshot the virtual DOM tree rooted at `v` into a plain JSON shape. */
function serializeDom(v: DomVal, depth = 0): DomSnapNode {
  const snap: DomSnapNode = { tag: v.tag, children: [] };
  if (v.attrs.id) snap.id = v.attrs.id;
  if (v.attrs.class) snap.cls = v.attrs.class;
  if (v.text) snap.text = v.text.length > 48 ? `${v.text.slice(0, 45)}…` : v.text;
  // extra attributes (skipping id/class which get their own chips)
  const extraAttrs = Object.entries(v.attrs).filter(([k]) => k !== "id" && k !== "class");
  if (extraAttrs.length > 0) {
    snap.attrs = Object.fromEntries(
      extraAttrs.slice(0, MAX_DOM_ATTRS).map(([k, val]) => [k, val.length > 24 ? `${val.slice(0, 21)}…` : val]),
    );
    if (extraAttrs.length > MAX_DOM_ATTRS) {
      snap.attrs[`+${extraAttrs.length - MAX_DOM_ATTRS} more`] = "";
    }
  }
  // inline style
  const styleEntries = Object.entries(v.style).filter(([k]) => !k.startsWith("__"));
  if (styleEntries.length > 0) {
    snap.style = Object.fromEntries(styleEntries.slice(0, MAX_DOM_STYLE));
    if (styleEntries.length > MAX_DOM_STYLE) {
      snap.style[`+${styleEntries.length - MAX_DOM_STYLE} more`] = "";
    }
  }
  if (depth >= MAX_DOM_DEPTH) return snap;
  for (const c of v.children.slice(0, MAX_DOM_CHILDREN)) {
    snap.children.push(serializeDom(c, depth + 1));
  }
  if (v.children.length > MAX_DOM_CHILDREN) {
    snap.children.push({
      tag: "#more",
      text: `+${v.children.length - MAX_DOM_CHILDREN} more nodes`,
      children: [],
    });
  }
  return snap;
}

/** Append `child` to `parent`, detaching it from any previous parent first.
 * Fragments splice their children in, matching real DOM semantics. */
function domAppend(parent: DomVal, child: DomVal): void {
  if (child.tag === "#fragment") {
    for (const c of [...child.children]) domAppend(parent, c);
    child.children = [];
    return;
  }
  if (child.__parent) {
    const siblings = child.__parent.children;
    const i = siblings.indexOf(child);
    if (i >= 0) siblings.splice(i, 1);
  }
  parent.children.push(child);
  child.__parent = parent;
}

function classListArr(el: DomVal): string[] {
  return el.attrs.class ? el.attrs.class.split(/\s+/).filter(Boolean) : [];
}

function setClassList(el: DomVal, arr: string[]): void {
  if (arr.length > 0) el.attrs.class = arr.join(" ");
  else delete el.attrs.class;
}

const VOID_TAGS = new Set(["br", "hr", "img", "input", "meta", "link", "area", "base", "col", "embed", "source", "track", "wbr"]);

/** Minimal HTML parser for innerHTML assignment: well-formed tags + text. */
function parseHtml(src: string): DomVal[] {
  const roots: DomVal[] = [];
  const stack: DomVal[] = [];
  let i = 0;
  const attach = (node: DomVal) => {
    if (stack.length > 0) domAppend(stack[stack.length - 1], node);
    else roots.push(node);
  };
  while (i < src.length) {
    if (src.startsWith("<", i) && !src.startsWith("</", i)) {
      const m = /^<([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[\w-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>/.exec(src.slice(i));
      if (m) {
        const el = newEl(m[1].toLowerCase());
        const attrRe = /([\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
        let am: RegExpExecArray | null;
        while ((am = attrRe.exec(m[2])) !== null) {
          el.attrs[am[1].toLowerCase()] = am[2] ?? am[3] ?? am[4] ?? "";
        }
        attach(el);
        if (m[3] !== "/" && !VOID_TAGS.has(el.tag)) stack.push(el);
        i += m[0].length;
        continue;
      }
    }
    if (src.startsWith("</", i)) {
      const end = src.indexOf(">", i);
      if (end < 0) break;
      stack.pop();
      i = end + 1;
      continue;
    }
    const next = src.indexOf("<", i);
    const end = next < 0 ? src.length : next;
    const text = src.slice(i, end);
    if (text.trim() !== "") {
      const node = newEl("#text");
      node.text = text;
      attach(node);
    }
    i = end;
  }
  return roots;
}

/** Serialize element children back to an HTML string (innerHTML getter). */
function buildHtml(nodes: DomVal[]): string {
  return nodes
    .map((n) => {
      if (n.tag === "#text") return n.text;
      const attrs = Object.entries(n.attrs)
        .map(([k, v]) => ` ${k}="${v}"`)
        .join("");
      if (VOID_TAGS.has(n.tag)) return `<${n.tag}${attrs}>`;
      return `<${n.tag}${attrs}>${n.text}${buildHtml(n.children)}</${n.tag}>`;
    })
    .join("");
}

/** Parse "color: red; font-size: 12px" into a style record. */
function parseStyle(src: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of src.split(";")) {
    const idx = part.indexOf(":");
    if (idx > 0) out[part.slice(0, idx).trim()] = part.slice(idx + 1).trim();
  }
  return out;
}

function domMatches(el: DomVal, sel: string): boolean {
  const s = sel.trim();
  if (s.startsWith("#")) return el.attrs.id === s.slice(1);
  if (s.startsWith(".")) return classListArr(el).includes(s.slice(1));
  return el.tag === s.toLowerCase();
}

/** camelCase → kebab-case, for the dataset API (fooBar → data-foo-bar). */
function camelToKebab(s: string): string {
  return s.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}

/** kebab-case → camelCase, for dataset reads. */
function kebabToCamel(s: string): string {
  return s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

/** A live Proxy over an element's data-* attributes — the dataset API. */
function makeDataset(el: DomVal, touch: () => void): Record<string, string> {
  return new Proxy({} as Record<string, string>, {
    get(_t, prop) {
      if (typeof prop !== "string") return undefined;
      if (prop === "__styleOf") return undefined;
      return el.attrs[`data-${camelToKebab(prop)}`];
    },
    set(_t, prop, value) {
      if (typeof prop !== "string") return false;
      el.attrs[`data-${camelToKebab(prop)}`] = String(value);
      touch();
      return true;
    },
    deleteProperty(_t, prop) {
      if (typeof prop !== "string") return false;
      delete el.attrs[`data-${camelToKebab(prop)}`];
      touch();
      return true;
    },
    has(_t, prop) {
      return typeof prop === "string" && `data-${camelToKebab(prop)}` in el.attrs;
    },
    ownKeys() {
      return Object.keys(el.attrs)
        .filter((k) => k.startsWith("data-"))
        .map((k) => kebabToCamel(k.slice(5)));
    },
    getOwnPropertyDescriptor() {
      // required when ownKeys is overridden; marks entries as configurable
      return { enumerable: true, configurable: true, writable: true, value: "" };
    },
  });
}

function domQuery(root: DomVal, sel: string): DomVal | null {
  for (const c of root.children) {
    if (domMatches(c, sel)) return c;
    const hit = domQuery(c, sel);
    if (hit) return hit;
  }
  return null;
}

function domQueryAll(root: DomVal, sel: string, out: DomVal[]): void {
  for (const c of root.children) {
    if (domMatches(c, sel)) out.push(c);
    domQueryAll(c, sel, out);
  }
}

/** SameValueZero key equality — primitives compare by value (incl. NaN), objects by identity. */
function keyEq(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  return typeof a === "number" && typeof b === "number" && Number.isNaN(a) && Number.isNaN(b);
}

function mapKeyIndex(entries: Array<[unknown, unknown]>, key: unknown): number {
  return entries.findIndex(([k]) => keyEq(k, key));
}

/** Flatten any iterable value (array, string, Set, Map) into `out`. */
function collectInto(v: unknown, out: unknown[], line: number): void {
  if (Array.isArray(v)) out.push(...v);
  else if (typeof v === "string") out.push(...v.split(""));
  else if (isSetVal(v)) out.push(...v.__set);
  else if (isMapVal(v)) out.push(...v.__map);
  else throw new RuntimeErrorX(`${formatValue(v)} is not iterable`, line);
}

/** JS String() semantics — strings stay raw (no quotes). */
export function jsToString(v: unknown, depth = 0): string {
  if (typeof v === "string") return v;
  if (typeof v === "number") {
    if (Number.isNaN(v)) return "NaN";
    if (!Number.isFinite(v)) return v > 0 ? "Infinity" : "-Infinity";
    // integers print verbatim — the ×1e10 rounding below only exists to clean
    // up float noise (0.30000000000000004) and would corrupt big safe integers
    if (Number.isInteger(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER) return String(v);
    return String(Math.round(v * 1e10) / 1e10);
  }
  if (typeof v === "boolean") return String(v);
  if (v === null) return "null";
  if (v === undefined) return "undefined";
  if (isFn(v) || isNative(v)) return `fn ${(v as FnValue).name}()`;
  if (Array.isArray(v)) {
    if (depth > 1) return "[...]";
    return v.map((x) => jsToString(x, depth + 1)).join(",");
  }
  if (isRecord(v)) {
    const err = v as Record<string, unknown>;
    if (err.__error) return `Error: ${jsToString(err.message)}`;
    return formatValue(v, depth);
  }
  return String(v);
}

/** Strip internal bookkeeping keys (__error, __className, ...) for display */
function displayKeys(rec: Record<string, unknown>): string[] {
  return Object.keys(rec).filter((k) => {
    if (k.startsWith("__")) return false;
    const val = rec[k];
    return !isFn(val) && !isNative(val);
  });
}

export function formatValue(v: unknown, depth = 0): string {
  if (typeof v === "number") {
    if (Number.isNaN(v)) return "NaN";
    if (!Number.isFinite(v)) return v > 0 ? "Infinity" : "-Infinity";
    // integers print verbatim — the ×1e10 rounding below only exists to clean
    // up float noise (0.30000000000000004) and would corrupt big safe integers
    if (Number.isInteger(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER) return String(v);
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
  if (isNative(v)) return `fn ${v.name}()`;
  if (isClass(v)) return `class ${v.name}`;
  if (Array.isArray(v)) {
    if (depth > 1) return "[...]";
    const items = v.slice(0, 10).map((x) => formatValue(x, depth + 1));
    if (v.length > 10) items.push(`...(${v.length - 10} more)`);
    return `[${items.join(", ")}]`;
  }
  if (isDomVal(v)) {
    if (v.tag === "#text") {
      const t = v.text.length > 20 ? `${v.text.slice(0, 17)}…` : v.text;
      return `#text "${t}"`;
    }
    if (depth > 1) return `<${v.tag}…>`;
    const bits: string[] = [];
    if (v.attrs.id) bits.push(`id="${v.attrs.id}"`);
    if (v.attrs.class) bits.push(`class="${v.attrs.class}"`);
    const inner = v.text ? (v.text.length > 16 ? `${v.text.slice(0, 13)}…` : v.text) : v.children.length > 0 ? "…" : "";
    return `<${v.tag}${bits.length > 0 ? " " + bits.join(" ") : ""}>${inner}`;
  }
  if (isRecord(v)) {
    const rec = v as Record<string, unknown>;
    if (rec.__error) return `Error(${formatValue(rec.message)})`;
    if (isSetVal(v)) {
      const all = (v as SetVal).__set;
      const items = all.slice(0, 8).map((x) => formatValue(x, depth + 1));
      if (all.length > 8) items.push(`...(${all.length - 8} more)`);
      return depth > 1 ? "Set{...}" : `Set{ ${items.join(", ")} }`;
    }
    if (isMapVal(v)) {
      const all = (v as MapVal).__map;
      const items = all
        .slice(0, 6)
        .map(([k, val]) => `${formatValue(k, depth + 1)} → ${formatValue(val, depth + 1)}`);
      if (all.length > 6) items.push(`...(${all.length - 6} more)`);
      return depth > 1 ? "Map{...}" : `Map{ ${items.join(", ")} }`;
    }
    if (depth > 1) return "{...}";
    const keys = displayKeys(rec);
    if (keys.length === 0) return "{}";
    const shown = keys.slice(0, 5).map((k) => `${k}: ${formatValue(rec[k], depth + 1)}`);
    if (keys.length > 5) shown.push(`...(${keys.length - 5} more)`);
    return `{ ${shown.join(", ")} }`;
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
  /** root of the sandbox virtual DOM (document.body) — null until used */
  domRoot: DomVal | null = null;
  /** latest serialized DOM snapshot, reused across steps until a mutation */
  domSnap: DomSnapNode | null = null;
  domVersion = 0;
  private domSnapVersion = -1;

  constructor(env: Env) {
    this.curEnv = env;
  }

  /** bump whenever the program mutates the virtual DOM */
  touchDom() {
    this.domVersion++;
  }

  push(nodeId: string, desc: string, line: number, output?: string, error?: string, decisionValue?: boolean) {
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
      if (sc.label === "builtins") continue; // natives never appear in snapshots
      for (const [name, entry] of sc.vars) {
        if (isFn(entry.value) || isNative(entry.value) || isClass(entry.value)) continue;
        vars.push({ name, value: formatValue(entry.value), scope: sc.label });
      }
    }
    if (this.steps.length >= MAX_STEPS) {
      throw new RuntimeErrorX(
        "This program generates too many steps to visualize (limit 4000). Try smaller loops or input values.",
        line,
      );
    }
    // serialize the DOM tree only when a mutation happened since the last
    // step — unchanged steps reuse the same snapshot object reference.
    // domVersion starts at 0 and only touchDom() bumps it, so programs that
    // never touch the virtual DOM produce no snapshots at all (no DOM tab).
    let dom = this.domSnap;
    if (this.domRoot && this.domVersion > 0 && this.domVersion !== this.domSnapVersion) {
      dom = serializeDom(this.domRoot);
      this.domSnap = dom;
      this.domSnapVersion = this.domVersion;
    }
    this.steps.push({
      nodeId,
      desc,
      line,
      vars,
      output,
      error,
      stack: [...this.stack],
      decisionValue,
      dom: dom ?? undefined,
    });
  }

  /** capture output without a flowchart step (e.g. log inside arrow internals) */
  pushOutputOnly(text: string) {
    this.out.push(text);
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
  trunc: Math.trunc,
  sign: Math.sign,
  cbrt: Math.cbrt,
  log: Math.log,
  log2: Math.log2,
  log10: Math.log10,
  exp: Math.exp,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  atan2: Math.atan2,
  hypot: Math.hypot,
  random: () => Math.random(),
};

/** Math constants readable via plain property access, e.g. Math.PI */
const MATH_CONSTS: Record<string, number> = {
  PI: Math.PI,
  E: Math.E,
  LN2: Math.LN2,
  LN10: Math.LN10,
  SQRT2: Math.SQRT2,
};

/** Number constants readable via property access, e.g. Number.MAX_SAFE_INTEGER */
const NUMBER_CONSTS: Record<string, number> = {
  MAX_SAFE_INTEGER: Number.MAX_SAFE_INTEGER,
  MIN_SAFE_INTEGER: Number.MIN_SAFE_INTEGER,
  MAX_VALUE: Number.MAX_VALUE,
  MIN_VALUE: Number.MIN_VALUE,
  EPSILON: Number.EPSILON,
  POSITIVE_INFINITY: Number.POSITIVE_INFINITY,
  NEGATIVE_INFINITY: Number.NEGATIVE_INFINITY,
  NaN: NaN,
};

/** Number statics callable as Number.isInteger(x) etc. */
const NUMBER_STATIC_FNS: Record<string, (v: unknown) => unknown> = {
  isInteger: (v) => typeof v === "number" && Number.isInteger(v),
  isSafeInteger: (v) => typeof v === "number" && Number.isSafeInteger(v),
  isFinite: (v) => typeof v === "number" && Number.isFinite(v),
  isNaN: (v) => typeof v === "number" && Number.isNaN(v),
  parseFloat: (v) => parseFloat(jsToString(v)),
  parseInt: (v) => parseInt(jsToString(v), 10),
};

const ARRAY_CALLBACK_METHODS = new Set([
  "forEach",
  "map",
  "filter",
  "reduce",
  "reduceRight",
  "flatMap",
  "find",
  "findIndex",
  "findLast",
  "findLastIndex",
  "some",
  "every",
]);

class Interpreter {
  tracer!: Tracer;
  meta: FlowMeta;
  depth = 0;
  nodeHint = "";
  calls: CallNode[] = [];
  private openCallIds: number[] = [];
  /** node id used for steps created inside arrow/fn-expr bodies (no meta) */
  private inlineNode = "";
  /** root element of the sandbox virtual DOM (document.body) */
  private domBody: DomVal | null = null;
  /** document-level event handlers (addEventListener on document) */
  private domDocHandlers: Record<string, unknown[]> = {};

  constructor(meta: FlowMeta) {
    this.meta = meta;
  }

  private m(stmt: Stmt) {
    return this.meta.get(stmt);
  }

  run(program: { body: Stmt[] }): TraceResult {
    const builtins = new Env("builtins", null);
    this.declareBuiltins(builtins);
    const global = new Env("global", builtins);
    this.tracer = new Tracer(global);
    this.tracer.curEnv = global;
    this.tracer.domRoot = this.domBody;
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
      dom: this.tracer.domSnap ?? undefined,
      error,
    };
    this.tracer.steps.push(endStep);

    return { steps: this.tracer.steps, error, errorLine, calls: this.calls };
  }

  private declareBuiltins(env: Env) {
    const native = (name: string, fn: (args: unknown[]) => unknown) =>
      env.declare(name, { __native: true, name, fn } as NativeFn, true);
    native("parseInt", (a) => parseInt(jsToString(a[0]), 10));
    native("parseFloat", (a) => parseFloat(jsToString(a[0])));
    native("isNaN", (a) => Number.isNaN(a[0]) || (typeof a[0] !== "number" && isNaN(Number(a[0]))));
    native("isFinite", (a) => Number.isFinite(typeof a[0] === "number" ? a[0] : Number(a[0])));
    native("Number", (a) => (a.length === 0 ? 0 : typeof a[0] === "number" ? a[0] : Number(jsToString(a[0]))));
    native("String", (a) => (a.length === 0 ? "" : jsToString(a[0])));
    native("Boolean", (a) => Boolean(a[0]));
    // the `Math` namespace: constants via property access (Math.PI), functions
    // still take the Math.* special-case in evalCall (for assertNum errors);
    // declaring the record also makes `const f = Math.max; f(1,2)` work.
    const mathNs: Record<string, unknown> = { ...MATH_CONSTS };
    for (const [k, fn] of Object.entries(MATH_FNS)) {
      mathNs[k] = {
        __native: true,
        name: `Math.${k}`,
        fn: (a: unknown[]) => fn(...a.map((x) => Number(x))),
      } as NativeFn;
    }
    env.declare("Math", mathNs, true);
    // the `Error` pseudo-class for `throw new Error("msg")`
    env.declare(
      "Error",
      { __class: true, name: "Error", methods: [], closure: env } as ClassValue,
      true,
    );
    // the `document` namespace backing the DOM visualization tab: a tiny
    // virtual DOM whose mutations snapshot into the trace. Declared in the
    // builtins scope so it never appears in vars snapshots.
    const body = newEl("body");
    const touch = () => this.tracer?.touchDom();
    const documentNs: Record<string, unknown> = {
      body,
      createElement: {
        __native: true,
        name: "document.createElement",
        fn: (a: unknown[]) => {
          const tag = typeof a[0] === "string" && a[0].trim() !== "" ? a[0].trim() : "div";
          touch();
          return newEl(tag);
        },
      } as NativeFn,
      createTextNode: {
        __native: true,
        name: "document.createTextNode",
        fn: (a: unknown[]) => {
          const node = newEl("#text");
          node.text = jsToString(a[0]);
          touch();
          return node;
        },
      } as NativeFn,
      getElementById: {
        __native: true,
        name: "document.getElementById",
        fn: (a: unknown[]) => {
          const id = jsToString(a[0]);
          const find = (n: DomVal): DomVal | null => {
            if (n.attrs.id === id) return n;
            for (const c of n.children) {
              const hit = find(c);
              if (hit) return hit;
            }
            return null;
          };
          return find(body);
        },
      } as NativeFn,
      querySelector: {
        __native: true,
        name: "document.querySelector",
        fn: (a: unknown[]) => domQuery(body, jsToString(a[0])),
      } as NativeFn,
      querySelectorAll: {
        __native: true,
        name: "document.querySelectorAll",
        fn: (a: unknown[]) => {
          const out: DomVal[] = [];
          domQueryAll(body, jsToString(a[0]), out);
          return out;
        },
      } as NativeFn,
      createDocumentFragment: {
        __native: true,
        name: "document.createDocumentFragment",
        fn: () => {
          touch();
          return newEl("#fragment");
        },
      } as NativeFn,
      createComment: {
        __native: true,
        name: "document.createComment",
        fn: (a: unknown[]) => {
          const node = newEl("#comment");
          node.text = jsToString(a[0]);
          touch();
          return node;
        },
      } as NativeFn,
      addEventListener: {
        __native: true,
        name: "document.addEventListener",
        fn: (a: unknown[]) => {
          const type = jsToString(a[0]);
          if (!isFn(a[1]) && !isNative(a[1])) return;
          (this.domDocHandlers[type] ??= []).push(a[1]);
        },
      } as NativeFn,
      removeEventListener: {
        __native: true,
        name: "document.removeEventListener",
        fn: (a: unknown[]) => {
          const type = jsToString(a[0]);
          const list = this.domDocHandlers[type];
          if (!list) return;
          const i = list.indexOf(a[1]);
          if (i >= 0) list.splice(i, 1);
        },
      } as NativeFn,
    };
    env.declare("document", documentNs, true);
    this.domBody = body;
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
    const prevInline = this.inlineNode;
    this.nodeHint = meta ? (meta.decision ?? meta.entry) : prevHint;
    this.tracer.curEnv = env;
    try {
      this.execStmtInner(stmt, env, meta);
    } finally {
      this.nodeHint = prevHint;
      this.tracer.curEnv = prevEnv;
      this.inlineNode = prevInline;
    }
  }

  /** Resolve the node id for a tracer step inside a statement. */
  private nodeIdFor(stmtMeta: ReturnType<Interpreter["m"]>): string {
    if (stmtMeta) return stmtMeta.decision ?? stmtMeta.entry;
    return this.inlineNode || this.nodeHint || "";
  }

  private execStmtInner(stmt: Stmt, env: Env, meta: ReturnType<Interpreter["m"]>) {
    switch (stmt.kind) {
      case "VarDecl": {
        const rendered: string[] = [];
        for (const d of stmt.decls) {
          const value = d.init ? this.evalExpr(d.init, env) : undefined;
          if (d.pattern) {
            rendered.push(`${patternSrcLabel(d.pattern)} = ${formatValue(value)}`);
            this.bindPattern(d.pattern, value, env, stmt.decl === "const", stmt.line);
          } else if (d.name) {
            env.declare(d.name, value, stmt.decl === "const");
            rendered.push(`${d.name} = ${formatValue(value)}`);
          }
        }
        const nodeId = this.nodeIdFor(meta);
        if (nodeId) {
          this.tracer.push(nodeId, `${stmt.decl} ${rendered.join(", ")}`, stmt.line);
        }
        return;
      }

      case "Block": {
        this.execSeq(stmt.body, env);
        return;
      }

      case "ExprStmt": {
        const expr = stmt.expr;

        // console.log statement
        if (expr.kind === "Call" && expr.callee.kind === "Member" && !expr.callee.computed && expr.callee.obj.kind === "Ident" && expr.callee.obj.name === "console" && expr.callee.prop === "log") {
          const args = expr.args.map((a) => this.evalExpr(a, env));
          const text = args.map((a) => jsToString(a)).join(" ");
          const nodeId = this.nodeIdFor(meta);
          if (nodeId) this.tracer.push(nodeId, `print ${text}`, stmt.line, text);
          else this.tracer.pushOutputOnly(text);
          return;
        }

        if (expr.kind === "Assign") {
          const value = this.evalExpr(expr.value, env);
          const desc =
            expr.op === "="
              ? `${exprSrc(expr.target)} = ${formatValue(value)}`
              : `${exprSrc(expr)} → ${formatValue(value)}`;
          this.performAssign(expr, value, env);
          const nodeId = this.nodeIdFor(meta);
          if (nodeId) this.tracer.push(nodeId, desc, stmt.line);
          return;
        }

        const value = this.evalExpr(expr, env);
        const desc = `${exprSrc(expr)} → ${formatValue(value)}`;
        const nodeId = this.nodeIdFor(meta);
        if (nodeId) this.tracer.push(nodeId, desc, stmt.line);
        return;
      }

      case "If": {
        const test = this.evalExpr(stmt.test, env);
        const truthy = Boolean(test);
        const nodeId = this.nodeIdFor(meta);
        if (nodeId) {
          this.tracer.push(nodeId, `${exprSrc(stmt.test)} → ${formatValue(truthy)}`, stmt.line, undefined, undefined, truthy);
        }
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
          const nodeId = this.nodeIdFor(meta);
          if (nodeId) {
            this.tracer.push(nodeId, `${exprSrc(stmt.test)} → ${formatValue(Boolean(test))}`, stmt.line, undefined, undefined, Boolean(test));
          }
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

      case "DoWhile": {
        while (true) {
          try {
            this.execSeq(stmt.body, env);
          } catch (e) {
            if (e instanceof BreakSignal) break;
            if (e instanceof ContinueSignal) {
              // fall through to the test
            } else {
              throw e;
            }
          }
          const test = this.evalExpr(stmt.test, env);
          const nodeId = this.nodeIdFor(meta);
          if (nodeId) {
            this.tracer.push(nodeId, `${exprSrc(stmt.test)} → ${formatValue(Boolean(test))}`, stmt.line, undefined, undefined, Boolean(test));
          }
          if (!test) break;
        }
        return;
      }

      case "For": {
        if (stmt.init) this.execStmt(stmt.init, env);
        while (true) {
          const test = stmt.test ? this.evalExpr(stmt.test, env) : true;
          const nodeId = this.nodeIdFor(meta);
          if (nodeId) {
            this.tracer.push(nodeId, `${exprSrc(stmt.test)} → ${formatValue(Boolean(test))}`, stmt.line, undefined, undefined, Boolean(test));
          }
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
            const updNode = meta?.update;
            if (updNode) this.tracer.push(updNode, `${exprSrc(stmt.update)} → ${formatValue(v)}`, stmt.line);
          }
        }
        return;
      }

      case "ForOf": {
        const iterable = this.evalExpr(stmt.iterable, env);
        let items: unknown[];
        if (Array.isArray(iterable)) items = iterable;
        else if (typeof iterable === "string") items = iterable.split("");
        else if (isSetVal(iterable)) items = [...iterable.__set];
        else if (isMapVal(iterable)) items = iterable.__map.map(([k, v]) => [k, v]);
        else items = [];
        const decisionNode = meta?.decision ?? "";
        const bindingLabel = typeof stmt.pattern === "string" ? stmt.pattern : patternSrcLabel(stmt.pattern);
        for (const item of items) {
          if (decisionNode) {
            this.tracer.push(
              decisionNode,
              `${bindingLabel} = ${formatValue(item)}`,
              stmt.line,
              undefined,
              undefined,
              true,
            );
          }
          this.bindForOfPattern(stmt.pattern, item, env, stmt.line);
          try {
            this.execSeq(stmt.body, env);
          } catch (e) {
            if (e instanceof BreakSignal) break;
            if (e instanceof ContinueSignal) continue;
            throw e;
          }
        }
        if (decisionNode) {
          this.tracer.push(decisionNode, "no more items", stmt.line, undefined, undefined, false);
        }
        return;
      }

      case "ForIn": {
        const objVal = this.evalExpr(stmt.object, env);
        let keys: string[];
        if (isSetVal(objVal) || isMapVal(objVal)) keys = []; // Set/Map have no enumerable own props
        else if (isRecord(objVal)) keys = Object.keys(objVal as Record<string, unknown>);
        else if (Array.isArray(objVal)) keys = objVal.map((_, i) => String(i));
        else if (typeof objVal === "string") keys = objVal.split("").map((_, i) => String(i));
        else keys = [];
        const decisionNode = meta?.decision ?? "";
        for (const key of keys) {
          if (decisionNode) {
            this.tracer.push(decisionNode, `key ${key}`, stmt.line, undefined, undefined, true);
          }
          this.bindForOfPattern(stmt.pattern, key, env, stmt.line);
          try {
            this.execSeq(stmt.body, env);
          } catch (e) {
            if (e instanceof BreakSignal) break;
            if (e instanceof ContinueSignal) continue;
            throw e;
          }
        }
        if (decisionNode) {
          this.tracer.push(decisionNode, "no more keys", stmt.line, undefined, undefined, false);
        }
        return;
      }

      case "Switch": {
        const disc = this.evalExpr(stmt.discriminant, env);
        const cases = stmt.cases;
        let startIdx = -1;
        for (let i = 0; i < cases.length; i++) {
          const c = cases[i];
          if (c.test && this.evalExpr(c.test, env) === disc) {
            startIdx = i;
            break;
          }
        }
        if (startIdx < 0) startIdx = cases.findIndex((c) => !c.test);
        if (startIdx < 0) return;
        const flat = cases.slice(startIdx).flatMap((c) => c.body);
        try {
          this.execSeq(flat, env);
        } catch (e) {
          if (e instanceof BreakSignal) return;
          throw e;
        }
        return;
      }

      case "Try": {
        try {
          try {
            this.execSeq(stmt.body, env);
          } catch (e) {
            if (e instanceof RuntimeErrorX && stmt.catchBody) {
              const errVal: Record<string, unknown> = { message: e.message, __error: true };
              const nodeId = this.nodeIdFor(meta);
              if (nodeId) {
                this.tracer.push(nodeId, `caught Error: ${e.message}`, stmt.line);
              }
              if (stmt.catchParam) {
                env.declare(stmt.catchParam, errVal, false);
              }
              this.execSeq(stmt.catchBody, env);
            } else {
              throw e;
            }
          }
        } finally {
          if (stmt.finallyBody) {
            this.execSeq(stmt.finallyBody, env);
          }
        }
        return;
      }

      case "Throw": {
        const value = this.evalExpr(stmt.expr, env);
        const message = isRecord(value) ? jsToString((value as Record<string, unknown>).message ?? value) : jsToString(value);
        throw new RuntimeErrorX(message, stmt.line);
      }

      case "Break": {
        const nodeId = this.nodeIdFor(meta);
        if (nodeId) this.tracer.push(nodeId, "break out of loop", stmt.line);
        throw new BreakSignal();
      }

      case "Continue": {
        const nodeId = this.nodeIdFor(meta);
        if (nodeId) this.tracer.push(nodeId, "continue to next iteration", stmt.line);
        throw new ContinueSignal();
      }

      case "Return": {
        const value = stmt.value ? this.evalExpr(stmt.value, env) : undefined;
        const nodeId = this.nodeIdFor(meta);
        if (nodeId) this.tracer.push(nodeId, `return ${formatValue(value)}`, stmt.line);
        throw new ReturnSignal(value);
      }

      case "FuncDecl": {
        const fm = this.meta.get(stmt);
        env.declare(
          stmt.name,
          {
            __fn: true,
            name: stmt.name,
            params: stmt.params,
            body: stmt.body,
            closure: env,
            fnMeta: fm ? { fnStart: fm.fnStart, fnEnd: fm.fnEnd } : undefined,
          } as FnValue,
          false,
        );
        // no visible step: declaration is set up silently
        return;
      }

      case "ClassDecl": {
        env.declare(
          stmt.name,
          { __class: true, name: stmt.name, ctor: stmt.ctor, methods: stmt.methods, closure: env } as ClassValue,
          false,
        );
        return;
      }
    }
  }

  /** Bind a for-of / for-in loop variable for this iteration. */
  private bindForOfPattern(
    pattern: string | import("./parser").BindingPattern,
    value: unknown,
    env: Env,
    line: number,
  ) {
    if (typeof pattern === "string") {
      if (env.vars.has(pattern)) env.assign(pattern, value);
      else env.declare(pattern, value, false);
      return;
    }
    this.bindPattern(pattern, value, env, false, line);
  }

  /** Bind a destructuring pattern's names in env. */
  private bindPattern(
    pattern: import("./parser").BindingPattern,
    value: unknown,
    env: Env,
    isConst: boolean,
    line: number,
  ) {
    if (pattern.kind === "array") {
      if (!Array.isArray(value)) {
        throw new RuntimeErrorX(`Cannot destructure ${formatValue(value)} — not an array`, line);
      }
      pattern.entries.forEach((entry, idx) => {
        env.declare(entry.name, value[idx], isConst);
      });
      return;
    }
    if (!isRecord(value)) {
      throw new RuntimeErrorX(`Cannot destructure ${formatValue(value)} — not an object`, line);
    }
    const rec = value as Record<string, unknown>;
    for (const entry of pattern.entries) {
      env.declare(entry.name, rec[entry.prop ?? entry.name], isConst);
    }
  }

  performAssign(expr: Extract<Expr, { kind: "Assign" }>, value: unknown, env: Env) {
    if (expr.target.kind === "Ident") {
      if (expr.op === "=") {
        env.assign(expr.target.name, value);
        return;
      }
      if (expr.op === "&&=") {
        const cur = env.lookup(expr.target.name).value;
        if (cur) env.assign(expr.target.name, value);
        return;
      }
      if (expr.op === "||=") {
        const cur = env.lookup(expr.target.name).value;
        if (!cur) env.assign(expr.target.name, value);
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
      if (Array.isArray(obj)) {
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
      if (isRecord(obj)) {
        const key = jsToString(index);
        const rec = obj as Record<string, unknown>;
        if (expr.op === "=") {
          rec[key] = value;
          return;
        }
        const binOp = expr.op.slice(0, -1);
        rec[key] = this.applyBinary(binOp, rec[key], value, expr.line);
        return;
      }
      throw new RuntimeErrorX("Cannot index a non-array value", expr.line);
    }
    if (expr.target.kind === "Member" && !expr.target.computed) {
      const obj = this.evalExpr(expr.target.obj, env);
      // DOM element property assignment (el.textContent = ..., el.id = ...)
      if (isDomVal(obj)) {
        const el = obj;
        if (expr.op !== "=") {
          throw new RuntimeErrorX(`.${expr.target.prop} compound assignment is not supported on DOM elements`, expr.line);
        }
        switch (expr.target.prop) {
          case "textContent":
          case "innerText":
            el.text = jsToString(value);
            el.children = [];
            this.tracer.touchDom();
            return;
          case "innerHTML": {
            el.children = parseHtml(jsToString(value));
            for (const c of el.children) c.__parent = el;
            el.text = "";
            this.tracer.touchDom();
            return;
          }
          case "id":
            el.attrs.id = jsToString(value);
            this.tracer.touchDom();
            return;
          case "className":
          case "class":
            el.attrs.class = jsToString(value);
            this.tracer.touchDom();
            return;
          case "style":
            if (typeof value === "string") el.style = parseStyle(value);
            else if (isRecord(value)) el.style = { ...(value as Record<string, string>) };
            (el.style as Record<string, unknown>).__styleOf = el;
            this.tracer.touchDom();
            return;
          case "dataset":
            // el.dataset = {...} — merge all entries into data-* attributes
            if (isRecord(value)) {
              for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
                el.attrs[`data-${camelToKebab(k)}`] = jsToString(v);
              }
              this.tracer.touchDom();
            }
            return;
          default:
            throw new RuntimeErrorX(
              `Cannot assign to '.${expr.target.prop}' on a DOM element — use setAttribute()`,
              expr.line,
            );
        }
      }
      if (isRecord(obj)) {
        const rec = obj as Record<string, unknown>;
        const isStyleWrite = !!rec.__styleOf; // writing el.style.someProp
        if (expr.op === "=") {
          rec[expr.target.prop] = value;
          if (isStyleWrite) this.tracer.touchDom();
          return;
        }
        if (expr.op === "&&=") {
          if (rec[expr.target.prop]) rec[expr.target.prop] = value;
          if (isStyleWrite) this.tracer.touchDom();
          return;
        }
        if (expr.op === "||=") {
          if (!rec[expr.target.prop]) rec[expr.target.prop] = value;
          if (isStyleWrite) this.tracer.touchDom();
          return;
        }
        const binOp = expr.op.slice(0, -1);
        rec[expr.target.prop] = this.applyBinary(binOp, rec[expr.target.prop], value, expr.line);
        if (isStyleWrite) this.tracer.touchDom();
        return;
      }
      throw new RuntimeErrorX(
        `Cannot set property '.${expr.target.prop}' on ${formatValue(obj)}`,
        expr.line,
      );
    }
    throw new RuntimeErrorX("Invalid assignment target", expr.line);
  }

  applyBinary(op: string, left: unknown, right: unknown, line: number): unknown {
    switch (op) {
      case "+": {
        if (typeof left === "string" || typeof right === "string") {
          return jsToString(left) + jsToString(right);
        }
        if (Array.isArray(left) || Array.isArray(right)) {
          return jsToString(left) + jsToString(right);
        }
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
        if ((right as number) === 0) throw new RuntimeErrorX("Division by zero", line);
        this.assertNum(right, line, "/");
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

      case "This":
        return env.lookup("this").value;

      case "Unary": {
        if (e.op === "typeof") {
          const v = this.evalExpr(e.arg, env);
          if (v === undefined) return "undefined";
          if (v === null) return "object";
          if (Array.isArray(v)) return "object";
          return typeof v;
        }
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
            if (typeof l === "string" && typeof r === "string") {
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
        if (e.op === "??") {
          return l !== null && l !== undefined ? l : this.evalExpr(e.right, env);
        }
        return l ? l : this.evalExpr(e.right, env);
      }

      case "Ternary":
        return this.evalExpr(e.test, env) ? this.evalExpr(e.cons, env) : this.evalExpr(e.alt, env);

      case "ArrayLit": {
        const out: unknown[] = [];
        for (const item of e.items) {
          if (item.kind === "Spread") {
            const spread = this.evalExpr(item.arg, env);
            if (Array.isArray(spread)) out.push(...spread);
            else if (typeof spread === "string") out.push(...spread.split(""));
            else if (isSetVal(spread)) out.push(...spread.__set);
            else if (isMapVal(spread)) out.push(...spread.__map);
            else if (isRecord(spread)) out.push(...Object.values(spread as Record<string, unknown>));
            else throw new RuntimeErrorX(`${formatValue(spread)} is not iterable`, item.line);
          } else {
            out.push(this.evalExpr(item, env));
          }
        }
        return out;
      }

      case "ObjectLit": {
        const rec: Record<string, unknown> = {};
        for (const prop of e.props) {
          const key = prop.computed ? jsToString(this.evalExpr(prop.computed, env)) : prop.key;
          rec[key] = this.evalExpr(prop.value, env);
        }
        return rec;
      }

      case "Template": {
        let out = "";
        for (const part of e.parts) {
          out += typeof part === "string" ? part : jsToString(this.evalExpr(part, env));
        }
        return out;
      }

      case "Spread":
        // spread outside arrays/calls evaluates to the value itself
        return this.evalExpr(e.arg, env);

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
        if (e.target.kind === "Member" && !e.target.computed) {
          const obj = this.evalExpr(e.target.obj, env);
          if (isRecord(obj)) {
            const rec = obj as Record<string, unknown>;
            const cur = rec[e.target.prop];
            this.assertNum(cur, e.line, e.op);
            const next = e.op === "++" ? cur + 1 : cur - 1;
            rec[e.target.prop] = next;
            return e.prefix ? next : cur;
          }
        }
        throw new RuntimeErrorX("Invalid target for update", e.line);
      }

      case "Assign": {
        const value = this.evalExpr(e.value, env);
        this.performAssign(e, value, env);
        return value;
      }

      case "Member": {
        return this.evalMember(e, env);
      }

      case "ArrowFn": {
        const am = this.meta.get(e);
        return {
          __fn: true,
          name: am?.fnName ?? e.name ?? "arrow",
          params: e.params,
          body: e.body,
          closure: env,
          fnMeta: am ? { fnStart: am.fnStart, fnEnd: am.fnEnd, fnBodyNode: am.fnBodyNode } : undefined,
        } as FnValue;
      }

      case "FnExpr": {
        const fm2 = this.meta.get(e);
        return {
          __fn: true,
          name: fm2?.fnName ?? e.name ?? "anonymous",
          params: e.params,
          body: e.body,
          closure: env,
          fnMeta: fm2 ? { fnStart: fm2.fnStart, fnEnd: fm2.fnEnd, fnBodyNode: fm2.fnBodyNode } : undefined,
        } as FnValue;
      }

      case "New":
        return this.evalNew(e, env);

      case "Call":
        return this.evalCall(e, env);
    }
  }

  private evalMember(e: Extract<Expr, { kind: "Member" }>, env: Env): unknown {
    const obj = this.evalExpr(e.obj, env);
    if ((obj === null || obj === undefined) && e.optional) return undefined;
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
      if (isRecord(obj)) {
        return (obj as Record<string, unknown>)[jsToString(index)];
      }
      throw new RuntimeErrorX(`${formatValue(obj)} cannot be indexed`, e.line);
    }
    // non-computed property access
    if (e.prop === "length") {
      if (Array.isArray(obj)) return obj.length;
      if (typeof obj === "string") return obj.length;
      throw new RuntimeErrorX(`${formatValue(obj)} has no length`, e.line);
    }
    if (isNative(obj)) {
      // Number.MAX_SAFE_INTEGER etc. — constants on the Number builtin
      const nat = obj as NativeFn;
      if (nat.name === "Number" && e.prop in NUMBER_CONSTS) return NUMBER_CONSTS[e.prop];
    }
    if (isSetVal(obj)) {
      if (e.prop === "size") return obj.__set.length;
      throw new RuntimeErrorX(`Set has no property '.${e.prop}'`, e.line);
    }
    if (isMapVal(obj)) {
      if (e.prop === "size") return obj.__map.length;
      throw new RuntimeErrorX(`Map has no property '.${e.prop}'`, e.line);
    }
    if (isDomVal(obj)) {
      const el = obj;
      const firstElementIdx = () => el.children.findIndex((c) => c.tag !== "#text" && c.tag !== "#comment");
      const lastElementIdx = () => {
        for (let i = el.children.length - 1; i >= 0; i--) {
          if (el.children[i].tag !== "#text" && el.children[i].tag !== "#comment") return i;
        }
        return -1;
      };
      switch (e.prop) {
        case "textContent":
        case "innerText":
          return el.text;
        case "innerHTML":
          return buildHtml(el.children);
        case "outerHTML":
          return el.tag === "#text"
            ? el.text
            : `<${el.tag}${Object.entries(el.attrs)
                .map(([k, v]) => ` ${k}="${v}"`)
                .join("")}>${el.text}${buildHtml(el.children)}</${el.tag}>`;
        case "id":
          return el.attrs.id ?? "";
        case "className":
        case "class":
          return el.attrs.class ?? "";
        case "tagName":
        case "tag":
          return el.tag === "#text" ? "" : el.tag.toUpperCase();
        case "nodeName":
          return el.tag === "#text" ? "#text" : el.tag === "#comment" ? "#comment" : el.tag.toUpperCase();
        case "nodeType":
          return el.tag === "#text" ? 3 : el.tag === "#comment" ? 8 : el.tag === "#fragment" ? 11 : 1;
        case "children":
          return [...el.children];
        case "childElementCount":
          return el.children.filter((c) => c.tag !== "#text" && c.tag !== "#comment").length;
        case "parentElement":
        case "parentNode":
          return el.__parent;
        case "firstChild":
          return el.children[0] ?? null;
        case "lastChild":
          return el.children[el.children.length - 1] ?? null;
        case "firstElementChild": {
          const i = firstElementIdx();
          return i >= 0 ? el.children[i] : null;
        }
        case "lastElementChild": {
          const i = lastElementIdx();
          return i >= 0 ? el.children[i] : null;
        }
        case "nextSibling":
        case "previousSibling": {
          if (!el.__parent) return null;
          const sibs = el.__parent.children;
          const i = sibs.indexOf(el);
          const t = e.prop === "nextSibling" ? i + 1 : i - 1;
          return sibs[t] ?? null;
        }
        case "nextElementSibling":
        case "previousElementSibling": {
          if (!el.__parent) return null;
          const sibs = el.__parent.children;
          const i = sibs.indexOf(el);
          if (e.prop === "nextElementSibling") {
            for (let t = i + 1; t < sibs.length; t++) {
              if (sibs[t].tag !== "#text" && sibs[t].tag !== "#comment") return sibs[t];
            }
            return null;
          }
          for (let t = i - 1; t >= 0; t--) {
            if (sibs[t].tag !== "#text" && sibs[t].tag !== "#comment") return sibs[t];
          }
          return null;
        }
        case "attributes":
          return { ...el.attrs };
        case "dataset":
          return makeDataset(el, () => this.tracer?.touchDom());
        case "style":
          return el.style;
        case "classList":
          return {
            length: classListArr(el).length,
            value: el.attrs.class ?? "",
            add: {
              __native: true,
              name: "classList.add",
              fn: (a: unknown[]) => {
                const arr = classListArr(el);
                for (const x of a) {
                  const c = jsToString(x);
                  if (c && !arr.includes(c)) arr.push(c);
                }
                setClassList(el, arr);
                this.tracer.touchDom();
              },
            } as NativeFn,
            remove: {
              __native: true,
              name: "classList.remove",
              fn: (a: unknown[]) => {
                const drop = new Set(a.map((x) => jsToString(x)));
                setClassList(
                  el,
                  classListArr(el).filter((c) => !drop.has(c)),
                );
                this.tracer.touchDom();
              },
            } as NativeFn,
            toggle: {
              __native: true,
              name: "classList.toggle",
              fn: (a: unknown[]) => {
                const c = jsToString(a[0]);
                const force = typeof a[1] === "boolean" ? a[1] : undefined;
                const arr = classListArr(el);
                const i = arr.indexOf(c);
                const add = force !== undefined ? force : i < 0;
                if (add && i < 0) arr.push(c);
                else if (!add && i >= 0) arr.splice(i, 1);
                setClassList(el, arr);
                this.tracer.touchDom();
                return add;
              },
            } as NativeFn,
            replace: {
              __native: true,
              name: "classList.replace",
              fn: (a: unknown[]) => {
                const oldC = jsToString(a[0]);
                const newC = jsToString(a[1]);
                const arr = classListArr(el);
                const i = arr.indexOf(oldC);
                if (i < 0) return false;
                arr[i] = newC;
                setClassList(el, arr);
                this.tracer.touchDom();
                return true;
              },
            } as NativeFn,
            item: {
              __native: true,
              name: "classList.item",
              fn: (a: unknown[]) => classListArr(el)[typeof a[0] === "number" ? a[0] : -1] ?? null,
            } as NativeFn,
            contains: {
              __native: true,
              name: "classList.contains",
              fn: (a: unknown[]) => classListArr(el).includes(jsToString(a[0])),
            } as NativeFn,
          };
        default:
          throw new RuntimeErrorX(`DOM element has no property '.${e.prop}'`, e.line);
      }
    }
    if (isRecord(obj)) {
      const rec = obj as Record<string, unknown>;
      if (rec.__error && e.prop === "message") return rec.message;
      const val = rec[e.prop];
      return val === undefined ? undefined : val;
    }
    throw new RuntimeErrorX(`Unknown property '.${e.prop}' on ${formatValue(obj)}`, e.line);
  }

  private evalNew(e: Extract<Expr, { kind: "New" }>, env: Env): unknown {
    // Set / Map constructors — handled before any env lookup since they are
    // builtin namespaces, not user-declared classes
    if (e.callee.kind === "Ident" && (e.callee.name === "Set" || e.callee.name === "Map")) {
      const arg = e.args.length > 0 ? this.evalExpr(e.args[0], env) : undefined;
      if (e.callee.name === "Set") {
        const items: unknown[] = [];
        if (arg !== undefined) {
          const src: unknown[] = [];
          collectInto(arg, src, e.line);
          // Set semantics: duplicate elements collapse on construction
          for (const it of src) {
            if (!items.some((x) => keyEq(x, it))) items.push(it);
          }
        }
        return { __set: items } as SetVal;
      }
      const entries: Array<[unknown, unknown]> = [];
      if (arg !== undefined) {
        const pairs: unknown[] = [];
        collectInto(arg, pairs, e.line);
        for (const pair of pairs) {
          if (Array.isArray(pair) && pair.length >= 2) entries.push([pair[0], pair[1]]);
          else throw new RuntimeErrorX("Map constructor expects an array of [key, value] pairs", e.line);
        }
      }
      return { __map: entries } as MapVal;
    }
    let classVal: unknown;
    if (e.callee.kind === "Ident") {
      classVal = env.lookup(e.callee.name).value;
    } else if (e.callee.kind === "Member" && !e.callee.computed && e.callee.obj.kind === "Ident") {
      const obj = env.lookup(e.callee.obj.name).value;
      if (isRecord(obj)) classVal = (obj as Record<string, unknown>)[e.callee.prop];
    }
    if (isClass(classVal)) {
      const val = classVal;
      const args = e.args.map((a) => this.evalExpr(a, env));
      if (val.name === "Error") {
        return { message: args.length > 0 ? jsToString(args[0]) : "", __error: true };
      }
      const instance: Record<string, unknown> = { __className: val.name };
      // copy methods onto the instance (data-last lookup wins)
      for (const method of val.methods) {
        instance[method.name] = { __fn: true, name: `${val.name}.${method.name}`, params: method.params, body: method.body, closure: val.closure } as FnValue;
      }
      if (val.ctor) {
        const ctorFn: FnValue = {
          __fn: true,
          name: `${val.name}.constructor`,
          params: val.ctor.params,
          body: val.ctor.body,
          closure: val.closure,
        };
        this.callFunction(ctorFn, args, e.line, "", instance);
      }
      return instance;
    }
    throw new RuntimeErrorX("Unsupported constructor call", e.line);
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

      // Number.* statics (Number.isInteger, Number.parseFloat, ...)
      if (callee.obj.kind === "Ident" && callee.obj.name === "Number") {
        const fn = NUMBER_STATIC_FNS[callee.prop];
        if (!fn) throw new RuntimeErrorX(`Number.${callee.prop} is not supported`, e.line);
        const arg = e.args.length > 0 ? this.evalExpr(e.args[0], env) : undefined;
        return fn(arg);
      }

      // global namespaces
      if (callee.obj.kind === "Ident") {
        const ns = callee.obj.name;
        if (ns === "JSON") {
          const args = e.args.map((a) => this.evalExpr(a, env));
          if (callee.prop === "stringify") {
            const clean = (v: unknown): unknown => {
              if (Array.isArray(v)) return v.map(clean);
              if (isRecord(v)) {
                const rec: Record<string, unknown> = {};
                for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
                  if (!isFn(val) && !isNative(val) && !k.startsWith("__")) rec[k] = clean(val);
                }
                return rec;
              }
              return v;
            };
            return JSON.stringify(clean(args[0]));
          }
          if (callee.prop === "parse") {
            return JSON.parse(jsToString(args[0]));
          }
          throw new RuntimeErrorX(`JSON.${callee.prop} is not supported`, e.line);
        }
        if (ns === "Object") {
          const args = e.args.map((a) => this.evalExpr(a, env));
          const target = args[0];
          if (callee.prop === "keys") {
            if (Array.isArray(target)) return target.map((_, i) => String(i));
            if (isRecord(target)) return Object.keys(target as Record<string, unknown>).filter((k) => !k.startsWith("__"));
            throw new RuntimeErrorX("Object.keys requires an object", e.line);
          }
          if (callee.prop === "values") {
            if (isRecord(target)) {
              return Object.entries(target as Record<string, unknown>)
                .filter(([k, v]) => !k.startsWith("__") && !isFn(v) && !isNative(v))
                .map(([, v]) => v);
            }
            throw new RuntimeErrorX("Object.values requires an object", e.line);
          }
          if (callee.prop === "entries") {
            if (isRecord(target)) {
              return Object.entries(target as Record<string, unknown>)
                .filter(([k, v]) => !k.startsWith("__") && !isFn(v) && !isNative(v))
                .map(([k, v]) => [k, v]);
            }
            throw new RuntimeErrorX("Object.entries requires an object", e.line);
          }
          if (callee.prop === "assign") {
            if (isRecord(args[0]) && isRecord(args[1])) {
              Object.assign(args[0] as Record<string, unknown>, args[1] as Record<string, unknown>);
              return args[0];
            }
          }
          throw new RuntimeErrorX(`Object.${callee.prop} is not supported`, e.line);
        }
        if (ns === "Array") {
          const target = e.args.length > 0 ? this.evalExpr(e.args[0], env) : undefined;
          if (callee.prop === "isArray") return Array.isArray(target);
          if (callee.prop === "from") {
            const out: unknown[] = [];
            if (target !== undefined) collectInto(target, out, e.line);
            // optional mapping callback: Array.from(src, fn)
            if (e.args.length > 1) {
              const cb = this.evalExpr(e.args[1], env);
              if (!isFn(cb) && !isNative(cb)) throw new RuntimeErrorX("Array.from mapping argument must be a function", e.line);
              for (let i = 0; i < out.length; i++) {
                if (isFn(cb)) out[i] = this.callFunction(cb, [out[i], i], e.line, "");
                else out[i] = (cb as NativeFn).fn([out[i], i]);
              }
            }
            return out;
          }
        }
        if (ns === "console") {
          if (callee.prop === "log") {
            const args = e.args.map((a) => this.evalExpr(a, env));
            const text = args.map((a) => jsToString(a)).join(" ");
            this.tracer.out.push(text);
            return undefined;
          }
          throw new RuntimeErrorX(`console.${callee.prop} is not supported`, e.line);
        }
      }

      const obj = this.evalExpr(callee.obj, env);
      const callArgs = () => {
        const args: unknown[] = [];
        for (const a of e.args) {
          if (a.kind === "Spread") {
            const spread = this.evalExpr(a.arg, env);
            if (Array.isArray(spread)) args.push(...spread);
            else if (typeof spread === "string") args.push(...spread.split(""));
            else if (isSetVal(spread)) args.push(...spread.__set);
            else if (isMapVal(spread)) args.push(...spread.__map);
            else throw new RuntimeErrorX("Spread argument must be an array, string, Set or Map", a.line);
          } else {
            args.push(this.evalExpr(a, env));
          }
        }
        return args;
      };

      // Set methods (tagged record keeps the value JSON-serializable for the trace)
      if (isSetVal(obj)) {
        const s = obj.__set;
        const args = callArgs();
        switch (callee.prop) {
          case "add": {
            const v = args[0];
            if (!s.some((x) => keyEq(x, v))) s.push(v);
            return obj; // chaining: s.add(1).add(2)
          }
          case "has":
            return s.some((x) => keyEq(x, args[0]));
          case "delete": {
            const i = s.findIndex((x) => keyEq(x, args[0]));
            if (i >= 0) s.splice(i, 1);
            return i >= 0;
          }
          case "clear":
            s.length = 0;
            return undefined;
          case "size":
            return s.length;
          case "forEach": {
            const cb = args[0];
            if (!isFn(cb) && !isNative(cb)) throw new RuntimeErrorX(".forEach() requires a function argument", e.line);
            for (const v of [...s]) {
              if (isFn(cb)) this.callFunction(cb, [v, v, obj], e.line, "");
              else (cb as NativeFn).fn([v, v, obj]);
            }
            return undefined;
          }
          case "values":
          case "keys":
            return [...s];
          case "entries":
            return s.map((v) => [v, v]);
          case "union":
          case "intersection":
          case "difference":
          case "symmetricDifference": {
            const other = args[0];
            const otherItems: unknown[] = [];
            if (isSetVal(other)) otherItems.push(...other.__set);
            else collectInto(other, otherItems, e.line);
            const inOther = (x: unknown) => otherItems.some((y) => keyEq(x, y));
            const out: unknown[] = [];
            const pushUnique = (x: unknown) => {
              if (!out.some((y) => keyEq(x, y))) out.push(x);
            };
            if (callee.prop === "union") {
              for (const x of s) pushUnique(x);
              for (const x of otherItems) pushUnique(x);
            } else if (callee.prop === "intersection") {
              for (const x of s) if (inOther(x)) pushUnique(x);
            } else if (callee.prop === "difference") {
              for (const x of s) if (!inOther(x)) pushUnique(x);
            } else {
              for (const x of s) if (!inOther(x)) pushUnique(x);
              for (const x of otherItems) if (!s.some((y) => keyEq(x, y))) pushUnique(x);
            }
            return { __set: out } as SetVal;
          }
          case "isSubsetOf":
          case "isSupersetOf": {
            const other = args[0];
            if (!isSetVal(other)) throw new RuntimeErrorX(`.${callee.prop}() requires a Set argument`, e.line);
            const o = other.__set;
            return callee.prop === "isSubsetOf"
              ? s.every((x) => o.some((y) => keyEq(x, y)))
              : o.every((x) => s.some((y) => keyEq(x, y)));
          }
          default:
            throw new RuntimeErrorX(`Set method '.${callee.prop}()' is not supported`, e.line);
        }
      }

      // Map methods
      if (isMapVal(obj)) {
        const m = obj.__map;
        const args = callArgs();
        switch (callee.prop) {
          case "set": {
            const k = args[0];
            const v = args[1];
            const i = mapKeyIndex(m, k);
            if (i >= 0) m[i] = [k, v];
            else m.push([k, v]);
            return obj; // chaining: m.set("a",1).set("b",2)
          }
          case "get": {
            const i = mapKeyIndex(m, args[0]);
            return i >= 0 ? m[i][1] : undefined;
          }
          case "has":
            return mapKeyIndex(m, args[0]) >= 0;
          case "delete": {
            const i = mapKeyIndex(m, args[0]);
            if (i >= 0) m.splice(i, 1);
            return i >= 0;
          }
          case "clear":
            m.length = 0;
            return undefined;
          case "size":
            return m.length;
          case "forEach": {
            const cb = args[0];
            if (!isFn(cb) && !isNative(cb)) throw new RuntimeErrorX(".forEach() requires a function argument", e.line);
            for (const [k, v] of [...m]) {
              if (isFn(cb)) this.callFunction(cb, [v, k, obj], e.line, "");
              else (cb as NativeFn).fn([v, k, obj]);
            }
            return undefined;
          }
          case "keys":
            return m.map(([k]) => k);
          case "values":
            return m.map(([, v]) => v);
          case "entries":
            return m.map(([k, v]) => [k, v]);
          default:
            throw new RuntimeErrorX(`Map method '.${callee.prop}()' is not supported`, e.line);
        }
      }

      // DOM element methods (virtual DOM backing the DOM visualization tab)
      if (isDomVal(obj)) {
        const el = obj;
        const args = callArgs();
        const fireEvent = (target: DomVal, type: string, line: number): number => {
          // bubble from target up to document.body, then fire document handlers
          let fired = 0;
          for (let n: DomVal | null = target; n; n = n.__parent) {
            for (const h of n.handlers?.[type] ?? []) {
              if (isFn(h)) this.callFunction(h, [target], line, "");
              else if (isNative(h)) (h as NativeFn).fn([target]);
              fired++;
            }
          }
          for (const h of this.domDocHandlers[type] ?? []) {
            if (isFn(h)) this.callFunction(h, [target], line, "");
            else if (isNative(h)) (h as NativeFn).fn([target]);
            fired++;
          }
          return fired;
        };
        switch (callee.prop) {
          case "appendChild": {
            const child = args[0];
            if (!isDomVal(child)) {
              throw new RuntimeErrorX(".appendChild() requires a DOM element", e.line);
            }
            domAppend(el, child);
            this.tracer.touchDom();
            return child;
          }
          case "append": {
            for (const a of args) {
              if (isDomVal(a)) domAppend(el, a);
              else {
                const t = newEl("#text");
                t.text = jsToString(a);
                domAppend(el, t);
              }
            }
            this.tracer.touchDom();
            return undefined;
          }
          case "prepend": {
            for (const a of [...args].reverse()) {
              if (isDomVal(a)) {
                if (a.__parent) {
                  const i = a.__parent.children.indexOf(a);
                  if (i >= 0) a.__parent.children.splice(i, 1);
                }
                a.__parent = el;
                el.children.unshift(a);
              } else {
                const t = newEl("#text");
                t.text = jsToString(a);
                t.__parent = el;
                el.children.unshift(t);
              }
            }
            this.tracer.touchDom();
            return undefined;
          }
          case "removeChild": {
            const child = args[0];
            if (!isDomVal(child)) {
              throw new RuntimeErrorX(".removeChild() requires a DOM element", e.line);
            }
            const i = el.children.indexOf(child);
            if (i < 0) {
              throw new RuntimeErrorX(".removeChild() — node is not a child of this element", e.line);
            }
            el.children.splice(i, 1);
            child.__parent = null;
            this.tracer.touchDom();
            return child;
          }
          case "insertBefore": {
            const [node, ref] = args;
            if (!isDomVal(node)) {
              throw new RuntimeErrorX(".insertBefore() requires a DOM element to insert", e.line);
            }
            if (node.tag === "#fragment") {
              // insert all fragment children before ref
              const refIdx = isDomVal(ref) ? el.children.indexOf(ref) : el.children.length;
              const fragKids = [...node.children];
              for (const c of fragKids) {
                if (c.__parent) {
                  const j = c.__parent.children.indexOf(c);
                  if (j >= 0) c.__parent.children.splice(j, 1);
                }
                c.__parent = el;
              }
              el.children.splice(refIdx < 0 ? el.children.length : refIdx, 0, ...fragKids);
              node.children = [];
              this.tracer.touchDom();
              return node;
            }
            if (node.__parent) {
              const i = node.__parent.children.indexOf(node);
              if (i >= 0) node.__parent.children.splice(i, 1);
            }
            const refIdx = isDomVal(ref) ? el.children.indexOf(ref) : el.children.length;
            if (refIdx < 0) {
              throw new RuntimeErrorX(".insertBefore() — the reference node is not a child of this element", e.line);
            }
            node.__parent = el;
            el.children.splice(refIdx, 0, node);
            this.tracer.touchDom();
            return node;
          }
          case "replaceChild": {
            const [node, old] = args;
            if (!isDomVal(node)) throw new RuntimeErrorX(".replaceChild() requires a DOM element", e.line);
            if (!isDomVal(old)) throw new RuntimeErrorX(".replaceChild() — the old node must be a DOM element", e.line);
            const i = el.children.indexOf(old);
            if (i < 0) throw new RuntimeErrorX(".replaceChild() — the old node is not a child of this element", e.line);
            if (node.__parent) {
              const j = node.__parent.children.indexOf(node);
              if (j >= 0) node.__parent.children.splice(j, 1);
            }
            old.__parent = null;
            node.__parent = el;
            el.children[i] = node;
            this.tracer.touchDom();
            return old;
          }
          case "replaceWith": {
            const node = args[0];
            if (el.__parent && isDomVal(node)) {
              const i = el.__parent.children.indexOf(el);
              if (i >= 0) {
                if (node.__parent) {
                  const j = node.__parent.children.indexOf(node);
                  if (j >= 0) node.__parent.children.splice(j, 1);
                }
                el.__parent.children[i] = node;
                node.__parent = el.__parent;
              }
              el.__parent = null;
              this.tracer.touchDom();
            }
            return undefined;
          }
          case "cloneNode": {
            const deep = args[0] === true;
            const clone = (src: DomVal): DomVal => {
              const c = newEl(src.tag);
              c.attrs = { ...src.attrs };
              c.style = { ...src.style };
              (c.style as Record<string, unknown>).__styleOf = c;
              c.text = src.text;
              if (deep) {
                for (const child of src.children) {
                  const cc = clone(child);
                  cc.__parent = c;
                  c.children.push(cc);
                }
              }
              return c;
            };
            const c = clone(el);
            this.tracer.touchDom();
            return c;
          }
          case "closest": {
            const sel = jsToString(args[0]);
            for (let n: DomVal | null = el; n; n = n.__parent) {
              if (domMatches(n, sel)) return n;
            }
            return null;
          }
          case "matches":
            return domMatches(el, jsToString(args[0]));
          case "getElementsByTagName": {
            const tag = jsToString(args[0]).toLowerCase();
            const out: DomVal[] = [];
            const dfs = (n: DomVal): void => {
              for (const c of n.children) {
                if (c.tag === tag) out.push(c);
                dfs(c);
              }
            };
            dfs(el);
            return out;
          }
          case "getElementsByClassName": {
            const cls = jsToString(args[0]);
            const out: DomVal[] = [];
            const dfs = (n: DomVal): void => {
              for (const c of n.children) {
                if (classListArr(c).includes(cls)) out.push(c);
                dfs(c);
              }
            };
            dfs(el);
            return out;
          }
          case "hasChildNodes":
            return el.children.length > 0;
          case "addEventListener": {
            const type = jsToString(args[0]);
            if (!isFn(args[1]) && !isNative(args[1])) {
              throw new RuntimeErrorX(".addEventListener() requires a function argument", e.line);
            }
            (el.handlers ??= {})[type] ??= [];
            el.handlers[type].push(args[1]);
            return undefined;
          }
          case "removeEventListener": {
            const type = jsToString(args[0]);
            const list = el.handlers?.[type];
            if (list) {
              const i = list.indexOf(args[1]);
              if (i >= 0) list.splice(i, 1);
            }
            return undefined;
          }
          case "dispatchEvent": {
            const type = jsToString(args[0]);
            return fireEvent(el, type, e.line) > 0;
          }
          case "click":
            return fireEvent(el, "click", e.line) > 0;
          case "remove": {
            if (el.__parent) {
              const i = el.__parent.children.indexOf(el);
              if (i >= 0) el.__parent.children.splice(i, 1);
              el.__parent = null;
              this.tracer.touchDom();
            }
            return undefined;
          }
          case "setAttribute":
            el.attrs[jsToString(args[0])] = jsToString(args[1]);
            this.tracer.touchDom();
            return undefined;
          case "getAttribute":
            return el.attrs[jsToString(args[0])] ?? null;
          case "removeAttribute":
            delete el.attrs[jsToString(args[0])];
            this.tracer.touchDom();
            return undefined;
          case "hasAttribute":
            return jsToString(args[0]) in el.attrs;
          case "contains": {
            const target = args[0];
            const dfs = (n: DomVal): boolean =>
              n === target || n.children.some((c) => dfs(c));
            return isDomVal(target) && dfs(el);
          }
          case "querySelector":
            return domQuery(el, jsToString(args[0]));
          case "querySelectorAll": {
            const out: DomVal[] = [];
            domQueryAll(el, jsToString(args[0]), out);
            return out;
          }
          default:
            throw new RuntimeErrorX(`DOM element method '.${callee.prop}()' is not supported`, e.line);
        }
      }

      // records: data props + methods (with `this` bound)
      if (isRecord(obj)) {
        const rec = obj as Record<string, unknown>;
        const method = rec[callee.prop];
        const args = callArgs();
        if (isFn(method)) {
          return this.callFunction(method, args, e.line, this.ownerIndex.get(e) ?? this.nodeHint, obj);
        }
        if (isNative(method)) {
          return method.fn(args);
        }
        throw new RuntimeErrorX(`${formatValue(obj)} has no method '.${callee.prop}()'`, e.line);
      }

      // array methods
      if (Array.isArray(obj)) {
        const args = callArgs();
        // callback-style methods
        if (ARRAY_CALLBACK_METHODS.has(callee.prop)) {
          const cb = args[0];
          if (!isFn(cb) && !isNative(cb)) {
            throw new RuntimeErrorX(`.${callee.prop}() requires a function argument`, e.line);
          }
          const callCb = (item: unknown, idx: number) => {
            if (isFn(cb)) return this.callFunction(cb, [item, idx, obj], e.line, "");
            return (cb as NativeFn).fn([item, idx, obj]);
          };
          switch (callee.prop) {
            case "forEach":
              obj.forEach((item, idx) => callCb(item, idx));
              return undefined;
            case "map":
              return obj.map((item, idx) => callCb(item, idx));
            case "filter":
              return obj.filter((item, idx) => Boolean(callCb(item, idx)));
            case "reduce": {
              let acc = args.length > 1 ? args[1] : obj[0];
              const startIdx = args.length > 1 ? 0 : 1;
              for (let i = startIdx; i < obj.length; i++) {
                if (isFn(cb)) acc = this.callFunction(cb, [acc, obj[i], i], e.line, "");
                else acc = (cb as NativeFn).fn([acc, obj[i], i]);
              }
              return acc;
            }
            case "find":
              return obj.find((item, idx) => Boolean(callCb(item, idx)));
            case "findIndex":
              return obj.findIndex((item, idx) => Boolean(callCb(item, idx)));
            case "findLast": {
              for (let i = obj.length - 1; i >= 0; i--) {
                if (Boolean(callCb(obj[i], i))) return obj[i];
              }
              return undefined;
            }
            case "findLastIndex": {
              for (let i = obj.length - 1; i >= 0; i--) {
                if (Boolean(callCb(obj[i], i))) return i;
              }
              return -1;
            }
            case "some":
              return obj.some((item, idx) => Boolean(callCb(item, idx)));
            case "every":
              return obj.every((item, idx) => Boolean(callCb(item, idx)));
            case "reduceRight": {
              let acc = args.length > 1 ? args[1] : obj[obj.length - 1];
              const startIdx = args.length > 1 ? obj.length - 1 : obj.length - 2;
              for (let i = startIdx; i >= 0; i--) {
                if (isFn(cb)) acc = this.callFunction(cb, [acc, obj[i], i], e.line, "");
                else acc = (cb as NativeFn).fn([acc, obj[i], i]);
              }
              return acc;
            }
            case "flatMap":
              return obj.flatMap((item, idx) => {
                const r = callCb(item, idx);
                return Array.isArray(r) ? r : [r];
              });
          }
        }
        switch (callee.prop) {
          case "push":
            obj.push(...args);
            return obj.length;
          case "pop":
            return obj.pop();
          case "at": {
            const i = typeof args[0] === "number" ? args[0] : Number(jsToString(args[0]));
            if (!Number.isInteger(i)) throw new RuntimeErrorX(".at() requires an integer index", e.line);
            return obj[i < 0 ? obj.length + i : i];
          }
          case "splice": {
            const start = typeof args[0] === "number" ? args[0] : 0;
            const delCount = args.length > 1 && typeof args[1] === "number" ? args[1] : obj.length - start;
            return obj.splice(start, delCount, ...args.slice(2));
          }
          case "indexOf":
            return obj.findIndex((x) => x === args[0]);
          case "lastIndexOf":
            return obj.findLastIndex((x) => x === args[0]);
          case "includes":
            return obj.some((x) => x === args[0]);
          case "fill": {
            const v = args[0];
            const start = typeof args[1] === "number" ? args[1] : 0;
            const end = typeof args[2] === "number" ? args[2] : obj.length;
            for (let i = start; i < end; i++) obj[i] = v;
            return obj;
          }
          case "flat": {
            const d = typeof args[0] === "number" ? args[0] : 1;
            return obj.flat(d);
          }
          case "join":
            return obj.map((x) => jsToString(x)).join(typeof args[0] === "string" ? args[0] : ",");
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
          case "concat":
            return obj.concat(...args.map((a) => (Array.isArray(a) ? a : [a])));
          case "sort": {
            if (isFn(args[0])) {
              const cmp = args[0];
              const copy = [...obj].sort((a, b) => {
                const r = this.callFunction(cmp, [a, b], e.line, "");
                return typeof r === "number" ? r : 0;
              });
              obj.length = 0;
              obj.push(...copy);
              return obj;
            }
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

      // number methods
      if (typeof obj === "number") {
        const args = callArgs();
        switch (callee.prop) {
          case "toFixed":
            return obj.toFixed(typeof args[0] === "number" ? args[0] : 0);
          case "toString":
            return args.length > 0 && typeof args[0] === "number" ? obj.toString(args[0]) : jsToString(obj);
          case "toPrecision":
            return obj.toPrecision(typeof args[0] === "number" ? args[0] : undefined);
          default:
            throw new RuntimeErrorX(`Number method '.${callee.prop}()' is not supported`, e.line);
        }
      }

      // string methods
      if (typeof obj === "string") {
        const args = callArgs();
        switch (callee.prop) {
          case "toUpperCase":
            return obj.toUpperCase();
          case "toLowerCase":
            return obj.toLowerCase();
          case "includes":
            return obj.includes(jsToString(args[0]));
          case "indexOf":
            return obj.indexOf(jsToString(args[0]));
          case "charAt":
            return obj.charAt(args[0] as number);
          case "charCodeAt":
            return obj.charCodeAt(args[0] as number);
          case "repeat":
            return obj.repeat(args[0] as number);
          case "split":
            return args.length > 0 ? obj.split(jsToString(args[0])) : [obj];
          case "trim":
            return obj.trim();
          case "trimStart":
            return obj.trimStart();
          case "trimEnd":
            return obj.trimEnd();
          case "at": {
            const i = typeof args[0] === "number" ? args[0] : Number(jsToString(args[0]));
            if (!Number.isInteger(i)) throw new RuntimeErrorX(".at() requires an integer index", e.line);
            return obj[i < 0 ? obj.length + i : i];
          }
          case "padStart": {
            const len = typeof args[0] === "number" ? args[0] : 0;
            return obj.padStart(len, args.length > 1 ? jsToString(args[1]) : " ");
          }
          case "padEnd": {
            const len = typeof args[0] === "number" ? args[0] : 0;
            return obj.padEnd(len, args.length > 1 ? jsToString(args[1]) : " ");
          }
          case "startsWith":
            return obj.startsWith(jsToString(args[0]));
          case "endsWith":
            return obj.endsWith(jsToString(args[0]));
          case "replace":
            return obj.replace(jsToString(args[0]), jsToString(args[1]));
          case "replaceAll":
            return obj.replaceAll(jsToString(args[0]), jsToString(args[1]));
          case "slice": {
            const start = typeof args[0] === "number" ? args[0] : 0;
            const end = typeof args[1] === "number" ? args[1] : obj.length;
            return obj.slice(start, end);
          }
          case "substring": {
            const start = typeof args[0] === "number" ? args[0] : 0;
            const end = typeof args[1] === "number" ? args[1] : obj.length;
            return obj.substring(start, end);
          }
          case "concat":
            return obj.concat(...args.map((a) => jsToString(a)));
          case "padStart":
            return obj.padStart(args[0] as number, args.length > 1 ? jsToString(args[1]) : " ");
          case "padEnd":
            return obj.padEnd(args[0] as number, args.length > 1 ? jsToString(args[1]) : " ");
          default:
            throw new RuntimeErrorX(`String method '.${callee.prop}()' is not supported`, e.line);
        }
      }

      throw new RuntimeErrorX(`${formatValue(obj)} has no method '.${callee.prop}()'`, e.line);
    }

    // plain function call
    if (callee.kind === "Ident") {
      const fnVal = env.lookup(callee.name).value;
      if (isFn(fnVal)) {
        const args = e.args.map((a) => this.evalExpr(a, env));
        return this.callFunction(fnVal, args, e.line, this.ownerIndex.get(e) ?? this.nodeHint);
      }
      if (isNative(fnVal)) {
        const args = e.args.map((a) => this.evalExpr(a, env));
        return fnVal.fn(args);
      }
      throw new RuntimeErrorX(`'${callee.name}' is not a function`, e.line);
    }

    // calling an expression: fn = arrow stored in var, obj.method via computed, etc.
    if (callee.kind === "Member" && callee.computed) {
      const obj = this.evalExpr(callee.obj, env);
      const index = this.evalExpr(callee.index!, env);
      const key = jsToString(index);
      if (isRecord(obj)) {
        const method = (obj as Record<string, unknown>)[key];
        if (isFn(method)) {
          const args = e.args.map((a) => this.evalExpr(a, env));
          return this.callFunction(method, args, e.line, this.ownerIndex.get(e) ?? this.nodeHint, obj);
        }
      }
      throw new RuntimeErrorX(`${formatValue(obj)} has no method '[${key}]()'`, e.line);
    }

    const fnVal = this.evalExpr(callee, env);
    if (isFn(fnVal)) {
      const args = e.args.map((a) => this.evalExpr(a, env));
      return this.callFunction(fnVal, args, e.line, this.ownerIndex.get(e) ?? this.nodeHint);
    }
    throw new RuntimeErrorX("Unsupported call expression", e.line);
  }

  // statement-level call exprs registered here so evalCall can find their flow node
  private ownerIndex = new Map<Expr, string>();

  callFunction(fn: FnValue, args: unknown[], line: number, callNodeId: string, thisVal?: unknown): unknown {
    if (this.depth >= MAX_CALL_DEPTH) {
      throw new RuntimeErrorX("Maximum call depth exceeded (possible infinite recursion)", line);
    }
    const { body, closure, name } = fn;
    const paramList = args.map((a) => formatValue(a)).join(", ");
    if (callNodeId) {
      this.tracer.push(callNodeId, `call ${name}(${paramList})`, line);
    }

    const local = new Env(`fn ${name}()`, closure);
    fn.params.forEach((p, i) => {
      local.declare(p, i < args.length ? args[i] : undefined, false);
    });
    if (thisVal !== undefined) {
      local.declare("this", thisVal, false);
    }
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
    const isStmtBody = Array.isArray(body);
    const fnMeta = fn.fnMeta;
    const prevInline = this.inlineNode;
    try {
      // arrow / fn-expr bodies have no flowchart meta: route their steps to the call node
      if (!isStmtBody || !fnMeta) {
        this.inlineNode = callNodeId || this.inlineNode;
      }
      if (fnMeta?.fnStart) {
        this.tracer.push(fnMeta.fnStart, `enter ${name}(${paramList})`, line);
        callNode.enterStep = this.tracer.steps.length - 1;
      }
      let result: unknown = undefined;
      try {
        if (isStmtBody) {
          this.execSeq(body as Stmt[], local);
        } else {
          if (fnMeta?.fnBodyNode) {
            this.tracer.push(fnMeta.fnBodyNode, `evaluate ${exprSrc(body as Expr)}`, line);
          }
          result = this.evalExpr(body as Expr, local);
        }
      } catch (err) {
        if (err instanceof ReturnSignal) {
          result = err.value;
        } else {
          throw err;
        }
      }
      if (fnMeta?.fnEnd) {
        this.tracer.push(fnMeta.fnEnd, `exit ${name} → ${formatValue(result)}`, line);
        callNode.ret = formatValue(result);
        callNode.exitStep = this.tracer.steps.length - 1;
      }
      return result;
    } finally {
      this.depth--;
      this.tracer.stack.pop();
      this.openCallIds.pop();
      this.tracer.curEnv = prevEnv;
      this.inlineNode = prevInline;
    }
  }

}

function patternSrcLabel(p?: import("./parser").BindingPattern): string {
  if (!p) return "";
  return p.kind === "array"
    ? `[${p.entries.map((e) => e.name).join(", ")}]`
    : `{ ${p.entries.map((e) => (e.prop ? `${e.prop}: ${e.name}` : e.name)).join(", ")} }`;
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
      } else if (s.kind === "DoWhile") {
        register(s.body);
      } else if (s.kind === "For") {
        register(s.body);
      } else if (s.kind === "ForOf" || s.kind === "ForIn") {
        register(s.body);
      } else if (s.kind === "Block") {
        register(s.body);
      } else if (s.kind === "Switch") {
        for (const c of s.cases) register(c.body);
      } else if (s.kind === "Try") {
        register(s.body);
        if (s.catchBody) register(s.catchBody);
        if (s.finallyBody) register(s.finallyBody);
      } else if (s.kind === "FuncDecl") {
        register(s.body);
      } else if (s.kind === "ClassDecl") {
        if (s.ctor) register(s.ctor.body);
        for (const m of s.methods) register(m.body);
      }
    }
  };
  register(program.body);
  return interp.run(program);
}
