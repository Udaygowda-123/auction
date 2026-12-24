"use client";

import { ArrowRight, Zap } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { AuthShell } from "@/components/auth-shell";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input } from "@/components/ui/primitives";
import { dashboardPath, useAuth } from "@/context/auth-context";
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from "@/lib/demo";
import { cn } from "@/lib/utils";

const ROLE_TONE = { bidder: "bg-sky-100 text-sky-700", seller: "bg-violet-100 text-violet-700", admin: "bg-amber-100 text-amber-800" } as const;

function LoginForm() {
  const { login } = useAuth();
  const router = useRouter();
  const next = useSearchParams().get("next");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function signIn(address: string, secret: string, key: string) {
    setBusy(key);
    setError(null);
    try {
      const user = await login(address, secret);
      router.replace(next && next.startsWith("/") && !next.startsWith("//") ? next : dashboardPath(user.role));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally { setBusy(null); }
  }

  return (
    <AuthShell title="Welcome back" subtitle="Log in to bid, sell or review the auction house.">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void signIn(email, password, "form"); }}>
        {error && <Alert tone="live">{error}</Alert>}
        <Field label="Email"><Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" /></Field>
        <Field label="Password"><Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <Button type="submit" size="lg" className="w-full" loading={busy === "form"}>Log in <ArrowRight className="h-4 w-4" /></Button>
      </form>
      <p className="mt-4 text-center text-sm text-muted">New here? <Link href="/register" className="font-semibold text-brand">Create an account</Link></p>

      <div className="mt-10">
        <div className="mb-3 flex items-center gap-2"><Zap className="h-4 w-4 text-warn" /><p className="text-sm font-semibold">One-click demo accounts</p></div>
        <div className="space-y-2">
          {DEMO_ACCOUNTS.map((account) => (
            <button key={account.email} disabled={!!busy} onClick={() => signIn(account.email, DEMO_PASSWORD, account.email)} className="flex w-full items-center justify-between rounded-xl border border-line bg-white px-4 py-3 text-left transition hover:border-brand hover:shadow-card disabled:opacity-60">
              <div>
                <p className="text-sm font-semibold">{account.name}</p>
                <p className="text-xs text-muted">{account.note}</p>
              </div>
              <span className={cn("rounded-md px-2 py-0.5 text-[11px] font-bold uppercase", ROLE_TONE[account.role])}>{busy === account.email ? "…" : account.role}</span>
            </button>
          ))}
        </div>
        <p className="mt-3 text-xs text-muted">All demo accounts use the password <code className="rounded bg-slate-100 px-1.5 py-0.5">{DEMO_PASSWORD}</code>.</p>
      </div>
    </AuthShell>
  );
}

export default function LoginPage() {
  return <Suspense><LoginForm /></Suspense>;
}
