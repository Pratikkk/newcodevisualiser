import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { getAiClient } from "@/lib/ai-client";

export const runtime = "nodejs";
export const maxDuration = 60;

interface ExplainBody {
  mode: "overview" | "step";
  code: string;
  language?: string;
  stepDesc?: string;
  stepIndex?: number;
  totalSteps?: number;
  nodeKind?: string;
  nodeLabel?: string;
  vars?: { name: string; value: string; scope: string }[];
  output?: string[];
}

const LANGUAGES: Record<string, string> = {
  javascript: "JavaScript",
  python: "Python",
  cpp: "C++",
  java: "Java",
  go: "Go",
  ruby: "Ruby",
};

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session as any)?.user?.id;

    const body = (await req.json()) as ExplainBody;
    if (!body?.code || typeof body.code !== "string") {
      return NextResponse.json({ error: "Missing code" }, { status: 400 });
    }
    const lang = LANGUAGES[body.language ?? "javascript"] ?? "JavaScript";

    const systemPrompt = `You are an expert programming tutor inside an interactive code visualizer app.
The user writes ${lang} and watches it execute step by step on a flowchart.
Explain concepts clearly for a learner: use short paragraphs, bullet points, and concrete variable values.
Use Markdown. Never invent variables or behavior that is not in the provided data. Keep answers under 250 words.`;

    let userContent: string;
    if (body.mode === "step") {
      userContent = [
        `Explain ONE execution step of this ${lang} program to a learner.`,
        "",
        "```",
        body.code,
        "```",
        "",
        `Current step (step ${body.stepIndex ?? "?"} of ${body.totalSteps ?? "?"}): ${body.stepDesc ?? ""}`,
        body.nodeKind ? `Flowchart node type: ${body.nodeKind}` : "",
        body.nodeLabel ? `Flowchart node: ${body.nodeLabel}` : "",
        body.vars && body.vars.length > 0
          ? `Variables right now: ${body.vars.map((v) => `${v.name}=${v.value}`).join(", ")}`
          : "Variables right now: none",
        body.output && body.output.length > 0 ? `Console output so far: ${body.output.join(" | ")}` : "",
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
        body.code,
        "```",
        "",
        "Cover, concisely:",
        `1. What the ${lang} program does overall (with the expected final output).`,
        "2. A short walkthrough of the main flow / control structures.",
        "3. One interesting thing to watch for while stepping through the visualization.",
      ].join("\n");
    }

    // --- BYOK: resolve the user's key (or fall back to the app's ZAI key) ---
    const ai = await getAiClient(req, userId);

    const completion = await ai.chat.completions.create({
      messages: [
        { role: "assistant", content: systemPrompt },
        { role: "user", content: userContent },
      ],
      thinking: { type: "disabled" },
    });

    const explanation = completion.choices[0]?.message?.content;
    if (!explanation || !explanation.trim()) {
      return NextResponse.json({ error: "Empty response from AI" }, { status: 502 });
    }

    // Lightweight audit signal — tell the client whose key was used (never the key itself).
    const res = NextResponse.json({ explanation, aiSource: ai.source, aiProvider: ai.provider });
    if (ai.keyPrefix) {
      res.headers.set("x-ai-key-prefix", ai.keyPrefix);
    }
    return res;
  } catch (err) {
    console.error("explain error:", err);
    return NextResponse.json({ error: "Failed to generate explanation. Please try again." }, { status: 500 });
  }
}
