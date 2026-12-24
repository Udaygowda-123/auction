"use client";

import { ArrowRight, Gavel, Store } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AuthShell } from "@/components/auth-shell";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input } from "@/components/ui/primitives";
import { dashboardPath, useAuth } from "@/context/auth-context";
import { cn } from "@/lib/utils";

export default function RegisterPage() {
  const { register } = useAuth();
  const router = useRouter();
  const [form, setForm] = useState({ name: "", email: "", password: "", role: "bidder" as "bidder" | "seller" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const user = await register(form);
      router.replace(user.role === "bidder" ? "/dashboard/bidder?tab=payment&welcome=1" : dashboardPath(user.role));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed");
    } finally { setBusy(false); }
  }

  const roles = [
    { value: "bidder" as const, icon: Gavel, title: "I want to bid", text: "Join auctions and win items" },
    { value: "seller" as const, icon: Store, title: "I want to sell", text: "List items with AI help" },
  ];

  return (
    <AuthShell title="Create your account" subtitle="Takes 30 seconds. Choose how you'll use BidLive.">
      <form className="space-y-4" onSubmit={submit}>
        {error && <Alert tone="live">{error}</Alert>}
        <div className="grid grid-cols-2 gap-3">
          {roles.map((role) => (
            <button type="button" key={role.value} onClick={() => setForm({ ...form, role: role.value })} className={cn("rounded-xl border-2 p-4 text-left transition", form.role === role.value ? "border-brand bg-brand-soft" : "border-line bg-white hover:border-slate-300")}>
              <role.icon className={cn("mb-2 h-5 w-5", form.role === role.value ? "text-brand" : "text-muted")} />
              <p className="text-sm font-semibold">{role.title}</p>
              <p className="text-xs text-muted">{role.text}</p>
            </button>
          ))}
        </div>
        <Field label="Full name"><Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Jane Doe" /></Field>
        <Field label="Email"><Input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@example.com" /></Field>
        <Field label="Password" hint="At least 8 characters."><Input type="password" required minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
        <Button type="submit" size="lg" className="w-full" loading={busy}>Create account <ArrowRight className="h-4 w-4" /></Button>
        {form.role === "bidder" && <p className="text-center text-xs text-muted">Next step: save a test card so you can bid. No real money is ever charged.</p>}
      </form>
      <p className="mt-4 text-center text-sm text-muted">Already have an account? <Link href="/login" className="font-semibold text-brand">Log in</Link></p>
    </AuthShell>
  );
}
