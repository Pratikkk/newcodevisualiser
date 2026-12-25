import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { getAiClient } from "@/lib/ai-client";

export const runtime = "nodejs";
export const maxDuration = 60;

interface ComplexityBody {
  code: string;
  language?: string;
  estimate?: string | null;
  basis?: string;
  recursion?: string | null;
  maxLoopDepth?: number;
  measured?: {
    steps: number;
    calls: number;
    maxCallDepth: number;
    uniqueLines: number;
  };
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

    const body = (await req.json()) as ComplexityBody;
    if (!body?.code || typeof body.code !== "string") {
      return NextResponse.json({ error: "Missing code" }, { status: 400 });
    }
    const lang = LANGUAGES[body.language ?? "javascript"] ?? "JavaScript";

    const systemPrompt = `You are an expert algorithms tutor inside an interactive code visualizer app.
The user wrote a ${lang} program and the app produced a static time-complexity estimate for it.
Explain Big-O notation concepts clearly for a learner. Use Markdown. Keep answers under 220 words.
Never invent behavior that is not in the provided data. If the static estimate may be wrong
(e.g. the loop bound doesn't scale with input), say so honestly and give the more accurate class.`;

    const userContent = [
      "Explain the time complexity of this program for a learner.",
      "",
      "```",
      body.code,
      "```",
      "",
      `Static estimate: ${body.estimate ?? "unknown"}`,
      body.basis ? `Why the app estimated this: ${body.basis}` : "",
      body.recursion ? `Recursion detected: ${body.recursion}` : "",
      body.maxLoopDepth !== undefined ? `Max loop nesting depth: ${body.maxLoopDepth}` : "",
      body.measured
        ? `Measured on the current run: ${body.measured.steps} steps, ${body.measured.calls} function calls, max call depth ${body.measured.maxCallDepth}.`
        : "",
      "",
      "Cover, concisely:",
      "1. Why this program has this complexity class (point at the actual loops / recursion).",
      "2. How the work grows when the input gets 10x bigger.",
      "3. One concrete way to improve it (if any).",
    ]
      .filter(Boolean)
      .join("\n");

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
    const res = NextResponse.json({ explanation, aiSource: ai.source, aiProvider: ai.provider });
    if (ai.keyPrefix) res.headers.set("x-ai-key-prefix", ai.keyPrefix);
    return res;
  } catch (err) {
    console.error("complexity explain error:", err);
    return NextResponse.json({ error: "Failed to generate explanation. Please try again." }, { status: 500 });
  }
}
