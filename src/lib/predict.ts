// ---------------------------------------------------------------------------
// Prediction engine: generates a "guess before you step" question from the
// next execution step. Works for both the local JS interpreter and AI traces
// because it only depends on ExecStep data.
// ---------------------------------------------------------------------------

import { ExecStep, Flowchart } from "@/lib/interpreter";

export type PredictKind = "output" | "decision" | "var" | "desc";

export interface PredictQuestion {
  kind: PredictKind;
  prompt: string;
  options: string[];
  answer: number; // index into options
  hint: string;
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Generate plausible wrong answers around the correct one. */
function distractorsFor(correct: string, pool: Set<string>): string[] {
  const out: string[] = [];
  const n = Number(correct);
  if (!Number.isNaN(n) && Number.isFinite(n)) {
    out.push(String(n + 1), String(n - 1), String(n * 2));
  } else {
    out.push(
      correct.split("").reverse().join(""),
      correct.toUpperCase(),
      `undefined`,
    );
  }
  for (const d of out) {
    if (d !== correct) pool.add(d);
  }
  return out;
}

export function makePrediction(
  steps: ExecStep[],
  curIdx: number,
  flow: Flowchart | undefined,
): PredictQuestion | null {
  const next = steps[curIdx + 1];
  if (!next) return null;
  const cur = steps[curIdx];

  let kind: PredictKind = "desc";
  let prompt = "";
  let correct = "";
  const pool = new Set<string>();

  // --- 1. output question -------------------------------------------------
  if (next.output !== undefined && next.output !== "") {
    kind = "output";
    correct = next.output;
    for (const st of steps) {
      if (st.output && st.output !== correct) pool.add(st.output);
    }
    for (const v of next.vars) {
      if (v.value !== correct && !v.value.startsWith("[")) pool.add(v.value);
    }
    pool.add("(nothing is printed)");
    prompt = "What will be printed on the next step?";
  }

  // --- 2. decision question -----------------------------------------------
  if (kind === "desc") {
    const node = flow?.nodes.get(next.nodeId);
    if (node?.kind === "decision") {
      const m = /^(.*?)(?:\s*(?:->|→)\s*)(true|false)$/i.exec(next.desc.trim());
      if (m) {
        kind = "decision";
        correct = m[2].toLowerCase();
        prompt = `Will the condition "${m[1].trim()}" evaluate to true or false on the next step?`;
      }
    }
  }

  // --- 3. variable-change question -----------------------------------------
  if (kind === "desc") {
    const prevMap = new Map<string, string>();
    for (const v of cur?.vars ?? []) prevMap.set(`${v.scope}|${v.name}`, v.value);
    for (const v of next.vars) {
      const key = `${v.scope}|${v.name}`;
      const before = prevMap.get(key) ?? "__new__";
      if (before !== v.value && !v.value.startsWith("[")) {
        kind = "var";
        correct = v.value;
        pool.add(before === "__new__" ? "undefined" : before);
        const n = Number(correct);
        if (!Number.isNaN(n) && Number.isFinite(n)) {
          pool.add(String(n + 1));
          pool.add(String(n - 1));
          pool.add(String(n * 2));
        } else {
          pool.add("undefined");
        }
        for (const o of next.vars) {
          if (o.value !== correct && !o.value.startsWith("[")) pool.add(o.value);
        }
        prompt = `What will the variable "${v.name}" become after the next step?`;
        break;
      }
    }
  }

  // --- 4. fallback: "what happens next" -------------------------------------
  if (kind === "desc") {
    kind = "desc";
    correct = next.desc;
    const candidates: string[] = [];
    // prefer nearby future steps, then any other step
    for (let i = curIdx + 2; i < steps.length; i++) {
      if (steps[i].desc && steps[i].desc !== correct && steps[i].nodeId !== "__end__") candidates.push(steps[i].desc);
    }
    for (let i = 0; i < curIdx; i++) {
      if (steps[i].desc && steps[i].desc !== correct && steps[i].nodeId !== "__end__") candidates.push(steps[i].desc);
    }
    for (const c of candidates) {
      if (pool.size >= 3) break;
      pool.add(c);
    }
    // fill with variations if still short
    distractorsFor(correct, pool);
    prompt = "What happens on the next step?";
  }

  // build final option list
  const distractors = [...pool].filter((d) => d !== correct).slice(0, 3);
  // fill up with generic variations if we still do not have 3
  const fillers = [`${correct}!`, String(Number(correct) + 3), "none of these"];
  for (const f of fillers) {
    if (distractors.length >= 3) break;
    if (f !== correct && !distractors.includes(f)) distractors.push(f);
  }
  const options = shuffle([correct, ...distractors.slice(0, 3)]);
  const answer = options.indexOf(correct);

  const hints: Record<PredictKind, string> = {
    output: "Trace the code carefully — think about what value the print statement receives.",
    decision: "Check the current values of every variable in the condition.",
    var: "Follow the assignment step by step using the current variable values.",
    desc: "Look at the flowchart: which node comes next after the current one?",
  };

  return { kind, prompt, options, answer, hint: hints[kind] };
}
