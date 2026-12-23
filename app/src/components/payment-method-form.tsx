"use client";

import { CardElement, Elements, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe, type Stripe } from "@stripe/stripe-js";
import { CheckCircle2, CreditCard, FlaskConical, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/context/auth-context";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { Alert, Card } from "./ui/primitives";

interface PaymentConfig { mode: "stripe" | "simulated"; publishableKey: string | null; testCards: Array<{ number: string; brand: string; outcome: string; label: string }> }

function StripeCardForm({ onSaved }: { onSaved: () => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (!stripe || !elements) return;
    setBusy(true);
    setError(null);
    try {
      const { clientSecret } = await api<{ clientSecret: string }>("/payments/setup-intent", { method: "POST" });
      const card = elements.getElement(CardElement);
      if (!card) throw new Error("Card form not ready");
      const result = await stripe.confirmCardSetup(clientSecret, { payment_method: { card } });
      if (result.error) throw new Error(result.error.message);
      await api("/payments/payment-method", { body: { setupIntentId: result.setupIntent.id } });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save card");
    } finally { setBusy(false); }
  }

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-line bg-white p-4"><CardElement options={{ style: { base: { fontSize: "15px", color: "#0f172a" } } }} /></div>
      {error && <Alert tone="live">{error}</Alert>}
      <Button onClick={save} loading={busy} className="w-full"><CreditCard className="h-4 w-4" />Save card securely with Stripe</Button>
      <p className="text-xs text-muted">Test mode: use <code>4242 4242 4242 4242</code> (succeeds) or <code>4000 0000 0000 0341</code> (saves, but charges fail). Any future expiry and any CVC.</p>
    </div>
  );
}

export function PaymentMethodPanel() {
  const { user, refresh } = useAuth();
  const [config, setConfig] = useState<PaymentConfig | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stripePromise = useMemo<Promise<Stripe | null> | null>(() => (config?.mode === "stripe" && config.publishableKey ? loadStripe(config.publishableKey) : null), [config]);

  useEffect(() => { api<PaymentConfig>("/payments/config").then(setConfig).catch((err) => setError(err.message)); }, []);

  async function saveSimulated(number: string) {
    setBusy(number);
    setError(null);
    try { await api("/payments/payment-method", { body: { testCard: number } }); await refresh(); }
    catch (err) { setError(err instanceof Error ? err.message : "Could not save card"); }
    finally { setBusy(null); }
  }

  async function remove() {
    setBusy("remove");
    try { await api("/payments/payment-method", { method: "DELETE" }); await refresh(); }
    finally { setBusy(null); }
  }

  const saved = user?.paymentMethod;
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <Card className="p-6">
        <h3 className="text-lg font-bold">Payment card</h3>
        <p className="mt-1 text-sm text-muted">You need a saved card before you can bid. If you win, it&apos;s charged automatically when the auction ends. If that payment fails, the item is offered to the next-highest bidder.</p>

        {saved && (
          <div className="mt-5 flex items-center justify-between rounded-xl border border-emerald-200 bg-win-soft p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-14 items-center justify-center rounded-lg bg-gradient-to-br from-slate-800 to-slate-950 text-[10px] font-bold uppercase text-white">{saved.brand}</div>
              <div>
                <p className="font-semibold text-emerald-950">•••• {saved.last4}</p>
                <p className="flex items-center gap-1 text-xs text-emerald-800"><CheckCircle2 className="h-3.5 w-3.5" />Saved · {saved.provider === "stripe" ? "Stripe test mode" : "Simulated test card"}</p>
              </div>
            </div>
            <Button variant="ghost" size="sm" onClick={remove} loading={busy === "remove"}><Trash2 className="h-4 w-4" />Remove</Button>
          </div>
        )}

        {error && <Alert tone="live" className="mt-4">{error}</Alert>}

        <div className="mt-6">
          <p className="mb-3 text-sm font-semibold">{saved ? "Replace card" : "Add a card"}</p>
          {!config && <p className="text-sm text-muted">Loading…</p>}
          {config?.mode === "stripe" && stripePromise && <Elements stripe={stripePromise}><StripeCardForm onSaved={() => void refresh()} /></Elements>}
          {config?.mode === "stripe" && !stripePromise && <Alert tone="warn">Stripe is enabled on the server but STRIPE_PUBLISHABLE_KEY is missing.</Alert>}
          {config?.mode === "simulated" && (
            <div className="space-y-3">
              <Alert tone="ai" icon={<FlaskConical className="h-5 w-5" />} title="Payment simulator">No Stripe key is configured, so payments are simulated. Pick one of Stripe&apos;s official test cards below. Real card numbers are never accepted.</Alert>
              <div className="grid gap-2 sm:grid-cols-2">
                {config.testCards.map((card) => (
                  <button key={card.number} disabled={!!busy} onClick={() => saveSimulated(card.number)} className={cn("rounded-xl border p-4 text-left transition hover:shadow-card disabled:opacity-60", saved?.last4 === card.number.slice(-4) ? "border-brand bg-brand-soft" : "border-line bg-white hover:border-slate-300")}>
                    <p className="font-mono text-sm font-semibold">{card.number.replace(/(\d{4})/g, "$1 ").trim()}</p>
                    <p className={cn("mt-1 text-xs font-semibold", card.outcome === "succeeds" ? "text-win" : "text-live")}>{card.label}</p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </Card>
      <Card className="h-fit p-6 text-sm">
        <p className="font-semibold">How payment works</p>
        <ol className="mt-3 space-y-3 text-muted">
          <li><b className="text-ink">1.</b> Save a card (stored by Stripe, never on our servers).</li>
          <li><b className="text-ink">2.</b> Win an auction: we charge the final price automatically.</li>
          <li><b className="text-ink">3.</b> Get an invoice by email. The seller gets a payout summary.</li>
          <li><b className="text-ink">4.</b> If a winner&apos;s payment fails, the next-highest bidder gets a time-limited offer.</li>
        </ol>
        <p className="mt-4 rounded-lg bg-slate-50 p-3 text-xs text-muted">Emails in the demo are delivered to Mailpit at <code>localhost:8025</code>.</p>
      </Card>
    </div>
  );
}
