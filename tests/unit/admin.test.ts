import { describe, expect, it } from "vitest";
import {
  generatePassword,
  isAdminEmail,
  isBlocked,
  newUserSchema,
  parseAdminEmails,
} from "@/lib/admin/access";

describe("admin access", () => {
  it("parses ADMIN_EMAILS loosely and case-insensitively", () => {
    expect(parseAdminEmails(" A@x.uz, b@y.uz ;c@z.uz  junk ")).toEqual(["a@x.uz", "b@y.uz", "c@z.uz"]);
    expect(parseAdminEmails(undefined)).toEqual([]);
  });

  it("checks admins by email", () => {
    const admins = parseAdminEmails("boss@ll.uz");
    expect(isAdminEmail("Boss@LL.uz", admins)).toBe(true);
    expect(isAdminEmail("user@ll.uz", admins)).toBe(false);
    expect(isAdminEmail(null, admins)).toBe(false);
    expect(isAdminEmail("boss@ll.uz", [])).toBe(false);
  });

  it("validates a new user", () => {
    expect(newUserSchema.safeParse({ email: " Ali@Mail.uz ", password: "12345678" })).toMatchObject({
      success: true,
      data: { email: "ali@mail.uz" },
    });
    expect(newUserSchema.safeParse({ email: "ali", password: "12345678" }).success).toBe(false);
    expect(newUserSchema.safeParse({ email: "ali@mail.uz", password: "short" }).success).toBe(false);
    expect(newUserSchema.safeParse({ email: "ali@mail.uz", password: "x".repeat(73) }).success).toBe(false);
  });

  it("reads Supabase bans", () => {
    const now = new Date("2026-12-08T10:00:00Z");
    expect(isBlocked("2126-12-08T10:00:00Z", now)).toBe(true);
    expect(isBlocked("2026-12-01T10:00:00Z", now)).toBe(false);
    expect(isBlocked(null, now)).toBe(false);
  });

  it("generates readable passwords that pass validation", () => {
    const p = generatePassword();
    expect(p).toHaveLength(12);
    expect(p).not.toMatch(/[0O1lI]/);
    expect(newUserSchema.safeParse({ email: "a@b.uz", password: p }).success).toBe(true);
  });
});
