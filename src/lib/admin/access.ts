import { z } from "zod";

/**
 * Admin: pure rules shared by the admin page, its API route and tests.
 * Who is an admin comes from the server-only env ADMIN_EMAILS
 * (comma-separated); never from the database or the browser.
 */

/** "a@x.uz, B@y.uz" → ["a@x.uz", "b@y.uz"]. */
export function parseAdminEmails(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(/[,;\s]+/)
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.includes("@"));
}

export function isAdminEmail(email: string | null | undefined, admins: readonly string[]): boolean {
  return Boolean(email) && admins.includes(email!.trim().toLowerCase());
}

/** Supabase hashes with bcrypt, which uses only the first 72 bytes. */
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 72;

export const newUserSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: z.string().min(PASSWORD_MIN).max(PASSWORD_MAX),
});
export type NewUser = z.infer<typeof newUserSchema>;

export const accessSchema = z.object({
  id: z.uuid(),
  blocked: z.boolean(),
});

/** "Blocked" in Supabase = banned; ~100 years is how "until unblocked" is expressed. */
export const BAN_FOREVER = "876000h";

export function isBlocked(bannedUntil: string | null | undefined, now = new Date()): boolean {
  return Boolean(bannedUntil) && new Date(bannedUntil!).getTime() > now.getTime();
}

/** Readable random password: no look-alike characters (0/O, 1/l/I). */
const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function generatePassword(length = 12, random: (n: number) => Uint32Array = cryptoRandom): string {
  const bytes = random(length);
  let out = "";
  for (let i = 0; i < length; i++) out += ALPHABET[bytes[i]! % ALPHABET.length];
  return out;
}

function cryptoRandom(n: number): Uint32Array {
  return crypto.getRandomValues(new Uint32Array(n));
}

/** What the admin list shows for one user. */
export interface AdminUserRow {
  id: string;
  email: string;
  createdAt: string;
  lastSignInAt: string | null;
  blocked: boolean;
  isAdmin: boolean;
  isSelf: boolean;
}
