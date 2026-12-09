import { NextRequest, NextResponse } from "next/server";
import { AI_LANGUAGES, analyzeTraceAi } from "@/lib/ai-analyze";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { code?: string; language?: string };
    const lang = body?.language ?? "";
    if (!body?.code || typeof body.code !== "string") {
      return NextResponse.json({ error: "Missing code" }, { status: 400 });
    }
    if (!AI_LANGUAGES[lang]) {
      return NextResponse.json({ error: "Unsupported language" }, { status: 400 });
    }

    const { trace } = await analyzeTraceAi(body.code, lang);
    return NextResponse.json({ trace });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to analyze the code. Please try again.";
    console.error("analyze error:", err);
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
