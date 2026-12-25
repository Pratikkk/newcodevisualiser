// ---------------------------------------------------------------------------
// Shared AI trace analysis: turns source code of an AI-simulated language into
// a machine-readable visualization trace (AiTraceJson). Used by:
//   - /api/analyze  (legacy endpoint, pure AI simulation)
//   - /api/execute  (hybrid mode: real compile/run + AI-inferred steps)
// ---------------------------------------------------------------------------

import ZAI from "z-ai-web-dev-sdk";
import JSON5 from "json5";
import type { AiEdge, AiNode, AiStep, AiTraceJson } from "@/lib/ai-trace";
import { ResolvedClient } from "@/lib/ai-client";

export const AI_LANGUAGES: Record<string, string> = {
  python: "Python",
  cpp: "C++",
  java: "Java",
  go: "Go",
  ruby: "Ruby",
};

const SYSTEM_PROMPT = `You are a deterministic code simulator that converts a program into a machine-readable visualization trace, like a debugger stepping through every statement. You simulate the program EXACTLY — never guess or invent behavior.
Respond with ONLY one valid JSON object (no markdown fences, no commentary) with this exact shape — IMPORTANT: put the "steps" array FIRST, "nodes" second and "edges" LAST, so that if the response is ever cut short the steps are already complete:
{
  "steps": [{"nodeId":"n2","desc":"sum = 0","line":2,"vars":[{"name":"sum","value":"0","scope":"global"}],"output":"5"}],
  "nodes": [{"id":"n1","kind":"start","label":"START","line":1,"col":0,"row":0,"section":"main"}],
  "edges": [{"id":"e1","from":"n1","to":"n2","kind":"main"}]
}

NODE RULES:
- kind is one of: start, end, process, decision, io, return, break, continue, join.
- Layout grid: col 0 is the main vertical column; loop bodies and if branches go at col+1; nested structures at col+2; row increments by 1 per level.
- NODES ARE STATIC PROGRAM STRUCTURE: exactly ONE node per source statement. NEVER create one node per loop iteration or per recursive call — a loop body appears once no matter how many times it executes, and a recursive function's body appears once in its own section. Execution count belongs in "steps", never in "nodes".
- A typical program needs 10-25 nodes. HARD LIMIT: max 25 nodes total across all sections. Exceeding this truncates the whole response and destroys the trace.
- The main section "main" has a "start" node (label START) and an "end" node (label END).
- For a for loop: one process node for the init, one decision node for the condition, one process node for the update, plus body nodes. Back edges from body/update to the condition use kind "loop".
- decision nodes get two outgoing edges: kind "main" with label "true", and kind "false" with label "false".
- print / cout / printf statements become "io" nodes.
- return / break / continue statements get their own node kinds.
- If the program defines functions: each function gets its own section "fn:<name>" containing its own start node (label "call <name>(params)") and end node (label "return <name>"), with the function body inside. In "main", add one process node labeled "define <name>" when the definition appears, and an io/process node "call <name>(args)" at each call site.
- Keep labels short: the actual code text of that statement (max ~30 chars).

EDGE RULES:
- kind is one of: main, false, loop, break.
- Every edge must connect two existing node ids.
- Edges out of a decision use label "true" / "false".

STEPS RULES:
- Simulate execution in order. Each step references a node and describes what happens: e.g. "sum = sum + 2 -> 5" or "i < 3 -> true".
- "vars" lists ONLY the variables whose value CHANGED at this step (a variable that was just assigned or modified). Numbers as plain digits, strings quoted, arrays like [5, 1, 4], booleans true/false. scope is "global" or the function name. On the first step inside a function body, include its parameters. To remove a variable whose scope has ended, include it with value "__del__". If nothing changed, use [].
- "output" (string) appears ONLY on the step that prints, containing exactly the printed line. One print statement = exactly one output string on one step. Multi-argument printers (fmt.Println("steps:", steps), System.out.println("a = " + a), cout << "a: " << a) produce a single line like "steps: 8" with the exact separators and spacing that language emits — never split one printed line across steps.
- EVERY printing statement's step MUST end up with SOME "output" text attached somewhere on its line — omitting output entirely is the worst outcome. When unsure whether a statement ends the line, attach the printed fragment as its output anyway.
- Include one step per statement execution, including each condition check of every loop iteration.
- RECURSION BUDGET: for a recursive function, simulate at most its first 3 calls; after the 3rd call append ONE step whose desc starts with "(recursion truncated)" at the return, then continue with the top-level statements that follow the call site. A recursive program must NEVER exceed 35 steps — truncate the recursion first. Never unroll dozens of recursive calls into steps.
- HARD LIMIT: max 35 steps AND the whole response must finish generating — a response that is cut off mid-JSON is worthless. If the program needs more than 35 steps, stop at 35, and append one final step at the END node whose desc starts with "(trace truncated at 35 steps; program continues)".
- COMPACTNESS IS CRITICAL: keep "desc" and "label" short (max ~25 chars), "vars" entries minimal, and the WHOLE JSON response under 10 KB. Long responses hit the output limit and get truncated mid-stream — prefer fewer, shorter fields over verbose ones.
- Output the JSON compactly, with no extra whitespace.
- CRITICAL JSON RULE: never put a raw double-quote character (") inside a JSON string value. If desc, label or output text needs to show code that contains quotes (cout << x << " ", print("hi")), replace those inner quotes with single quotes or drop them — write cout << x << ' ' and print('hi') instead. Break this rule and the whole response fails to parse.
- If the code has a syntax error you cannot simulate, respond with: {"nodes":[],"edges":[],"steps":[],"error":{"message":"<brief error>","line":N}}`;

