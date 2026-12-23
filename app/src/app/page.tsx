"use client";

import { ArrowRight, BadgeCheck, Bot, Camera, Clock, CreditCard, Gavel, Radar, Search, ShieldAlert, Sparkles, Target, Timer, Trophy } from "lucide-react";
import Link from "next/link";
import { AuctionCard, AuctionCardSkeleton } from "@/components/auction-card";
import { Countdown, ItemImage, ReserveBadge } from "@/components/auction-bits";
import { ButtonLink } from "@/components/ui/button";
import { Badge, LiveDot, SectionTitle } from "@/components/ui/primitives";
import { useAuctions } from "@/hooks/use-auctions";
import { useWatchlist } from "@/hooks/use-watchlist";
import { money } from "@/lib/utils";

const BIDDER_STEPS = [
  { icon: Search, title: "Find a lot", text: "Browse live and upcoming auctions. Save a card once so you can bid instantly." },
  { icon: Target, title: "Bid or set a maximum", text: "Place a bid, or set a private maximum and let the system bid for you, one step at a time." },
  { icon: Trophy, title: "Win and pay automatically", text: "When the clock hits zero the highest bidder wins and is charged. You get an invoice by email." },
];
const SELLER_STEPS = [
  { icon: Camera, title: "Upload photos", text: "Drop in a few photos and any notes you have about the item." },
  { icon: Sparkles, title: "AI drafts the listing", text: "AI writes the title, description and category, and suggests a price from similar sold items." },
  { icon: Gavel, title: "Review and go live", text: "Edit anything, set a reserve, choose a start time. Watch bids arrive live." },
];
const FAIRNESS = [
  { icon: Clock, tone: "bg-sky-50 text-sky-600", title: "Same clock for everyone", text: "Countdowns use the server's clock, so a wrong phone clock can't give anyone an edge." },
  { icon: Timer, tone: "bg-rose-50 text-rose-600", title: "No sniping", text: "A bid in the final 30 seconds adds 30 more seconds, so everyone gets a chance to respond." },
  { icon: Bot, tone: "bg-violet-50 text-violet-600", title: "AI auctioneer", text: "Live commentary in every room, checked against real bids so it never announces a wrong price." },
  { icon: Radar, tone: "bg-amber-50 text-amber-600", title: "Fraud monitoring", text: "Shill bidding and suspicious patterns are flagged with plain-English explanations for review." },
];
const LEGEND = [
  { swatch: "bg-live", label: "Live / urgent / outbid" },
  { swatch: "bg-win", label: "You're winning / reserve met / paid" },
  { swatch: "bg-warn", label: "Reserve not met / needs attention" },
  { swatch: "bg-soon", label: "Upcoming" },
  { swatch: "bg-ai", label: "AI generated" },
  { swatch: "bg-brand", label: "Primary action" },
];

