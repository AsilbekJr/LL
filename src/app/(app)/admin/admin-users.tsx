"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Eye, EyeOff, KeyRound, Loader2, Lock, LockOpen, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Field, Notice } from "@/components/ui/form-controls";
import { Input } from "@/components/ui/input";
import { generatePassword, newUserSchema, PASSWORD_MIN, type AdminUserRow } from "@/lib/admin/access";
import { uz } from "@/lib/i18n/uz";
import { cn } from "@/lib/utils";

const API = "/api/admin/users";

async function call<T>(method: "GET" | "POST" | "PATCH", body?: unknown): Promise<T> {
  const res = await fetch(API, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error ?? `http_${res.status}`);
  return json;
}

function errorText(e: unknown): string {
  const code = e instanceof Error ? e.message : "";
  const t = uz.admin.errors;
  return code in t ? t[code as keyof typeof t] : t.upstream;
}

function formatDate(iso: string | null): string {
  if (!iso) return uz.admin.never;
  return new Intl.DateTimeFormat("uz-UZ", {
    timeZone: "Asia/Tashkent",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function AdminUsers() {
  return (
    <div className="flex flex-col gap-5 pb-24">
      <CreateUser />
      <UserList />
    </div>
  );
}

function CreateUser() {
  const t = uz.admin;
  const qc = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [created, setCreated] = useState<{ email: string; password: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const valid = newUserSchema.safeParse({ email, password });
  const create = useMutation({
    mutationFn: () => call<{ id: string; email: string }>("POST", { email, password }),
    onSuccess: (r) => {
      setCreated({ email: r.email, password });
      setEmail("");
      setPassword("");
      setShow(false);
      setCopied(false);
      void qc.invalidateQueries({ queryKey: ["admin-users"] });
    },
  });

  async function copy() {
    if (!created) return;
    await navigator.clipboard
      .writeText(
        `${t.copyTemplate}\n${location.origin}/login\nEmail: ${created.email}\n${t.password}: ${created.password}`,
      )
      .then(() => setCopied(true))
      .catch(() => undefined);
  }

  return (
    <section className="rounded-2xl border bg-card p-5 shadow-(--shadow-soft) sm:p-6">
      <h2 className="flex items-center gap-2 font-display text-xl font-semibold">
        <UserPlus className="size-5 text-primary" aria-hidden />
        {t.createTitle}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">{t.createBody}</p>

      <form
        className="mt-4 flex flex-col gap-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (valid.success && !create.isPending) create.mutate();
        }}
      >
        <Field id="admin-email" label="Email">
          <Input
            type="email"
            inputMode="email"
            autoComplete="off"
            autoCapitalize="none"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="ism@example.com"
          />
        </Field>
        <Field id="admin-password" label={t.password} hint={t.passwordHint(PASSWORD_MIN)}>
          <div className="flex gap-2">
            <Input
              id="admin-password"
              type={show ? "text" : "password"}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="flex-1"
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setShow((s) => !s)}
              aria-label={show ? t.hide : t.show}
              title={show ? t.hide : t.show}
            >
              {show ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setPassword(generatePassword());
                setShow(true);
              }}
            >
              <KeyRound aria-hidden />
              {t.generate}
            </Button>
          </div>
        </Field>
        {create.isError ? <Notice tone="danger">{errorText(create.error)}</Notice> : null}
        <Button type="submit" size="lg" disabled={!valid.success || create.isPending}>
          {create.isPending ? <Loader2 className="animate-spin" aria-hidden /> : <UserPlus aria-hidden />}
          {t.create}
        </Button>
      </form>

      {created ? (
        <div className="mt-4 rounded-xl border border-success/30 bg-success-soft px-4 py-3 text-sm">
          <p className="font-semibold text-success">{t.created}</p>
          <p className="mt-2 font-mono text-foreground">{created.email}</p>
          <p className="font-mono text-foreground">{created.password}</p>
          <p className="mt-2 text-xs text-muted-foreground">{t.createdHint}</p>
          <Button variant="secondary" size="sm" className="mt-3" onClick={copy}>
            {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
            {copied ? t.copied : t.copy}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

function UserList() {
  const t = uz.admin;
  const qc = useQueryClient();
  const users = useQuery({
    queryKey: ["admin-users"],
    queryFn: () => call<{ users: AdminUserRow[] }>("GET").then((r) => r.users),
  });
  const access = useMutation({
    mutationFn: (v: { id: string; blocked: boolean }) => call("PATCH", v),
    onSettled: () => qc.invalidateQueries({ queryKey: ["admin-users"] }),
  });

  return (
    <section className="rounded-2xl border bg-card p-5 shadow-(--shadow-soft) sm:p-6">
      <h2 className="font-display text-xl font-semibold">
        {t.listTitle}
        {users.data ? <span className="ml-2 text-muted-foreground">{users.data.length}</span> : null}
      </h2>
      {users.isPending ? (
        <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden />
          {t.loading}
        </p>
      ) : users.isError ? (
        <Notice tone="danger" className="mt-4">
          {errorText(users.error)}
        </Notice>
      ) : (
        <ul className="mt-4 flex flex-col divide-y">
          {users.data.map((u) => {
            const busy = access.isPending && access.variables?.id === u.id;
            return (
              <li key={u.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p
                    className={cn(
                      "truncate font-semibold",
                      u.blocked && "text-muted-foreground line-through",
                    )}
                  >
                    {u.email}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t.createdAt}: {formatDate(u.createdAt)} · {t.lastSignIn}: {formatDate(u.lastSignInAt)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {u.isAdmin ? <Badge tone="primary">{t.adminBadge}</Badge> : null}
                  <Badge tone={u.blocked ? "danger" : "success"}>{u.blocked ? t.closed : t.open}</Badge>
                  {u.isSelf ? null : (
                    <Button
                      variant={u.blocked ? "secondary" : "outline"}
                      size="sm"
                      disabled={busy}
                      onClick={() => access.mutate({ id: u.id, blocked: !u.blocked })}
                    >
                      {busy ? (
                        <Loader2 className="animate-spin" aria-hidden />
                      ) : u.blocked ? (
                        <LockOpen aria-hidden />
                      ) : (
                        <Lock aria-hidden />
                      )}
                      {u.blocked ? t.unblock : t.block}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {access.isError ? (
        <Notice tone="danger" className="mt-3">
          {errorText(access.error)}
        </Notice>
      ) : null}
      <p className="mt-4 text-xs text-muted-foreground">{t.blockHint}</p>
    </section>
  );
}
