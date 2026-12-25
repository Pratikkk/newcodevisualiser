// ---------------------------------------------------------------------------
// Client-side AI service for GitHub Pages static hosting.
//
// Since GitHub Pages is static-only, the browser calls supported AI providers
// directly using the user's BYOK key held in memory for this tab only.
//
// Keys are deliberately not persisted: static hosting has no trusted server
// or OS keychain where they could be securely stored.
// ---------------------------------------------------------------------------

export type AiProvider = "openai" | "deepseek" | "nvidia-nim" | "custom";

export interface StoredAiKey {
  id: string;
  provider: string;
  name: string | null;
  keyPrefix: string | null;
  baseUrl: string | null;
  model: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AiCompletionResult {
  content: string;
  provider: string;
  source: "user" | "fallback";
}

const FALLBACK_NOTICE =
  "No AI key configured. Add your API key in Settings to use AI features (explain, quiz, complexity).";

const sessionKeys = new Map<string, { metadata: StoredAiKey; secret: string }>();
let activeKeyId: string | null = null;
const emptyKeySnapshot = { keys: [] as StoredAiKey[], activeKeyId: null as string | null };
let keySnapshot = emptyKeySnapshot;
const keyListeners = new Set<() => void>();

function publishKeySnapshot(): void {
  keySnapshot = { keys: listAiKeysBrowser(), activeKeyId };
  keyListeners.forEach((listener) => listener());
}

export function subscribeBrowserAiKeys(listener: () => void): () => void {
  keyListeners.add(listener);
  return () => keyListeners.delete(listener);
}

export function getBrowserAiKeysSnapshot() {
  return keySnapshot;
}

export function getServerBrowserAiKeysSnapshot() {
  return emptyKeySnapshot;
}

export function clearLegacyStoredAiKeysBrowser(): boolean {
  try {
    localStorage.removeItem("cv_ai_keys_v1");
    return true;
  } catch {
    return false;
  }
}

/** List metadata for keys held in memory in this tab. */
export function listAiKeysBrowser(): StoredAiKey[] {
  return [...sessionKeys.values()].map(({ metadata }) => metadata);
}

/** Keep a key in tab memory only; it is lost when the page is reloaded or closed. */
export function upsertAiKeyBrowser(args: {
  provider: string;
  apiKey: string;
  name?: string | null;
  baseUrl?: string | null;
  model?: string | null;
}): StoredAiKey {
  if (!args.apiKey.trim()) throw new Error("API key is required");

  const existing = listAiKeysBrowser().find((key) => key.provider === args.provider);
  const id = existing?.id ?? crypto.randomUUID();
  const now = new Date().toISOString();
  const metadata: StoredAiKey = {
    id,
    provider: args.provider,
    name: args.name ?? null,
    keyPrefix: maskBrowserSecret(args.apiKey),
    baseUrl: args.baseUrl ?? null,
    model: args.model ?? null,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  sessionKeys.set(id, { metadata, secret: args.apiKey });
  activeKeyId = id;
  publishKeySnapshot();
  return metadata;
}

/** Remove a key from memory and clear the active choice if needed. */
export function deleteAiKeyBrowser(id: string): void {
  sessionKeys.delete(id);
  if (activeKeyId === id) {
    const nextKey = sessionKeys.keys().next();
    activeKeyId = nextKey.done ? null : nextKey.value;
  }
  publishKeySnapshot();
}

/** Retrieve a key from this tab's memory. */
export function getAiKeyPlaintextBrowser(id: string): string | null {
  return sessionKeys.get(id)?.secret ?? null;
}

export function setActiveAiKeyBrowser(id: string): void {
  if (!sessionKeys.has(id)) throw new Error("AI key is no longer available in this tab");
  activeKeyId = id;
  publishKeySnapshot();
}

export function getActiveAiKeyIdBrowser(): string | null {
  return activeKeyId;
}

function maskBrowserSecret(secret: string): string {
  return secret.length > 8 ? `${secret.slice(0, 4)}…${secret.slice(-4)}` : "••••••••";
}

/** Provider base URLs and default models. */
const PROVIDER_CONFIG: Record<string, { baseUrl: string; defaultModel: string; chatPath: string }> = {
  openai: { baseUrl: "https://api.openai.com/v1", defaultModel: "gpt-4o-mini", chatPath: "/chat/completions" },
  deepseek: { baseUrl: "https://api.deepseek.com/v1", defaultModel: "deepseek-chat", chatPath: "/chat/completions" },
  "nvidia-nim": { baseUrl: "https://integrate.api.nvidia.com/v1", defaultModel: "", chatPath: "/chat/completions" },
  custom: { baseUrl: "", defaultModel: "", chatPath: "/chat/completions" },
};

function modelFor(provider: string, configuredModel: string): string {
  const model = configuredModel === "default"
    ? PROVIDER_CONFIG[provider]?.defaultModel
    : configuredModel;
  if (!model) throw new Error("Enter a model name for this provider.");
  return model;
}

/** Call an OpenAI-compatible provider directly from the browser. */
async function callOpenAiCompatible(
  apiKey: string,
  baseUrl: string,
  model: string,
  messages: { role: string; content: string }[],
  chatPath: string,
): Promise<string> {
  const endpoint = new URL(baseUrl);
  const localHost = ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname);
  if (
    (endpoint.protocol !== "https:" && !(localHost && endpoint.protocol === "http:")) ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash
  ) {
    throw new Error("Use an HTTPS provider URL without credentials, query parameters, or fragments.");
  }
  const url = endpoint.toString().replace(/\/$/, "") + chatPath;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages,
      stream: false,
      temperature: 0.7,
    }),
  });

  if (!res.ok) {
    throw new Error(`AI provider returned ${res.status}. Check the key, model, and endpoint.`);
  }

  const data = await res.json();
  const choice = data.choices?.[0];
  if (choice?.message?.content) return choice.message.content;
  if (data.candidates?.[0]?.content?.parts?.[0]?.text) return data.candidates[0].content.parts[0].text;
  throw new Error("AI provider returned no content");
}