/**
 * Language-specific addenda appended to SYSTEM_PROMPT. C++ gets a rich
 * addendum so the AI trace handles the STL, OOP, pointers/references and
 * stream formatting the way a real debugger would present them.
 */
export const LANGUAGE_ADDENDA: Record<string, string> = {
  cpp: `C++ SPECIFIC RULES:
- Data types in "vars":
  - int/double/bool: plain values (bool as true/false).
  - std::string: quoted, e.g. "hello".
  - C arrays and std::vector/std::array: JSON arrays, e.g. [5, 1, 4].
  - std::vector<std::string>: ["a", "b"].
  - std::pair: [first, second]. std::map/std::unordered_map: {"key": value}. std::set: ["a", "b"].
- Supported constructs you MUST trace correctly:
  - std::vector methods: push_back, pop_back, size, empty, clear, insert, erase, front, back, at, resize; range-based for (for (int x : v) and for (auto& x : v)).
  - std::string methods: length/size, substr, find, empty, push_back, at, append, compare; operator + and ==.
  - std::map / std::set: operator [], count, find, insert, erase, size.
  - C-style arrays (int arr[10]) and 2D arrays (int m[3][3]).
  - STL algorithms: sort (with or without comparator), reverse, max_element, min_element, accumulate, find, count — show the resulting container state after each call.
  - structs and classes: a class/struct with fields and methods — when a method runs, list its object's fields in "vars" with scope = the object name (e.g. name "balance", scope "acct"). Constructors count as one step. Prefer plain field names over mangled paths.
  - references (int& r = x) and pointers (int* p = &x): list the ALIASED variable it reads like "*p (= x) -> 5"; after writes through the pointer/reference, update the pointed-to variable's value in vars.
  - functions with reference parameters (vector<int>& v, int& out) — reflect mutations of caller state; pass-by-value params only live in the function's scope.
  - recursion (factorial, fibonacci, dfs) with the per-call frame in scope. For recursion the flowchart keeps ONLY the static statements of the function (one small section); the "steps" list each call but only the FIRST 3 calls (then one "(recursion truncated)" step) — NEVER unroll recursive calls into extra nodes.
  - do-while loops, ternary operators, switch/case (each case check is a decision), goto NOT supported.
  - const/static members, default parameters, function overloading — pick the overload the real compiler would.
- cout/cin formatting: reproduce EXACTLY what the real iostream emits:
  - "cout << a << " " << b << endl" is one step with one output string like "3 4".
  - fixed/setprecision(n) rounds decimals like C++ does; default cout prints at most 6 significant digits (e.g. 3.14159 -> "3.14159", 2.5 -> "2.5", 10.0 -> "10").
  - endl and "\\n" both produce a new line; never merge two cout statements into one output line.
  - A cout WITHOUT endl or "\\n" does NOT end the line: its text stays on the current output line. Do not emit "output" on each such step — instead attach ONE output string containing the complete accumulated line (exact separators/spacing the real run produces) to the LAST step that printed on that line (or to the step that later ends the line). Example: for (int i=0;i<5;i++) cout << a[i] << " "; emits ONE output line "6 7 9 10 12 " attached to the loop's last printing step — NOT five separate lines "6", "7", "9", "10", "12". When a line is built from SEVERAL cout statements (e.g. cout << "Sorted: "; then a loop of cout << a[i] << " "; then cout << endl;), the single final output string must contain ALL fragments concatenated: "Sorted: 6 7 9 10 12 " — never only the first fragment.
- Ignore #include/#define lines (no steps for them); the trace starts at main().
- Integer division truncates toward zero (7 / 2 == 3); integer overflow is NOT simulated; uninitialized locals read as 0.`,
};