export default function HomePage() {
  const live = useAuctions("status=live&limit=12");
  const upcoming = useAuctions("status=scheduled&limit=4");
  const { ids, toggle } = useWatchlist();
  const featured = live.auctions?.[0];

  return (
    <>
      {/* Hero */}
      <section className="hero-grid relative overflow-hidden bg-navy text-white">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 py-16 sm:px-6 lg:grid-cols-[1.1fr_0.9fr] lg:py-24">
          <div>
            <Badge tone="dark" className="mb-6 border border-white/10"><LiveDot className="text-rose-400" />{live.auctions ? `${live.auctions.length} auctions live right now` : "Live auctions"}</Badge>
            <h1 className="text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-5xl lg:text-6xl">
              Bid live.<br /><span className="bg-gradient-to-r from-indigo-300 via-violet-300 to-rose-300 bg-clip-text text-transparent">Win fair.</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-slate-300">
              Real-time auctions where the server decides every bid, AI writes your listing in seconds, and a live auctioneer calls the action.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <ButtonLink href="/auctions?status=live" variant="light" size="lg">Browse live auctions <ArrowRight className="h-4 w-4" /></ButtonLink>
              <ButtonLink href="/dashboard/seller/new" variant="outlineLight" size="lg"><Sparkles className="h-4 w-4" />Sell with AI</ButtonLink>
            </div>
            <div className="mt-10 flex flex-wrap gap-x-8 gap-y-3 text-sm text-slate-400">
              <span className="flex items-center gap-2"><BadgeCheck className="h-4 w-4 text-emerald-400" />Server-decided winners</span>
              <span className="flex items-center gap-2"><CreditCard className="h-4 w-4 text-emerald-400" />Automatic payment</span>
              <span className="flex items-center gap-2"><ShieldAlert className="h-4 w-4 text-emerald-400" />Fraud monitored</span>
            </div>
          </div>

          {/* Featured live lot */}
          <div className="relative">
            <div className="absolute -inset-4 rounded-[2rem] bg-gradient-to-br from-indigo-500/30 to-rose-500/20 blur-2xl" />
            {featured ? (
              <Link href={`/auctions/${featured.id}`} className="relative block overflow-hidden rounded-3xl border border-white/10 bg-white text-ink shadow-2xl transition hover:-translate-y-1">
                <div className="relative aspect-[16/10] bg-slate-100">
                  <ItemImage src={featured.images[0]} alt={featured.title} category={featured.category} />
                  <Badge tone="solidLive" className="absolute left-4 top-4"><LiveDot />Live now</Badge>
                </div>
                <div className="p-5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted">{featured.category}</p>
                  <p className="mt-1 line-clamp-1 text-lg font-bold">{featured.title}</p>
                  <div className="mt-4 flex items-end justify-between">
                    <div>
                      <p className="text-xs text-muted">Current bid · {featured.bidCount} bids</p>
                      <p className="text-3xl font-extrabold tabular">{money(featured.currentPrice)}</p>
                    </div>
                    <div className="text-right"><Countdown auction={featured} className="text-lg" /><div className="mt-1"><ReserveBadge auction={featured} /></div></div>
                  </div>
                  <div className="mt-4 flex h-11 items-center justify-center rounded-xl bg-brand font-semibold text-white">Join the auction room</div>
                </div>
              </Link>
            ) : (
              <div className="relative flex aspect-[4/3] items-center justify-center rounded-3xl border border-white/10 bg-white/5 text-slate-400">
                {live.auctions ? "No live auctions right now. Check upcoming lots below." : "Loading live auctions…"}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Live now */}
      <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6">
        <SectionTitle eyebrow="Happening now" title="Live auctions" description="Prices update in real time. Join a room to bid and hear the AI auctioneer." action={<ButtonLink href="/auctions?status=live" variant="secondary" size="sm">View all <ArrowRight className="h-4 w-4" /></ButtonLink>} />
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {live.auctions === null
            ? Array.from({ length: 4 }, (_, i) => <AuctionCardSkeleton key={i} />)
            : live.auctions.slice(0, 8).map((auction) => <AuctionCard key={auction.id} auction={auction} watched={ids.has(auction.id)} onToggleWatch={() => toggle(auction.id)} />)}
        </div>
        {live.auctions?.length === 0 && <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-muted">No auctions are live at the moment. Sellers can start one in under a minute from the seller dashboard.</p>}
      </section>

      {/* How it works */}
      <section className="border-y border-line bg-white">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
          <SectionTitle eyebrow="How it works" title="Simple for bidders and sellers" />
          <div className="grid gap-8 lg:grid-cols-2">
            {[{ title: "For bidders", tone: "text-sky-600 bg-sky-50", steps: BIDDER_STEPS, cta: { href: "/auctions?status=live", label: "Start bidding" } },
              { title: "For sellers", tone: "text-violet-600 bg-violet-50", steps: SELLER_STEPS, cta: { href: "/dashboard/seller/new", label: "List an item with AI" } }].map((group) => (
              <div key={group.title} className="rounded-2xl border border-line bg-canvas p-6">
                <h3 className="mb-5 text-lg font-bold">{group.title}</h3>
                <ol className="space-y-5">
                  {group.steps.map((step, index) => (
                    <li key={step.title} className="flex gap-4">
                      <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${group.tone}`}><step.icon className="h-5 w-5" /></div>
                      <div>
                        <p className="font-semibold"><span className="mr-2 text-muted">{index + 1}.</span>{step.title}</p>
                        <p className="mt-0.5 text-sm text-muted">{step.text}</p>
                      </div>
                    </li>
                  ))}
                </ol>
                <ButtonLink href={group.cta.href} variant="secondary" size="sm" className="mt-6">{group.cta.label} <ArrowRight className="h-4 w-4" /></ButtonLink>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Fairness */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
        <SectionTitle eyebrow="Built for fairness" title="Every bidder plays by the same rules" description="All bids are checked and ordered by the server. Nothing important is decided by the browser." />
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {FAIRNESS.map((item) => (
            <div key={item.title} className="rounded-2xl border border-line bg-white p-6 shadow-card">
              <div className={`mb-4 flex h-11 w-11 items-center justify-center rounded-xl ${item.tone}`}><item.icon className="h-5 w-5" /></div>
              <p className="font-semibold">{item.title}</p>
              <p className="mt-1 text-sm leading-relaxed text-muted">{item.text}</p>
            </div>
          ))}
        </div>
        <div className="mt-8 rounded-2xl border border-line bg-white p-5">
          <p className="mb-3 text-sm font-semibold">What the colours mean</p>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {LEGEND.map((item) => <span key={item.label} className="flex items-center gap-2 text-sm text-ink-soft"><span className={`h-3 w-3 rounded-full ${item.swatch}`} />{item.label}</span>)}
          </div>
        </div>
      </section>

      {/* Upcoming */}
      {!!upcoming.auctions?.length && (
        <section className="mx-auto max-w-7xl px-4 pb-6 sm:px-6">
          <SectionTitle eyebrow="Coming up" title="Upcoming auctions" description="Add lots to your watchlist so you don't miss the start." action={<ButtonLink href="/auctions?status=scheduled" variant="secondary" size="sm">All upcoming <ArrowRight className="h-4 w-4" /></ButtonLink>} />
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {upcoming.auctions.map((auction) => <AuctionCard key={auction.id} auction={auction} watched={ids.has(auction.id)} onToggleWatch={() => toggle(auction.id)} />)}
          </div>
        </section>
      )}

      {/* Demo CTA */}
      <section className="mx-auto max-w-7xl px-4 pt-10 sm:px-6">
        <div className="flex flex-col items-start justify-between gap-6 rounded-3xl bg-gradient-to-r from-indigo-600 to-violet-600 p-8 text-white md:flex-row md:items-center">
          <div>
            <p className="text-2xl font-bold">Trying the demo?</p>
            <p className="mt-1 text-indigo-100">Demo accounts for bidders, sellers and admins, plus step-by-step scripts for every feature.</p>
          </div>
          <ButtonLink href="/guide" variant="light" size="lg">Open the demo guide <ArrowRight className="h-4 w-4" /></ButtonLink>
        </div>
      </section>
    </>
  );
}
