import { Bot, Clock, CreditCard, Gavel, Layers, Radar, Server, Sparkles, Target, Terminal, Timer, Users } from "lucide-react";
import Link from "next/link";
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from "@/lib/demo";

const SCRIPTS = [
  {
    icon: Sparkles, tone: "bg-violet-50 text-violet-600", title: "Create a listing with AI",
    steps: ["Log in as Maya (Seller).", "Click “Sell with AI” and upload 1–4 photos of any item.", "Click “Generate listing with AI”. Review the title, description, category and the price suggested from similar sold items.", "Tick the review box, choose “Start now” and “2 minutes”, then publish."],
  },
  {
    icon: Gavel, tone: "bg-sky-50 text-sky-600", title: "Live bidding with two bidders",
    steps: ["Open the auction in two browser windows (one normal, one private).", "Log in as Alex in one and Priya in the other.", "Place bids with the quick-bid buttons. Both windows update instantly; the leader sees a green banner, the other a red “outbid” banner."],
  },
  {
    icon: Target, tone: "bg-indigo-50 text-indigo-600", title: "Automatic maximum bidding",
    steps: ["As Alex, set a maximum of $5,000.", "As Priya, set a maximum of $7,000.", "Priya leads at $5,100 (Alex's max + one increment). Neither maximum is shown to anyone else. Equal maximums: the earlier one wins."],
  },
  {
    icon: Timer, tone: "bg-rose-50 text-rose-600", title: "Anti-sniping",
    steps: ["Wait until fewer than 30 seconds remain on a live auction.", "Place a bid. The clock gains 30 seconds and shows “Extended 1/5”, and the AI auctioneer announces it.", "Extensions stop at the cap configured for the auction."],
  },
  {
    icon: Clock, tone: "bg-emerald-50 text-emerald-600", title: "Countdown with a wrong device clock",
    steps: ["In an auction room, open “Developer: clock check” at the bottom.", "Click “+2 min”. The naive device-clock countdown jumps, while the synced countdown (the one we use) stays the same.", "Compare with a second window: the countdowns match."],
  },
  {
    icon: Bot, tone: "bg-violet-50 text-violet-600", title: "AI auctioneer",
    steps: ["Watch the AI Auctioneer panel during bidding: new high bid, “heating up”, “going once / twice”, and the result.", "Every line comes from a verified event. Gemini lines are checked by a validator (prices, bidders and claims must match) before they're shown."],
  },
  {
    icon: Radar, tone: "bg-amber-50 text-amber-600", title: "Fraud detection",
    steps: ["Log in as Admin → Fraud test → “Run fraud test” (or run npm run fraud-test).", "See how many planted fraudsters were caught and how many false alarms were raised.", "Open Fraud alerts: each alert lists the signals and their weights. Dismiss, mark suspicious, suspend, or investigate and cancel bids."],
  },
  {
    icon: CreditCard, tone: "bg-emerald-50 text-emerald-600", title: "Payment and fallback",
    steps: ["Let Sam (declining card) win an auction, with Alex as the second-highest bidder.", "When it closes, Sam's charge fails, Sam gets an email, and Alex receives a time-limited second-chance offer (Bidder dashboard → Offers).", "Accept as Alex: the card is charged, an invoice email is sent and the seller gets a payout summary. Check Mailpit at localhost:8025."],
  },
];

const COMMANDS = [
  { cmd: "docker compose up --build", text: "Start everything with seed data (2 backends behind Nginx, MongoDB, Redis, worker, Mailpit)." },
  { cmd: "npm run loadtest -- --bidders=200", text: "200 bidders on one auction across both instances; checks sent vs recorded, the winner and the final price." },
  { cmd: "npm run bots -- --auction=<id> --count=20 --lastSecond", text: "Bidder bots with configurable count, maximums, timing and last-second bids." },
  { cmd: "npm run fraud-test", text: "Generate the fraud test auctions and print caught vs false alarms." },
  { cmd: "npm run clock-test", text: "Check that clients with clocks shifted by ±2 minutes compute the same countdown." },
];

const LEGEND = [
  { swatch: "bg-live", label: "Red", meaning: "Live, urgent, or you've been outbid" },
  { swatch: "bg-win", label: "Green", meaning: "You're winning, reserve met, paid" },
  { swatch: "bg-warn", label: "Amber", meaning: "Reserve not met, needs attention" },
  { swatch: "bg-soon", label: "Blue", meaning: "Upcoming" },
  { swatch: "bg-ai", label: "Violet", meaning: "AI generated" },
  { swatch: "bg-brand", label: "Indigo", meaning: "Main actions (buttons)" },
];

