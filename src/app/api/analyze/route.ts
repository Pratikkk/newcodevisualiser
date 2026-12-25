import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { getAiClient } from "@/lib/ai-client";
import { analyzeTraceAi, AI_LANGUAGES } from "@/lib/ai-analyze";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session as any)?.user?.id;

    const body = (await req.json()) as { code?: string; language?: string };
    const lang = body?.language ?? "";
    if (!body?.code || typeof body.code !== "string") {
      return NextResponse.json({ error: "Missing code" }, { status: 400 });
    }
    if (!AI_LANGUAGES[lang]) {
      return NextResponse.json({ error: "Unsupported language" }, { status: 400 });
    }

    // --- BYOK: resolve the user's key (or fall back to the app's ZAI key) ---
    const ai = await getAiClient(req, userId);

    const { trace } = await analyzeTraceAi(body.code, lang, undefined, false, ai);
    const res = NextResponse.json({ trace, aiSource: ai.source, aiProvider: ai.provider });
    if (ai.keyPrefix) res.headers.set("x-ai-key-prefix", ai.keyPrefix);
    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to analyze the code. Please try again.";
    console.error("analyze error:", err);
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
