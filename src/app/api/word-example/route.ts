import { NextResponse } from "next/server";
import { geminiRoute, guardAiRoute, rateLimiter } from "@/lib/ai/route-helpers";
import {
  EXAMPLE_JSON_SCHEMA,
  EXAMPLE_SYSTEM,
  exampleRequestSchema,
  exampleResponseSchema,
  exampleUserMessage,
} from "@/lib/items/word-ai";

/** POST /api/word-example — a new, easier example for one meaning (Gemini). Signed-in users, rate limited. */
export const runtime = "nodejs";

const limited = rateLimiter(40, 10 * 60_000);

export async function POST(request: Request) {
  const blocked = await guardAiRoute(limited);
  if (blocked) return blocked;
  const parsed = exampleRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  return geminiRoute({
    name: "Word example",
    system: EXAMPLE_SYSTEM,
    user: exampleUserMessage(parsed.data),
    schema: EXAMPLE_JSON_SCHEMA,
    parse: (v) => exampleResponseSchema.safeParse(v),
    timeoutMs: 15_000,
    maxOutputTokens: 512,
  });
}