/** Resolve the AI key to use. Priority: transient key passed in, then stored key, then fallback notice. */
export async function getBrowserAiKey(
  provider: string,
  baseUrl?: string | null,
  model?: string | null,
  transientKey?: string,
): Promise<{ apiKey: string; baseUrl: string; model: string; source: "user" | "fallback"; keyPrefix: string; provider: string } | null> {
  // 1) Transient key (passed directly, never stored)
  if (transientKey) {
    return {
      apiKey: transientKey,
      baseUrl: baseUrl ?? "",
      model: model ?? "default",
      source: "user",
      keyPrefix: maskBrowserSecret(transientKey),
      provider,
    };
  }

  // 2) Active key in this tab, then a key matching the requested provider.
  const keys = listAiKeysBrowser();
  const key = keys.find((candidate) => candidate.id === activeKeyId)
    ?? keys.find((candidate) => candidate.provider === provider);
  if (key) {
    const plaintext = getAiKeyPlaintextBrowser(key.id);
    if (plaintext) {
      return {
        apiKey: plaintext,
        baseUrl: key.baseUrl ?? "",
        model: key.model ?? "default",
        source: "user",
        keyPrefix: key.keyPrefix ?? maskBrowserSecret(plaintext),
        provider: key.provider,
      };
    }
  }

  // 3) No key available
  return null;
}

export async function testAiKeyBrowser(args: {
  provider: string;
  apiKey: string;
  baseUrl?: string | null;
  model?: string | null;
}): Promise<void> {
  const config = PROVIDER_CONFIG[args.provider];
  if (!config) throw new Error("Choose a supported provider.");
  const baseUrl = args.baseUrl?.trim() || config.baseUrl;
  if (!baseUrl) throw new Error("Enter an endpoint URL for this provider.");
  const model = args.model?.trim() || config.defaultModel;
  if (!model) throw new Error("Enter a model name for this provider.");
  await callOpenAiCompatible(
    args.apiKey,
    baseUrl,
    model,
    [{ role: "user", content: "Reply with OK." }],
    config.chatPath,
  );
}

