import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { getAiClient } from "@/lib/ai-client";
import JSON5 from "json5";

export const runtime = "nodejs";
export const maxDuration = 120;

const LANGUAGES: Record<string, string> = {
  javascript: "JavaScript",
  python: "Python",
  cpp: "C++",
  java: "Java",
  go: "Go",
  ruby: "Ruby",
};

const SYSTEM_PROMPT = `You are a programming teacher that generates multiple-choice quizzes to test whether a student can mentally trace a program.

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

interface QuizQuestion {
  question: string;
  options: string[];
  answer: number;
  explanation: string;
}

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session as any)?.user?.id;

    const body = (await req.json()) as { code?: string; language?: string; output?: string[] };
    const lang = body?.language ?? "javascript";
    if (!body?.code || typeof body.code !== "string") {
      return NextResponse.json({ error: "Missing code" }, { status: 400 });
    }

    const langLabel = LANGUAGES[lang] ?? lang;
    const userContent = [
      `Language: ${langLabel}`,
      body.output && body.output.length > 0
        ? `Program output (for your reference):\n${body.output.slice(0, 40).map((l, i) => `${i + 1}. ${l}`).join("\n")}`
        : "",
      "",
      "Generate the quiz JSON array for this program:",
      "",
      "```",
      body.code,
      "```",
    ]
      .filter(Boolean)
      .join("\n");

    // --- BYOK: resolve the user's key (or fall back to the app's ZAI key) ---
    const ai = await getAiClient(req, userId);
    const completion = await ai.chat.completions.create({
      messages: [
        { role: "assistant", content: SYSTEM_PROMPT },
        { role: "user", content: userContent },
      ],
      thinking: { type: "disabled" },
    });

    let raw = completion.choices[0]?.message?.content ?? "";
    if (!raw.trim()) {
      return NextResponse.json({ error: "Empty response from AI" }, { status: 502 });
    }

    raw = raw.replace(/```json/gi, "```").trim();
    const start = raw.indexOf("[");
    const end = raw.lastIndexOf("]");
    if (start < 0 || end <= start) {
      return NextResponse.json({ error: "AI returned an unparseable quiz" }, { status: 502 });
    }
    const jsonText = raw.slice(start, end + 1);

    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      try {
        parsed = JSON5.parse(jsonText);
      } catch {
        console.error("quiz parse failed. head:", raw.slice(0, 300));
        return NextResponse.json({ error: "AI returned malformed quiz JSON. Please try again." }, { status: 502 });
      }
    }

    if (!Array.isArray(parsed)) {
      return NextResponse.json({ error: "AI returned an unexpected quiz format" }, { status: 502 });
    }

    const questions: QuizQuestion[] = [];
    for (const q of parsed) {
      if (!q || typeof q !== "object") continue;
      const obj = q as Record<string, unknown>;
      const question = typeof obj.question === "string" ? obj.question : "";
      const options = Array.isArray(obj.options)
        ? obj.options.filter((o): o is string => typeof o === "string").slice(0, 4)
        : [];
      const answer = typeof obj.answer === "number" ? obj.answer : -1;
      const explanation = typeof obj.explanation === "string" ? obj.explanation : "";
      if (question && options.length >= 2 && answer >= 0 && answer < options.length) {
        questions.push({ question, options, answer, explanation });
      }
    }

    if (questions.length === 0) {
      return NextResponse.json({ error: "The AI produced no valid quiz questions. Try again." }, { status: 502 });
    }

    const res = NextResponse.json({ questions, aiSource: ai.source, aiProvider: ai.provider });
    if (ai.keyPrefix) res.headers.set("x-ai-key-prefix", ai.keyPrefix);
    return res;
  } catch (err) {
    console.error("quiz error:", err);
    return NextResponse.json({ error: "Failed to generate the quiz. Please try again." }, { status: 500 });
  }
}
