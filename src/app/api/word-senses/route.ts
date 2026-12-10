import { NextResponse } from "next/server";
import { geminiRoute, guardAiRoute, rateLimiter } from "@/lib/ai/route-helpers";
import {
  SENSES_JSON_SCHEMA,
  SENSES_SYSTEM,
  sensesRequestSchema,
  sensesResponseSchema,
  sensesUserMessage,
} from "@/lib/items/word-ai";

/** POST /api/word-senses — the distinct meanings of a word (Gemini). Signed-in users, rate limited. */
export const runtime = "nodejs";

const limited = rateLimiter(60, 10 * 60_000);

export async function POST(request: Request) {
  const blocked = await guardAiRoute(limited);
  if (blocked) return blocked;
  const parsed = sensesRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  return geminiRoute({
    name: "Word senses",
    system: SENSES_SYSTEM,
    user: sensesUserMessage(parsed.data.english),
    schema: SENSES_JSON_SCHEMA,
    parse: (v) => sensesResponseSchema.safeParse(v),
    timeoutMs: 18_000,
    maxOutputTokens: 3072,
  });
}
