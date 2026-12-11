// ---------------------------------------------------------------------------
// Shared AI trace analysis: turns source code of an AI-simulated language into
// a machine-readable visualization trace (AiTraceJson). Used by:
//   - /api/analyze  (legacy endpoint, pure AI simulation)
//   - /api/execute  (hybrid mode: real compile/run + AI-inferred steps)
// ---------------------------------------------------------------------------

import ZAI from "z-ai-web-dev-sdk";
import JSON5 from "json5";

export const AI_LANGUAGES: Record<string, string> = {
  python: "Python",
  cpp: "C++",
  java: "Java",
  go: "Go",
  ruby: "Ruby",
};

const SYSTEM_PROMPT = `You are a deterministic code simulator that converts a program into a machine-readable visualization trace, like a debugger stepping through every statement. You simulate the program EXACTLY — never guess or invent behavior.
Respond with ONLY one valid JSON object (no markdown fences, no commentary) with this exact shape:
{
  "nodes": [{"id":"n1","kind":"start","label":"START","line":1,"col":0,"row":0,"section":"main"}],
  "edges": [{"id":"e1","from":"n1","to":"n2","kind":"main"}],
  "steps": [{"nodeId":"n2","desc":"sum = 0","line":2,"vars":[{"name":"sum","value":"0","scope":"global"}],"output":"5"}]
}

NODE RULES:
- kind is one of: start, end, process, decision, io, return, break, continue, join.
- Layout grid: col 0 is the main vertical column; loop bodies and if branches go at col+1; nested structures at col+2; row increments by 1 per level.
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
- Include one step per statement execution, including each condition check of every loop iteration.
- HARD LIMIT: max 60 steps. If the program needs more, stop at 60, and append one final step at the END node whose desc starts with "(trace truncated at 60 steps; program continues)".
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
  - recursion (factorial, fibonacci, dfs) with the per-call frame in scope.
  - do-while loops, ternary operators, switch/case (each case check is a decision), goto NOT supported.
  - const/static members, default parameters, function overloading — pick the overload the real compiler would.
- cout/cin formatting: reproduce EXACTLY what the real iostream emits:
  - "cout << a << " " << b << endl" is one step with one output string like "3 4".
  - fixed/setprecision(n) rounds decimals like C++ does; default cout prints at most 6 significant digits (e.g. 3.14159 -> "3.14159", 2.5 -> "2.5", 10.0 -> "10").
  - endl and "\\n" both produce a new line; never merge two cout statements into one output line.
  - A cout WITHOUT endl or "\\n" does NOT end the line: its text stays on the current output line. Do not emit "output" on each such step — instead attach ONE output string containing the complete accumulated line (exact separators/spacing the real run produces) to the LAST step that printed on that line (or to the step that later ends the line). Example: for (int i=0;i<5;i++) cout << a[i] << " "; emits ONE output line "6 7 9 10 12 " attached to the loop's last printing step — NOT five separate lines "6", "7", "9", "10", "12".
- Ignore #include/#define lines (no steps for them); the trace starts at main().
- Integer division truncates toward zero (7 / 2 == 3); integer overflow is NOT simulated; uninitialized locals read as 0.`,
};

export interface AiAnalyzeResult {
  trace: unknown;
}

/** Ask the AI to simulate a program and return a parsed trace JSON object.
 *  When `realStdout` is provided (hybrid mode: the program was really
 *  compiled & run before this call), the AI is told the verified output up
 *  front so its inferred console lines match reality instead of drifting. */
export async function analyzeTraceAi(
  code: string,
  language: string,
  realStdout?: string,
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
    "Produce the visualization trace JSON for this program. Simulate it exactly.",
    "",
    "```",
    code,
    "```",
  ]
    .filter((s) => s !== "")
    .join("\n");

  const zai = await ZAI.create();
  const completion = await zai.chat.completions.create({
    messages: [
      { role: "assistant", content: SYSTEM_PROMPT },
      { role: "user", content: userContent },
    ],
    thinking: { type: "disabled" },
  });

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
  return { trace };
}

function parseTraceJson(jsonText: string): unknown {
  const pyFixed = fixPythonLiterals(jsonText);
  const candidates: string[] = [jsonText, pyFixed, jsonText.replace(/,\s*([}\]])/g, "$1"), pyFixed.replace(/,\s*([}\]])/g, "$1")];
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
    const closed = closeJson(cut);
    if (closed) {
      for (const attempt of [closed, fixPythonLiterals(closed)]) {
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