/** Generate an AI explanation for a program (client-side, replaces /api/explain). */
export async function aiExplainBrowser({
  code,
  language,
  mode,
  stepDesc,
  stepIndex,
  totalSteps,
  nodeKind,
  nodeLabel,
  vars,
  output,
  provider,
  baseUrl,
  model,
  transientKey,
}: {
  code: string;
  language: string;
  mode: "overview" | "step";
  stepDesc?: string;
  stepIndex?: number;
  totalSteps?: number;
  nodeKind?: string;
  nodeLabel?: string;
  vars?: { name: string; value: string; scope: string }[];
  output?: string[];
  provider?: string;
  baseUrl?: string | null;
  model?: string | null;
  transientKey?: string;
}): Promise<{ explanation: string; source: string; provider: string }> {
  const resolved = await getBrowserAiKey(provider ?? "openai", baseUrl, model, transientKey);
  if (!resolved) {
    throw new Error(FALLBACK_NOTICE);
  }

  const langLabel = language || "JavaScript";
  const systemPrompt = `You are an expert programming tutor inside an interactive code visualizer app.
The user writes ${langLabel} and watches it execute step by step on a flowchart.
Explain concepts clearly for a learner: use short paragraphs, bullet points, and concrete variable values.
Use Markdown. Never invent variables or behavior that is not in the provided data. Keep answers under 250 words.`;

  let userContent: string;
  if (mode === "step") {
    userContent = [
      `Explain ONE execution step of this ${langLabel} program to a learner.`,
      "",
      "```",
      code,
      "```",
      "",
      `Current step (step ${stepIndex ?? "?"} of ${totalSteps ?? "?"}): ${stepDesc ?? ""}`,
      nodeKind ? `Flowchart node type: ${nodeKind}` : "",
      nodeLabel ? `Flowchart node: ${nodeLabel}` : "",
      vars && vars.length > 0 ? `Variables right now: ${vars.map((v) => `${v.name}=${v.value}`).join(", ")}` : "Variables right now: none",
      output && output.length > 0 ? `Console output so far: ${output.join(" | ")}` : "",
      "",
      "Explain what happens in this step and why, referencing the actual values. Be concise.",
    ]
      .filter(Boolean)
      .join("\n");
  } else {
    userContent = [
      "Explain this program for a learner who is about to step through it visually.",
      "",
      "```",
      code,
      "```",
      "",
      "Cover, concisely:",
      `1. What the ${langLabel} program does overall (with the expected final output).`,
      "2. A short walkthrough of the main flow / control structures.",
      "3. One interesting thing to watch for while stepping through the visualization.",
    ].join("\n");
  }

  const cfg = PROVIDER_CONFIG[resolved.provider === "custom" ? "custom" : resolved.provider];
  const base = resolved.baseUrl ?? cfg?.baseUrl ?? "https://api.openai.com/v1";
  const modelName = modelFor(resolved.provider, resolved.model);

  const content = await callOpenAiCompatible(
    resolved.apiKey,
    base,
    modelName,
    [
      { role: "system", content: systemPrompt },
      { role: "user", content: userContent },
    ],
    cfg?.chatPath ?? "/chat/completions",
  );

  return {
    explanation: content,
    source: resolved.source,
    provider: resolved.provider === "custom" ? "custom" : resolved.provider,
  };
}

/** Generate a complexity explanation (client-side, replaces /api/complexity). */
export async function aiComplexityBrowser({
  code,
  language,
  estimate,
  basis,
  recursion,
  maxLoopDepth,
  measured,
  provider,
  baseUrl,
  model,
  transientKey,
}: {
  code: string;
  language: string;
  estimate?: string | null;
  basis?: string;
  recursion?: string | null;
  maxLoopDepth?: number;
  measured?: { steps: number; calls: number; maxCallDepth: number; uniqueLines: number };
  provider?: string;
  baseUrl?: string | null;
  model?: string | null;
  transientKey?: string;
}): Promise<{ explanation: string; source: string; provider: string }> {
  const resolved = await getBrowserAiKey(provider ?? "openai", baseUrl, model, transientKey);
  if (!resolved) {
    throw new Error(FALLBACK_NOTICE);
  }

  const langLabel = language || "JavaScript";
  const systemPrompt = `You are an expert algorithms tutor inside an interactive code visualizer app.
The user wrote a ${langLabel} program and the app produced a static time-complexity estimate for it.
Explain Big-O notation concepts clearly for a learner. Use Markdown. Keep answers under 220 words.
Never invent behavior that is not in the provided data. If the static estimate may be wrong
(e.g. the loop bound doesn't scale with input), say so honestly and give the more accurate class.`;

  const userContent = [
    "Explain the time complexity of this program for a learner.",
    "",
    "```",
    code,
    "```",
    "",
    `Static estimate: ${estimate ?? "unknown"}`,
    basis ? `Why the app estimated this: ${basis}` : "",
    recursion ? `Recursion detected: ${recursion}` : "",
    maxLoopDepth !== undefined ? `Max loop nesting depth: ${maxLoopDepth}` : "",
    measured
      ? `Measured on the current run: ${measured.steps} steps, ${measured.calls} function calls, max call depth ${measured.maxCallDepth}.`
      : "",
    "",
    "Cover, concisely:",
    "1. Why this program has this complexity class (point at the actual loops / recursion).",
    "2. How the work grows when the input gets 10x bigger.",
    "3. One concrete way to improve it (if any).",
  ]
    .filter(Boolean)
    .join("\n");

  const cfg = PROVIDER_CONFIG[resolved.provider === "custom" ? "custom" : resolved.provider];
  const base = resolved.baseUrl ?? cfg?.baseUrl ?? "https://api.openai.com/v1";
  const modelName = modelFor(resolved.provider, resolved.model);

  const content = await callOpenAiCompatible(
    resolved.apiKey,
    base,
    modelName,
    [
      { role: "system", content: systemPrompt },
      { role: "user", content: userContent },
    ],
    cfg?.chatPath ?? "/chat/completions",
  );

  return {
    explanation: content,
    source: resolved.source,
    provider: resolved.provider === "custom" ? "custom" : resolved.provider,
  };
}