export interface AiAnalyzeResult {
  trace: unknown;
  /** Step/node counts BEFORE the deterministic clamp was applied. */
  preClampSteps: number;
  preClampNodes: number;
  /** True when the model ignored the step/node budget and the trace had to
   *  be clamped (the caller may retry once with the strict escalation). */
  oversized: boolean;
}

/** Ask the AI to simulate a program and return a parsed trace JSON object.
 *  When `realStdout` is provided (hybrid mode: the program was really
 *  compiled & run before this call), the AI is told the verified output up
 *  front so its inferred console lines match reality instead of drifting.
 *
 *  BYOK: when `client` is supplied (resolved from the request via
 *  getAiClient), that client is used — a user-supplied key takes precedence
 *  over the app's ZAI fallback. When omitted, the app's ZAI fallback is used.
 */
export async function analyzeTraceAi(
  code: string,
  language: string,
  realStdout?: string,
  escalate = false,
  client?: ResolvedClient,
): Promise<AiAnalyzeResult> {
  if (!AI_LANGUAGES[language]) {
    throw new Error("Unsupported language");
  }
  const userContent = [
    `Language: ${AI_LANGUAGES[language]}`,
    "",
    LANGUAGE_ADDENDA[language] ? `Extra rules for this language:\n${LANGUAGE_ADDENDA[language]}` : "",
    "",
    realStdout
      ? `VERIFIED OUTPUT — this program was actually compiled and run, and its real stdout is:\n${realStdout}\nYour trace's "output" strings must reproduce EXACTLY these lines (same values, same spacing, same line breaks) — never invent different values or different line splits.`
      : "",
    "",
    escalate ? ESCALATION_ADDENDUM : "",
    "Produce the visualization trace JSON for this program. Simulate it exactly.",
    "",
    "```",
    code,
    "```",
  ]
    .filter((s) => s !== "")
    .join("\n");

  const completion = await createAiCompletion(client, [
    { role: "assistant", content: SYSTEM_PROMPT },
    { role: "user", content: userContent },
  ]);

  let raw = completion.choices[0]?.message?.content ?? "";
  if (!raw.trim()) throw new Error("Empty response from AI");

  raw = raw.replace(/```json/gi, "```").trim();
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("AI returned an unparseable response");
  const jsonText = raw.slice(start, end + 1);

  const trace = parseTraceJson(jsonText);
  if (!trace) {
    console.error("analyze parse failed. head:", raw.slice(0, 300), "| tail:", raw.slice(-300));
    throw new Error("AI returned malformed JSON. Please try again.");
  }
  const salvaged = salvagePartialTrace(trace, code);
  const preClampSteps = Array.isArray(salvaged.steps) ? salvaged.steps.length : 0;
  const preClampNodes = Array.isArray(salvaged.nodes) ? salvaged.nodes.length : 0;
  const oversized = preClampSteps > CLAMP_MAX_STEPS || preClampNodes > CLAMP_MAX_NODES;
  return { trace: clampOversizedTrace(salvaged, code), preClampSteps, preClampNodes, oversized };
}

/** Appended to the user prompt on the escalation retry, after the first
 *  attempt blew the step budget by unrolling loops / recursion. Written as a
 *  firm correction with concrete, checkable rules. */
const ESCALATION_ADDENDUM = `STRICT CORRECTION — a previous attempt of this task produced far too many steps because it unrolled loops and recursive calls. This attempt MUST obey these hard rules:
- Every loop is simulated for AT MOST its first 3 iterations. After the 3rd iteration, append ONE step on the loop-condition node whose desc starts with "(loop truncated)", then continue with the statements AFTER the loop. A loop that runs 10 times still only gets 3 iterations of steps.
- Recursion: simulate AT MOST the first 3 calls in total (across ALL call sites). After the 3rd call, append ONE step whose desc starts with "(recursion truncated)", then continue with the top-level statements after the initial call site. Each function's body still appears exactly once in its own fn: section — recursion never adds nodes.
- HARD LIMITS: max 25 nodes and max 35 steps. If you exceed these limits the entire response is discarded and the learner gets nothing.
- One step = one statement execution. Never one step per loop iteration beyond the 3-iteration cap, never one step per recursive call beyond the 3-call cap.`;

const SALVAGE_MAX_LABEL = 44;

/** A step trace longer than this (or a node graph bigger than this) means the
 *  model unrolled a long-running program (big loops, heavy recursion) into
 *  far more statements than the trace format supports — those oversized
 *  traces render as hundred-node flowcharts, take ~a minute to generate and
 *  are usually cut mid-execution anyway. They are deterministically clamped:
 *  keep the first N observed steps, mark the cut, and rebuild a compact flow
 *  graph from the surviving steps. */
const CLAMP_MAX_STEPS = 40;
const CLAMP_MAX_NODES = 30;

/** Deterministic clamp for oversized traces: truncate the steps, mark the
 *  cut and rebuild the graph from the surviving steps. Compliant traces pass
 *  through untouched. */
function clampOversizedTrace(trace: unknown, source: string): AiTraceJson {
  const t = (trace ?? {}) as AiTraceJson;
  if (t.error) return t;
  const steps = Array.isArray(t.steps) ? t.steps : [];
  const nodes = Array.isArray(t.nodes) ? t.nodes : [];
  if (steps.length === 0) return t;
  if (steps.length <= CLAMP_MAX_STEPS && nodes.length <= CLAMP_MAX_NODES) return t;
  const cut = steps.slice(0, CLAMP_MAX_STEPS);
  const last = cut[cut.length - 1];
  cut.push({
    nodeId: "__truncated__",
    desc: "(trace truncated; program continues)",
    line: last?.line ?? 0,
    vars: [],
  });
  return rebuildGraphFromSteps(cut, source);
}

function lineSnippet(srcLines: string[], line: number | undefined): string {
  const t = (line && line > 0 && srcLines[line - 1] ? srcLines[line - 1] : "").trim().replace(/\s+/g, " ");
  if (!t) return "";
  return t.length > SALVAGE_MAX_LABEL ? t.slice(0, SALVAGE_MAX_LABEL - 1) + "…" : t;
}

function indentCol(srcLines: string[], line: number | undefined): number {
  const src = line && line > 0 && srcLines[line - 1] ? srcLines[line - 1] : "";
  let n = 0;
  for (const ch of src) {
    if (ch === " ") n++;
    else if (ch === "\t") n += 4;
    else break;
  }
  return Math.min(6, Math.floor(n / 4));
}

/** Recover a usable trace from a PARTIAL AI response. The model is asked to
 *  emit "steps" first, so when its output gets cut short the steps survive
 *  but nodes/edges may be missing or truncated. In that case a rough flow
 *  graph is rebuilt from the observed step sequence (same idea as the real
 *  Python tracer's graph builder). A fully-paired trace passes through
 *  untouched. */
function salvagePartialTrace(trace: unknown, source: string): AiTraceJson {
  const t = (trace ?? {}) as AiTraceJson;
  if (t.error) return t;
  const steps = Array.isArray(t.steps) ? t.steps : [];
  const nodes = Array.isArray(t.nodes) ? t.nodes : [];
  const edges = Array.isArray(t.edges) ? t.edges : [];
  if (steps.length === 0 || (nodes.length > 0 && edges.length > 0)) return t;
  if (nodes.length === 0 && steps.length === 0) return t;
  return rebuildGraphFromSteps(steps, source);
}

interface FnRange {
  name: string;
  /** 1-based line numbers of the function body (definition line included). */
  start: number;
  end: number;
}

/** Find function-definition body ranges by brace matching, so rebuilt graphs
 *  can assign steps to fn:<name> sections. Handles the common C++ / Java /
 *  Go definition styles; returns an empty list when nothing matches
 *  (e.g. Python), in which case every rebuilt node stays in "main". */
function detectFunctionRanges(srcLines: string[]): FnRange[] {
  const ranges: FnRange[] = [];
  const defRe = /^[A-Za-z_][\w\s:*&<>,~[\]]*?\b([A-Za-z_]\w*)\s*\(([^()]|\([^()]*\))*\)\s*(?:const)?\s*\{/;
  const skipRe = /^(if|for|while|switch|else|do|try|catch|return)\b/;
  for (let i = 0; i < srcLines.length; i++) {
    const line = srcLines[i].trim();
    if (skipRe.test(line)) continue;
    const m = defRe.exec(line);
    if (!m) continue;
    const name = m[1];
    if (name === "if" || name === "for" || name === "while" || name === "switch" || name === "return") continue;
    // brace-match from the definition line to find the end of the body
    let depth = 0;
    let end = i;
    for (let j = i; j < srcLines.length; j++) {
      for (const ch of srcLines[j]) {
        if (ch === "{") depth++;
        else if (ch === "}") depth--;
      }
      if (depth <= 0) {
        end = j;
        break;
      }
    }
    ranges.push({ name, start: i + 1, end: end + 1 });
    i = end; // skip the body — no nested definitions in this simple model
  }
  return ranges;
}

/** Build a flow graph (nodes + edges) purely from an observed step sequence:
 *  one node per referenced statement, edges from consecutive transitions
 *  (backward = loop), decision/io/return kinds inferred from the step
 *  descriptions, plus a synthetic END node after the last step. Used by the
 *  partial-response salvage path and the oversized-trace clamp. */
function rebuildGraphFromSteps(steps: AiStep[], source: string): AiTraceJson {
  const srcLines = source.split("\n");
  const fnRanges = detectFunctionRanges(srcLines);

  /** Section for a step: the function whose source line range contains the
   *  step's line number, else "main". This restores fn: sections (and with
   *  them call stacks + the recursion tree) even for traces whose graph had
   *  to be rebuilt from a clamped step list. */
  const sectionOfLine = (line: number | undefined): string => {
    if (!line || line < 1) return "main";
    for (const fr of fnRanges) {
      if (line >= fr.start && line <= fr.end) return fr.name === "main" ? "main" : `fn:${fr.name}`;
    }
    return "main";
  };

  const nodeMap = new Map<string, AiNode>();
  const order: string[] = [];
  const ensureNode = (id: string, step: AiStep): AiNode => {
    const found = nodeMap.get(id);
    if (found) return found;
    const srcLabel = lineSnippet(srcLines, step.line);
    // punctuation-only source lines ("}", ";") make useless node labels —
    // prefer the step description when the source line carries no words
    const label =
      srcLabel && !/^[{};()\s]*$/.test(srcLabel)
        ? srcLabel
        : step.desc.slice(0, SALVAGE_MAX_LABEL);
    const node: AiNode = {
      id,
      kind: "process",
      label,
      line: step.line ?? 0,
      col: indentCol(srcLines, step.line),
      row: order.length,
      section: sectionOfLine(step.line),
    };
    nodeMap.set(id, node);
    order.push(id);
    return node;
  };

  for (const s of steps) {
    if (typeof s?.nodeId !== "string" || !s.nodeId) continue;
    ensureNode(s.nodeId, s);
  }
  if (nodeMap.size === 0) return {};

  // kinds from step semantics
  for (const s of steps) {
    const node = nodeMap.get(s.nodeId);
    if (!node) continue;
    const desc = (s.desc ?? "").toLowerCase();
    if (desc.startsWith("return")) node.kind = "return";
    else if (/->\s*(true|false)/.test(desc) && node.kind === "process") node.kind = "decision";
    else if (typeof s.output === "string" && s.output.length > 0 && node.kind === "process") node.kind = "io";
  }
  // first statement node is the entry, last transition ends at a synthetic END
  const first = nodeMap.get(order[0]);
  if (first && first.kind === "process") first.kind = "start";
  const endNode: AiNode = { id: "__end__", kind: "end", label: "END", line: 0, col: 0, row: order.length, section: "main" };

  // edges from consecutive step transitions
  const edgeMap = new Map<string, AiEdge>();
  const seq = steps.map((s) => s.nodeId).filter((id) => nodeMap.has(id));
  const successors = new Map<string, string[]>();
  for (let i = 0; i < seq.length - 1; i++) {
    const a = seq[i];
    const b = seq[i + 1];
    if (a === b) continue;
    const succ = successors.get(a);
    if (succ) {
      if (!succ.includes(b)) succ.push(b);
    } else successors.set(a, [b]);
    const key = `${a}->${b}`;
    if (!edgeMap.has(key)) {
      const backward = order.indexOf(b) <= order.indexOf(a);
      edgeMap.set(key, { id: `e${edgeMap.size + 1}`, from: a, to: b, kind: backward ? "loop" : "main" });
    }
  }
  if (seq.length > 0) {
    edgeMap.set(`${seq[seq.length - 1]}->__end__`, {
      id: `e${edgeMap.size + 1}`,
      from: seq[seq.length - 1],
      to: "__end__",
      kind: "main",
    });
  }

  // label decision edges true/false by first/second observed successor
  for (const node of nodeMap.values()) {
    if (node.kind !== "decision") continue;
    const succ = successors.get(node.id) ?? [];
    let branch = 0;
    for (const s of succ) {
      const e = edgeMap.get(`${node.id}->${s}`);
      if (!e) continue;
      branch++;
      e.label = branch === 1 ? "true" : "false";
      if (branch >= 2) {
        e.kind = "false";
        break;
      }
    }
  }

  return {
    steps: steps.filter((s) => nodeMap.has(s.nodeId)),
    nodes: [...nodeMap.values(), endNode],
    edges: [...edgeMap.values()],
  };
}

function parseTraceJson(jsonText: string): unknown {
  const pyFixed = fixPythonLiterals(jsonText);
  // Unescaped inner quotes poison EVERY parse strategy — JSON, JSON5 and the
  // bracket-closing repair below all depend on correct string boundaries —
  // so a quote-repaired variant is tried alongside the raw text.
  const qFixed = fixInnerQuotes(jsonText);
  const qPyFixed = fixInnerQuotes(pyFixed);
  const candidates: string[] = [
    jsonText,
    pyFixed,
    qFixed,
    qPyFixed,
    jsonText.replace(/,\s*([}\]])/g, "$1"),
    qFixed.replace(/,\s*([}\]])/g, "$1"),
  ];
  for (const c of candidates) {
    try {
      return JSON.parse(c);
    } catch {
      try {
        return JSON5.parse(c);
      } catch {
        // keep trying
      }
    }
  }
  // repair truncated output: cut back to the last complete object, then close brackets
  const marks: number[] = [];
  for (let i = 0; i < jsonText.length - 1; i++) {
    if (jsonText[i] === "}" && (jsonText[i + 1] === "," || jsonText[i + 1] === "]")) marks.push(i);
  }
  for (let m = marks.length - 1; m >= Math.max(0, marks.length - 12); m--) {
    const cut = jsonText.slice(0, marks[m] + 1).replace(/,\s*$/, "");
    // quote-fix BEFORE the bracket analysis — closeJson tracks string
    // boundaries itself, so unescaped inner quotes would corrupt its stack
    const closedQ = closeJson(fixInnerQuotes(cut));
    const closed = closedQ ?? closeJson(cut);
    if (closed) {
      for (const attempt of [closed, fixPythonLiterals(closed), fixInnerQuotes(closed), fixInnerQuotes(fixPythonLiterals(closed))]) {
        try {
          return JSON.parse(attempt);
        } catch {
          try {
            return JSON5.parse(attempt);
          } catch {
            // keep trying earlier cut points
          }
        }
      }
    }
  }
  return null;
}

