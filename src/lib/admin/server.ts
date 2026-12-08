import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/database.types";
import { isAdminEmail, parseAdminEmails } from "./access";

/** Admin emails from the server-only env (never NEXT_PUBLIC). */
export function adminEmails(): string[] {
  return parseAdminEmails(process.env.ADMIN_EMAILS);
}

/** The signed-in admin ({ id, email }) or null — verified JWT claims, not the cookie as-is. */
export async function currentAdmin(): Promise<{ id: string; email: string } | null> {
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data) return null;
  const { sub, email } = data.claims as { sub?: unknown; email?: unknown };
  if (typeof sub !== "string" || typeof email !== "string") return null;
  return isAdminEmail(email, adminEmails()) ? { id: sub, email } : null;
}

export function serviceKeyConfigured(): boolean {
  return Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
}

/**
 * Service-role client for auth admin calls. Bypasses RLS — use only after
 * currentAdmin() said yes, and never import this from client code.
 */
export function adminClient(): SupabaseClient<Database> {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");
  return createClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Writes must come from this site (cookie auth + JSON is otherwise open to cross-site posts). */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}
