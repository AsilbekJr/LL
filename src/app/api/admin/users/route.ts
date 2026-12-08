import { NextResponse } from "next/server";
import {
  accessSchema,
  BAN_FOREVER,
  isAdminEmail,
  isBlocked,
  newUserSchema,
  type AdminUserRow,
} from "@/lib/admin/access";
import {
  adminClient,
  adminEmails,
  currentAdmin,
  isSameOrigin,
  serviceKeyConfigured,
} from "@/lib/admin/server";

/**
 * /api/admin/users — the admin creates accounts and opens / closes access.
 * GET: list · POST: create { email, password } · PATCH: { id, blocked }.
 * Non-admins get 404 (the page does not "exist" for them).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const notFound = () => NextResponse.json({ error: "not_found" }, { status: 404 });

async function guard(request: Request, write: boolean) {
  const admin = await currentAdmin();
  if (!admin) return { error: notFound() };
  if (write && !isSameOrigin(request)) {
    return { error: NextResponse.json({ error: "bad_origin" }, { status: 403 }) };
  }
  if (!serviceKeyConfigured()) {
    return { error: NextResponse.json({ error: "misconfigured" }, { status: 503 }) };
  }
  return { admin };
}

export async function GET(request: Request) {
  const g = await guard(request, false);
  if (g.error) return g.error;
  const { data, error } = await adminClient().auth.admin.listUsers({ page: 1, perPage: 500 });
  if (error) return NextResponse.json({ error: "upstream" }, { status: 502 });
  const admins = adminEmails();
  const users: AdminUserRow[] = data.users
    .map((u) => ({
      id: u.id,
      email: u.email ?? "",
      createdAt: u.created_at,
      lastSignInAt: u.last_sign_in_at ?? null,
      blocked: isBlocked(u.banned_until),
      isAdmin: isAdminEmail(u.email, admins),
      isSelf: u.id === g.admin.id,
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return NextResponse.json({ users });
}

export async function POST(request: Request) {
  const g = await guard(request, true);
  if (g.error) return g.error;
  const parsed = newUserSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });

  const { data, error } = await adminClient().auth.admin.createUser({
    email: parsed.data.email,
    password: parsed.data.password,
    // The admin vouches for the address: no confirmation email needed.
    email_confirm: true,
  });
  if (error) {
    const exists = error.status === 422 || /already|exists|registered/i.test(error.message);
    return NextResponse.json({ error: exists ? "exists" : "upstream" }, { status: exists ? 409 : 502 });
  }
  return NextResponse.json({ id: data.user.id, email: data.user.email }, { status: 201 });
}

export async function PATCH(request: Request) {
  const g = await guard(request, true);
  if (g.error) return g.error;
  const parsed = accessSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  // An admin cannot lock themselves out.
  if (parsed.data.id === g.admin.id) return NextResponse.json({ error: "self" }, { status: 400 });

  const { error } = await adminClient().auth.admin.updateUserById(parsed.data.id, {
    ban_duration: parsed.data.blocked ? BAN_FOREVER : "none",
  });
  if (error) return NextResponse.json({ error: "upstream" }, { status: 502 });
  return NextResponse.json({ ok: true });
}
