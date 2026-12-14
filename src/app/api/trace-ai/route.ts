// ---------------------------------------------------------------------------
// GET /api/trace-ai?id=<jobId> — poll the status of a background AI
// step-trace job created by /api/execute (hybrid C++ / Java / Go mode).
//
// Every poll round-trip is a short, small JSON reply, so the preview
// gateway's ~60 s window is never at risk no matter how long the AI
// generation actually takes. See src/lib/ai-jobs.ts for the rationale.
//
// Replies:
//   200 { status: "pending" }
//   200 { status: "done",    trace, diverged }
//   200 { status: "error",   aiError }
//   404 { status: "missing" }                       (unknown or expired job)
// ---------------------------------------------------------------------------

import { NextRequest, NextResponse } from "next/server";
import { getAiJob } from "@/lib/ai-jobs";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id") ?? "";
  const job = getAiJob(id);
  if (!job) {
    return NextResponse.json({ status: "missing" }, { status: 404 });
  }
  if (job.status === "done") {
    return NextResponse.json({ status: "done", trace: job.trace, diverged: !!job.diverged });
  }
  if (job.status === "error") {
    return NextResponse.json({ status: "error", aiError: job.aiError ?? "AI trace failed" });
  }
  return NextResponse.json({ status: "pending" });
}
