import { CheckCircle2 } from "lucide-react";
import type { ReactNode } from "react";

/** Two-column auth layout: form on the left, a short value pitch on the right. */
export function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-2 lg:py-20">
      <div className="mx-auto w-full max-w-md">
        <h1 className="text-3xl font-extrabold tracking-tight">{title}</h1>
        <p className="mt-2 text-muted">{subtitle}</p>
        <div className="mt-8">{children}</div>
      </div>
      <div className="hero-grid relative hidden overflow-hidden rounded-3xl bg-navy p-10 text-white lg:block">
        <p className="text-sm font-bold uppercase tracking-wider text-indigo-300">Why BidLive</p>
        <p className="mt-3 text-3xl font-bold leading-tight">Live auctions that are fast, fair and easy to follow.</p>
        <ul className="mt-8 space-y-4 text-slate-200">
          {[
            "Every bid is checked and ordered by the server",
            "Automatic bidding up to your private maximum",
            "Late bids extend the clock, so nobody gets sniped",
            "AI writes listings and calls the auction live",
            "Winners are charged automatically (Stripe test mode)",
          ].map((item) => <li key={item} className="flex gap-3"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />{item}</li>)}
        </ul>
      </div>
    </div>
  );
}