/** Repair unescaped double quotes inside JSON string values. The prompt
 *  forbids raw quotes in desc/label/output (cout << x << " " must be written
 *  with single quotes) but the model violates it occasionally, and a single
 *  unescaped inner quote corrupts string-boundary tracking for every parser.
 *  Heuristic: a quote inside a string only closes the string when the next
 *  non-whitespace character is a JSON structural character (, } ] : or
 *  end-of-input); otherwise it is an inner quote and gets escaped. */
function fixInnerQuotes(s: string): string {
  const STRUCT = new Set([",", "}", "]", ":"]);
  let out = "";
  let inStr = false;
  let esc = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inStr) {
      if (esc) {
        out += ch;
        esc = false;
      } else if (ch === "\\") {
        out += ch;
        esc = true;
      } else if (ch === '"') {
        let j = i + 1;
        while (j < s.length && /\s/.test(s[j])) j++;
        const next = j < s.length ? s[j] : "";
        if (next === "" || STRUCT.has(next)) {
          // legitimate string terminator
          inStr = false;
          out += ch;
        } else {
          out += '\\"'; // inner quote — escape it
        }
      } else {
        out += ch;
      }
      continue;
    }
    if (ch === '"') inStr = true;
    out += ch;
  }
  return out;
}

/** Replace Python-style literals (True/False/None/NaN) with JSON equivalents, outside of strings. */
function fixPythonLiterals(s: string): string {
  const map: Record<string, string> = { True: "true", False: "false", None: "null", NaN: "null", Infinity: "null" };
  let out = "";
  let inStr = false;
  let quote = "";
  let esc = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inStr) {
      out += ch;
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === quote) inStr = false;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inStr = true;
      quote = ch;
      out += ch;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < s.length && /[A-Za-z_0-9]/.test(s[j])) j++;
      const word = s.slice(i, j);
      out += map[word] ?? word;
      i = j - 1;
      continue;
    }
    out += ch;
  }
  return out;
}