export default function GuidePage() {
  return (
    <>
      <section className="hero-grid bg-navy text-white">
        <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6">
          <p className="text-sm font-bold uppercase tracking-wider text-indigo-300">Demo guide</p>
          <h1 className="mt-2 text-4xl font-extrabold tracking-tight">How to test every feature</h1>
          <p className="mt-3 max-w-2xl text-slate-300">Demo accounts, step-by-step scripts and the commands that verify the system on its own.</p>
        </div>
      </section>

      <div className="mx-auto max-w-7xl space-y-14 px-4 py-12 sm:px-6">
        <section>
          <h2 className="mb-1 flex items-center gap-2 text-2xl font-bold"><Users className="h-6 w-6 text-brand" />Demo accounts</h2>
          <p className="mb-5 text-muted">Password for all: <code className="rounded bg-slate-200 px-1.5 py-0.5 text-ink">{DEMO_PASSWORD}</code>. Or use the one-click buttons on the <Link href="/login" className="font-semibold text-brand">login page</Link>.</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {DEMO_ACCOUNTS.map((a) => (
              <div key={a.email} className="rounded-2xl border border-line bg-white p-4 shadow-card">
                <p className="font-semibold">{a.name}</p>
                <p className="truncate text-xs text-muted">{a.email}</p>
                <p className="mt-2 text-xs text-ink-soft">{a.note}</p>
              </div>
            ))}
          </div>
        </section>

        <section>
          <h2 className="mb-5 flex items-center gap-2 text-2xl font-bold"><Layers className="h-6 w-6 text-brand" />Feature walkthroughs</h2>
          <div className="grid gap-5 md:grid-cols-2">
            {SCRIPTS.map((script) => (
              <div key={script.title} className="rounded-2xl border border-line bg-white p-6 shadow-card">
                <div className="mb-4 flex items-center gap-3">
                  <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${script.tone}`}><script.icon className="h-5 w-5" /></div>
                  <p className="text-lg font-semibold">{script.title}</p>
                </div>
                <ol className="space-y-2.5">
                  {script.steps.map((step, index) => (
                    <li key={index} className="flex gap-3 text-sm text-ink-soft">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-ink">{index + 1}</span>
                      <span className="pt-0.5">{step}</span>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        </section>

        <section className="grid gap-8 lg:grid-cols-[1.3fr_1fr]">
          <div>
            <h2 className="mb-5 flex items-center gap-2 text-2xl font-bold"><Terminal className="h-6 w-6 text-brand" />Verification commands</h2>
            <div className="space-y-3">
              {COMMANDS.map((c) => (
                <div key={c.cmd} className="rounded-2xl border border-line bg-white p-4 shadow-card">
                  <code className="block rounded-lg bg-navy px-3 py-2 text-sm text-emerald-300">$ {c.cmd}</code>
                  <p className="mt-2 text-sm text-muted">{c.text}</p>
                </div>
              ))}
            </div>
          </div>
          <div className="space-y-8">
            <div>
              <h2 className="mb-5 text-2xl font-bold">Colour guide</h2>
              <div className="space-y-2 rounded-2xl border border-line bg-white p-5 shadow-card">
                {LEGEND.map((l) => (
                  <div key={l.label} className="flex items-center gap-3 text-sm"><span className={`h-4 w-4 rounded-full ${l.swatch}`} /><span className="w-14 font-semibold">{l.label}</span><span className="text-muted">{l.meaning}</span></div>
                ))}
              </div>
            </div>
            <div>
              <h2 className="mb-5 flex items-center gap-2 text-2xl font-bold"><Server className="h-6 w-6 text-brand" />Under the hood</h2>
              <ul className="space-y-2 rounded-2xl border border-line bg-white p-5 text-sm text-ink-soft shadow-card">
                <li>• Two backend instances behind Nginx; Socket.IO events shared through Redis.</li>
                <li>• Bids on one auction are processed one at a time (Redis lock) inside a MongoDB transaction, so there are no lost or double bids.</li>
                <li>• The server decides bid order, price, extensions and the winner.</li>
                <li>• A background worker charges winners, falls back to the next bidder and sends emails.</li>
              </ul>
            </div>
          </div>
        </section>
      </div>
    </>
  );
}
