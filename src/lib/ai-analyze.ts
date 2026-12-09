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
- If the code has a syntax error you cannot simulate, respond with: {"nodes":[],"edges":[],"steps":[],"error":{"message":"<brief error>","line":N}}`;

export interface AiAnalyzeResult {
  trace: unknown;
}

/** Ask the AI to simulate a program and return a parsed trace JSON object. */
export async function analyzeTraceAi(code: string, language: string): Promise<AiAnalyzeResult> {
  if (!AI_LANGUAGES[language]) {
    throw new Error("Unsupported language");
  }
  const userContent = [
    `Language: ${AI_LANGUAGES[language]}`,
    "",
    "Produce the visualization trace JSON for this program. Simulate it exactly.",
    "",
    "```",
    code,
    "```",
  ].join("\n");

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
  for (let m = marks.length - 1; m >= Math.max(0, marks.length - 5); m--) {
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