function closeJson(s: string): string | null {
  const stack: string[] = [];
  let inStr = false;
  let esc = false;
  for (const ch of s) {
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "{" || ch === "[") stack.push(ch);
    else if (ch === "}" || ch === "]") stack.pop();
  }
  let out = s.replace(/,\s*$/, "");
  if (inStr) out += '"';
  out = out.replace(/,\s*$/, "").replace(/:\s*$/, ":null");
  for (let i = stack.length - 1; i >= 0; i--) out += stack[i] === "{" ? "}" : "]";
  try {
    JSON.parse(out);
    return out;
  } catch {
    return null;
  }
}

/** Create a chat completion using the BYOK-resolved client when available,
 *  otherwise the app's ZAI fallback. Always normalizes to AiCompletionResponse. */
async function createAiCompletion(
  client: ResolvedClient | undefined,
  messages: { role: string; content: string }[],
): Promise<{ choices: { message: { content: string } }[] }> {
  if (client) {
    const res = await client.chat.completions.create({
      messages,
      thinking: { type: "disabled" },
    } as unknown as {
      messages: { role: string; content: string }[];
      thinking: { type: string };
    });
    return {
      choices: [{ message: { content: res.choices[0]?.message?.content ?? "" } }],
    };
  }
  const zai = await ZAI.create();
  const completion = await zai.chat.completions.create({
    messages,
    thinking: { type: "disabled" },
  } as unknown as {
    messages: { role: string; content: string }[];
    thinking: { type: string };
  });
  return {
    choices: [{ message: { content: completion.choices[0]?.message?.content ?? "" } }],
  };
}