/** Generate a quiz (client-side, replaces /api/quiz). */
export async function aiQuizBrowser({
  code,
  language,
  output,
  provider,
  baseUrl,
  model,
  transientKey,
}: {
  code: string;
  language: string;
  output?: string[];
  provider?: string;
  baseUrl?: string | null;
  model?: string | null;
  transientKey?: string;
}): Promise<{ questions: unknown[]; source: string; provider: string }> {
  const resolved = await getBrowserAiKey(provider ?? "openai", baseUrl, model, transientKey);
  if (!resolved) {
    throw new Error(FALLBACK_NOTICE);
  }

  const langLabel = language || "JavaScript";
  const systemPrompt = `You are a programming teacher that generates multiple-choice quizzes to test whether a student can mentally trace a program.

Respond with ONLY one valid JSON array (no markdown fences, no commentary) in this exact shape:
[
  {
    "question": "What does the program print as its first line of output?",
    "options": ["3", "6", "0", "12"],
    "answer": 0,
    "explanation": "sum starts at 0 and the loop adds 3 on the first iteration..."
  }
]

RULES:
- Generate exactly 5 questions.
- Each question has exactly 4 options and exactly one correct "answer" (0-based index into options).
- Mix question types: predict a specific output line, predict the final value of a variable, how many times a loop runs, which branch executes, and what a key line does.
- Questions must be answerable purely by reading and tracing the given code. Never reference things not in the code.
- Options must be plausible: include common tracing mistakes (off-by-one, wrong branch, swapped values).
- "explanation" is 1-3 sentences, concrete, mentions actual values from the trace.
- Vary the correct answer index across questions (do not always make it 0).
- Keep questions and options short (question under 120 chars, each option under 40 chars).
- If the code is trivial or invalid, still return 5 questions about whatever traceable behavior exists.`;

  const userContent = [
    `Language: ${langLabel}`,
    output && output.length > 0 ? `Program output (for your reference):\n${output.slice(0, 40).map((l, i) => `${i + 1}. ${l}`).join("\n")}` : "",
    "",
    "Generate the quiz JSON array for this program:",
    "",
    "```",
    code,
    "```",
  ]
    .filter(Boolean)
    .join("\n");

  const cfg = PROVIDER_CONFIG[resolved.provider === "custom" ? "custom" : resolved.provider];
  const base = resolved.baseUrl ?? cfg?.baseUrl ?? "https://api.openai.com/v1";
  const modelName = modelFor(resolved.provider, resolved.model);

  const content = await callOpenAiCompatible(
    resolved.apiKey,
    base,
    modelName,
    [
      { role: "system", content: systemPrompt },
      { role: "user", content: userContent },
    ],
    cfg?.chatPath ?? "/chat/completions",
  );

  // Parse the JSON array from the response
  let raw = content.trim();
  raw = raw.replace(/```json/gi, "```").trim();
  const start = raw.indexOf("[");
  const end = raw.lastIndexOf("]");
  let parsed: unknown[];
  if (start >= 0 && end > start) {
    try {
      parsed = JSON.parse(raw.slice(start, end + 1));
    } catch {
      throw new Error("AI returned malformed quiz JSON. Please try again.");
    }
  } else {
    throw new Error("AI returned an unparseable quiz");
  }

  return {
    questions: parsed,
    source: resolved.source,
    provider: resolved.provider === "custom" ? "custom" : resolved.provider,
  };
}

/** Simulate program execution into a visualization trace (client-side, replaces /api/analyze).
 *  This uses a local deterministic interpreter for JavaScript. For other languages,
 *  it returns an error indicating server-side execution is needed. */
export async function aiAnalyzeBrowser({
  code,
  language,
  provider,
  baseUrl,
  model,
  transientKey,
}: {
  code: string;
  language: string;
  provider?: string;
  baseUrl?: string | null;
  model?: string | null;
  transientKey?: string;
}): Promise<{ trace: unknown; source: string; provider: string }> {
  // JavaScript can be simulated locally using the existing interpreter.
  if (language === "javascript") {
    const { compileAndTrace } = await import("@/lib/interpreter");
    const result = compileAndTrace(code);
    return {
      trace: result,
      source: "local",
      provider: "javascript-interpreter",
    };
  }

  // For other languages, we need the AI to simulate. Use the BYOK key.
  const resolved = await getBrowserAiKey(provider ?? "openai", baseUrl, model, transientKey);
  if (!resolved) {
    throw new Error(FALLBACK_NOTICE);
  }

  // Build the same prompt used by ai-analyze.ts server-side
  const AI_LANGUAGES: Record<string, string> = {
    python: "Python",
    cpp: "C++",
    java: "Java",
    go: "Go",
    ruby: "Ruby",
  };
  const langLabel = AI_LANGUAGES[language] ?? language;

  const SYSTEM_PROMPT = `You are a deterministic code simulator that converts a program into a machine-readable visualization trace, like a debugger stepping through every statement. You simulate the program EXACTLY — never guess or invent behavior.
Respond with ONLY one valid JSON object (no markdown fences, no commentary) with this exact shape:
{
  "steps": [{"nodeId":"n2","desc":"sum = 0","line":2,"vars":[{"name":"sum","value":"0","scope":"global"}],"output":"5"}],
  "nodes": [{"id":"n1","kind":"start","label":"START","line":1,"col":0,"row":0,"section":"main"}],
  "edges": [{"id":"e1","from":"n1","to":"n2","kind":"main"}]
}

- kind is one of: start, end, process, decision, io, return, break, continue, join.
- Layout grid: col 0 is the main vertical column; loop bodies and if branches go at col+1; nested structures at col+2; row increments by 1 per level.
- NODES ARE STATIC PROGRAM STRUCTURE: exactly ONE node per source statement.
- A typical program needs 10-25 nodes. HARD LIMIT: max 25 nodes total.
- The main section "main" has a "start" node (label START) and an "end" node (label END).
- For a for loop: one process node for the init, one decision node for the condition, one process node for the update, plus body nodes. Back edges from body/update to the condition use kind "loop".
- decision nodes get two outgoing edges: kind "main" with label "true", and kind "false" with label "false".
- print / cout / printf statements become "io" nodes.
- return / break / continue statements get their own node kinds.
- Keep labels short: the actual code text of that statement (max ~30 chars).

- kind is one of: main, false, loop, break.
- Every edge must connect two existing node ids.
- Edges out of a decision use label "true" / "false".

- Simulate execution in order. Each step references a node and describes what happens.
- "vars" lists ONLY the variables whose value CHANGED at this step.
- "output" (string) appears ONLY on the step that prints, containing exactly the printed line.
- Include one step per statement execution, including each condition check of every loop iteration.
- RECURSION BUDGET: for a recursive function, simulate at most its first 3 calls.
- HARD LIMIT: max 35 steps.
- Keep "desc" and "label" short (max ~25 chars).
- NEVER put a raw double-quote character inside a JSON string value.
- If the code has a syntax error, respond with: {"nodes":[],"edges":[],"steps":[],"error":{"message":"<brief error>","line":N}}`;

  const userContent = [
    `Language: ${langLabel}`,
    "",
    "",
    "Produce the visualization trace JSON for this program. Simulate it exactly.",
    "",
    "```",
    code,
    "```",
  ]
    .filter(Boolean)
    .join("\n");

  const cfg = PROVIDER_CONFIG[resolved.provider === "custom" ? "custom" : resolved.provider];
  const base = resolved.baseUrl ?? cfg?.baseUrl ?? "https://api.openai.com/v1";
  const modelName = modelFor(resolved.provider, resolved.model);

  const content = await callOpenAiCompatible(
    resolved.apiKey,
    base,
    modelName,
    [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: userContent },
    ],
    cfg?.chatPath ?? "/chat/completions",
  );

  // Parse the JSON object from the response
  let raw = content.trim();
  raw = raw.replace(/```json/gi, "```").trim();
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new Error("AI returned an unparseable trace");
  }
  let trace: unknown;
  try {
    trace = JSON.parse(raw.slice(start, end + 1));
  } catch {
    throw new Error("AI returned malformed trace JSON. Please try again.");
  }

  return {
    trace,
    source: resolved.source,
    provider: resolved.provider === "custom" ? "custom" : resolved.provider,
  };
}
