// ---------------------------------------------------------------------------
// /api/ai-keys — CRUD for user-supplied AI keys (BYOK).
//
// NOTE (auth): this file has no real authentication yet. It trusts the
// x-byok-user-id request header to identify the user. Before deploying, swap
// that for a next-auth session (next-auth is already a dependency):
//
//   import { getServerSession } from "next-auth";
//   const session = await getServerSession({ req, res });
//   const userId = session?.user.id;
//   if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
//
// Until then, send x-byok-user-id in development only.
// ---------------------------------------------------------------------------

import { NextRequest, NextResponse } from "next/server";
import { upsertAiKey, listAiKeys, deleteAiKey, isValidProvider } from "@/lib/ai-key";

export const runtime = "nodejs";

function userIdFromRequest(req: NextRequest): string | null {
  return req.headers.get("x-byok-user-id") || null;
}

export async function GET(req: NextRequest) {
  const userId = userIdFromRequest(req);
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized: provide x-byok-user-id" }, { status: 401 });
  }
  try {
    const keys = await listAiKeys(userId);
    return NextResponse.json({ keys });
  } catch (err) {
    console.error("ai-keys list error:", err);
    return NextResponse.json({ error: "Failed to list AI keys" }, { status: 500 });
  }
}

interface UpsertBody {
  provider: string;
  apiKey: string;
  name?: string | null;
  baseUrl?: string | null;
  model?: string | null;
}

export async function POST(req: NextRequest) {
  const userId = userIdFromRequest(req);
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized: provide x-byok-user-id" }, { status: 401 });
  }
  try {
    const body = (await req.json()) as UpsertBody;
    if (!body.provider || !isValidProvider(body.provider)) {
      return NextResponse.json({ error: "Invalid or missing provider" }, { status: 400 });
    }
    if (!body.apiKey || typeof body.apiKey !== "string") {
      return NextResponse.json({ error: "apiKey is required" }, { status: 400 });
    }
    const stored = await upsertAiKey({
      userId,
      provider: body.provider,
      apiKey: body.apiKey,
      name: body.name ?? null,
      baseUrl: body.baseUrl ?? null,
      model: body.model ?? null,
    });
    return NextResponse.json({ key: stored });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to store AI key";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const userId = userIdFromRequest(req);
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized: provide x-byok-user-id" }, { status: 401 });
  }
  try {
    const { searchParams } = new URL(req.url);
    const keyId = searchParams.get("id");
    if (!keyId) {
      return NextResponse.json({ error: "Missing key id" }, { status: 400 });
    }
    await deleteAiKey(userId, keyId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("ai-keys delete error:", err);
    return NextResponse.json({ error: "Failed to delete AI key" }, { status: 500 });
  }
}
