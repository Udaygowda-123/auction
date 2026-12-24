"use client";

import { AlertTriangle, CheckCircle2, Clock, CreditCard, Gavel, Gift, Heart, Trophy, X, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { AuctionCard } from "@/components/auction-card";
import { Countdown, ItemImage, StatusBadge } from "@/components/auction-bits";
import { DashboardHeader, PageLoading } from "@/components/dashboard-shell";
import { PaymentMethodPanel } from "@/components/payment-method-form";
import { Button, ButtonLink } from "@/components/ui/button";
import { Alert, Badge, Card, EmptyState, Stat, Tabs } from "@/components/ui/primitives";
import { useRequireRole } from "@/context/auth-context";
import { useWatchlist } from "@/hooks/use-watchlist";
import { api } from "@/lib/api";
import type { Auction } from "@/lib/types";
import { money } from "@/lib/utils";

type Tab = "bids" | "watchlist" | "won" | "offers" | "payment";
interface BidItem { auction: Auction; myHighestBid: number | null; myBidCount: number; myMaximum: number | null }
interface WonItem { auction: Auction; payment: { status: string; amount: number; provider: string; failureReason: string | null; kind: string } | null }
interface Offer { id: string; amount: number; status: string; expiresAt: string; auction: { id: string; title: string; image: string | null } | null }
interface DashboardNotice { tone: "win" | "live" | "brand"; title: string; body: string; href?: string }

function myStanding(item: BidItem) {
  const a = item.auction;
  if (a.status === "live") return a.isLeading ? { tone: "win" as const, label: "Winning", icon: CheckCircle2 } : { tone: "live" as const, label: "Outbid", icon: AlertTriangle };
  if (a.status === "ended") return a.isWinner ? { tone: "win" as const, label: "Won", icon: Trophy } : { tone: "neutral" as const, label: "Lost", icon: XCircle };
  return { tone: "neutral" as const, label: a.status, icon: Clock };
}

function BidderDashboard() {
  const { user, loading } = useRequireRole("bidder");
  const params = useSearchParams();
  const router = useRouter();
  const tab = (params.get("tab") as Tab) || "bids";
  const [bids, setBids] = useState<BidItem[] | null>(null);
  const [won, setWon] = useState<WonItem[] | null>(null);
  const [offers, setOffers] = useState<Offer[] | null>(null);
  const [watch, setWatch] = useState<Auction[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<DashboardNotice | null>(null);
  const { ids, toggle } = useWatchlist();

  const load = useCallback(async () => {
    const [b, w, o, wl] = await Promise.all([
      api<{ items: BidItem[] }>("/me/bids"),
      api<{ items: WonItem[] }>("/me/won"),
      api<{ offers: Offer[] }>("/payments/offers"),
      api<{ auctions: Auction[] }>("/me/watchlist"),
    ]);
    setBids(b.items); setWon(w.items); setOffers(o.offers); setWatch(wl.auctions);
  }, []);

  useEffect(() => {
    if (!user) return;
    void load();
    const timer = window.setInterval(() => { void load(); }, 5_000);
    return () => window.clearInterval(timer);
  }, [user, load]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 10_000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  if (loading || !user) return <PageLoading />;
  const live = bids?.filter((b) => b.auction.status === "live") ?? [];
  const winning = live.filter((b) => b.auction.isLeading).length;
  const pendingOffers = offers?.filter((o) => o.status === "pending") ?? [];

  async function respond(offerId: string, action: "accept" | "decline") {
    setBusy(offerId + action);
    try {
      await api(`/payments/offers/${offerId}/${action}`, { method: "POST" });
      setNotice(action === "accept"
        ? { tone: "brand", title: "Offer accepted", body: "We’re charging your saved card. Watch the Won tab for the payment result." }
        : { tone: "brand", title: "Offer declined", body: "You won’t be charged for this offer." });
      await load();
    } catch (err) {
      setNotice({ tone: "live", title: "Could not update the offer", body: err instanceof Error ? err.message : "Please refresh and try again." });
    }
    finally { setBusy(null); }
  }

  const failedPayments = won?.filter((item) => item.payment?.status === "failed") ?? [];

  return (
    <>
      <DashboardHeader eyebrow="Bidder dashboard" title={`Hi, ${user.name.split(" ")[0]}`} description="Track your bids, wins and payments in one place." action={<ButtonLink href="/auctions?status=live"><Gavel className="h-4 w-4" />Find live auctions</ButtonLink>} />
      <div className="mx-auto max-w-7xl space-y-8 px-4 py-8 sm:px-6">
        {notice && (
          <div className="fixed right-4 top-20 z-50 w-[min(28rem,calc(100vw-2rem))] shadow-xl" role="status" aria-live="polite">
            <Alert tone={notice.tone} title={notice.title}>
              <div className="flex items-start justify-between gap-3"><span>{notice.body}{notice.href && <> <Link className="font-semibold underline" href={notice.href}>View details</Link>.</>}</span><button type="button" className="shrink-0 rounded p-1 hover:bg-black/5" aria-label="Dismiss notification" onClick={() => setNotice(null)}><X className="h-4 w-4" /></button></div>
            </Alert>
          </div>
        )}
        {!user.paymentMethod && user.requirePaymentMethod && (
          <Alert tone="warn" icon={<CreditCard className="h-5 w-5" />} title="Add a card to start bidding">
            {params.get("welcome") ? "Welcome! One last step: " : ""}Save a test card below. You&apos;re only charged if you win.
          </Alert>
        )}
        {pendingOffers.length > 0 && tab !== "offers" && (
          <Alert tone="brand" icon={<Gift className="h-5 w-5" />} title={`You have ${pendingOffers.length} second-chance offer${pendingOffers.length > 1 ? "s" : ""}`}>
            The previous winner&apos;s payment failed. Accept an offer to authorize a charge to your saved card, or decline it. <button className="font-semibold underline" onClick={() => router.replace("/dashboard/bidder?tab=offers")}>Review offers</button>
          </Alert>
        )}
        {failedPayments.map((item) => (
          <Alert key={`payment-failed-${item.auction.id}`} tone="live" icon={<XCircle className="h-5 w-5" />} title={`Card payment declined for ${item.auction.title}`}>
            {item.auction.settlementStatus === "paid" && !item.auction.isWinner
              ? "Another bidder accepted the second-chance offer and paid. You were not charged."
              : item.auction.settlementStatus === "offered"
                ? "The item is now offered to the next eligible bidder. You were not charged."
                : item.auction.settlementStatus === "failed"
                  ? "No other eligible bidder completed the purchase. The seller can relist the item. You were not charged."
                  : "The next eligible bidder is being contacted. You were not charged."}
            {item.payment?.failureReason && <span className="block text-xs">Payment detail: {item.payment.failureReason}</span>}
            <span className="mt-1 block">Update your saved card for future auctions in the <Link className="font-semibold underline" href="/dashboard/bidder?tab=payment">Payment tab</Link>.</span>
          </Alert>
        ))}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Active bids" value={live.length} icon={<Gavel className="h-5 w-5" />} tone="brand" />
          <Stat label="Currently winning" value={winning} icon={<CheckCircle2 className="h-5 w-5" />} tone="win" hint={live.length - winning > 0 ? `${live.length - winning} outbid` : undefined} />
          <Stat label="Auctions won" value={won?.length ?? "—"} icon={<Trophy className="h-5 w-5" />} tone="warn" />
          <Stat label="Payment card" value={user.paymentMethod ? `•••• ${user.paymentMethod.last4}` : "None"} icon={<CreditCard className="h-5 w-5" />} tone={user.paymentMethod ? "win" : "live"} />
        </div>

        <Tabs value={tab} onChange={(value) => router.replace(`/dashboard/bidder?tab=${value}`)} items={[
          { value: "bids", label: "My bids", count: bids?.length, icon: <Gavel className="h-4 w-4" /> },
          { value: "watchlist", label: "Watchlist", count: watch?.length, icon: <Heart className="h-4 w-4" /> },
          { value: "won", label: "Won", count: won?.length, icon: <Trophy className="h-4 w-4" /> },
          { value: "offers", label: "Offers", count: pendingOffers.length || undefined, icon: <Gift className="h-4 w-4" /> },
          { value: "payment", label: "Payment", icon: <CreditCard className="h-4 w-4" /> },
        ]} />

        {tab === "bids" && (bids?.length === 0
          ? <EmptyState icon={<Gavel className="h-5 w-5" />} title="No bids yet" action={<ButtonLink href="/auctions?status=live">Browse live auctions</ButtonLink>}>Join a live auction and place your first bid.</EmptyState>
          : (
            <Card className="divide-y divide-line">
              {bids?.map((item) => {
                const standing = myStanding(item);
                return (
                  <Link key={item.auction.id} href={`/auctions/${item.auction.id}`} className="flex flex-wrap items-center gap-4 p-4 transition hover:bg-slate-50">
                    <div className="h-16 w-20 shrink-0 overflow-hidden rounded-lg bg-slate-100"><ItemImage src={item.auction.images[0]} alt={item.auction.title} /></div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{item.auction.title}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                        <StatusBadge auction={item.auction} />
                        <span>Your highest: <b className="text-ink">{money(item.myHighestBid)}</b></span>
                        {item.myMaximum != null && <span>· Your max (private): <b className="text-ink">{money(item.myMaximum)}</b></span>}
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-xs text-muted">{item.auction.status === "ended" ? "Final" : "Current"}</p>
                      <p className="text-lg font-bold tabular">{money(item.auction.finalPrice ?? item.auction.currentPrice)}</p>
                      {item.auction.status === "live" && <Countdown auction={item.auction} compact className="text-xs" />}
                    </div>
                    <Badge tone={standing.tone} className="w-24 justify-center"><standing.icon className="h-3.5 w-3.5" />{standing.label}</Badge>
                  </Link>
                );
              })}
            </Card>
          ))}

        {tab === "watchlist" && (watch?.length === 0
          ? <EmptyState icon={<Heart className="h-5 w-5" />} title="Your watchlist is empty">Tap the heart on any auction to follow it here.</EmptyState>
          : <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">{watch?.map((a) => <AuctionCard key={a.id} auction={a} watched={ids.has(a.id)} onToggleWatch={async () => { await toggle(a.id); void load(); }} />)}</div>)}

        {tab === "won" && (won?.length === 0
          ? <EmptyState icon={<Trophy className="h-5 w-5" />} title="No wins yet">Auctions you win will appear here with their payment status.</EmptyState>
          : (
            <div className="grid gap-4 md:grid-cols-2">
              {won?.map((item) => (
                <Card key={item.auction.id} className="flex gap-4 p-4">
                  <div className="h-24 w-28 shrink-0 overflow-hidden rounded-xl bg-slate-100"><ItemImage src={item.auction.images[0]} alt={item.auction.title} /></div>
                  <div className="min-w-0 flex-1">
                    <Link href={`/auctions/${item.auction.id}`} className="line-clamp-1 font-semibold hover:text-brand">{item.auction.title}</Link>
                    <p className="text-2xl font-bold tabular">{money(item.auction.finalPrice)}</p>
                    <div className="mt-2">
                      {!item.payment || item.payment.status === "processing"
                        ? <Badge tone="soon"><Clock className="h-3.5 w-3.5" />Charging your card…</Badge>
                        : item.payment.status === "succeeded"
                          ? <div><Badge tone="win"><CheckCircle2 className="h-3.5 w-3.5" />Paid · invoice queued</Badge><p className="mt-1 text-xs text-muted">Your payment succeeded. The invoice was sent to the email on your account.</p></div>
                          : <div><Badge tone="live"><XCircle className="h-3.5 w-3.5" />Card payment declined</Badge><p className="mt-1 text-xs text-muted">{item.auction.settlementStatus === "paid" && !item.auction.isWinner ? "Another bidder accepted the offer and paid; you were not charged." : item.auction.settlementStatus === "offered" ? "The next eligible bidder has been offered the item; you were not charged." : item.auction.settlementStatus === "failed" ? "No eligible bidder completed payment; the seller can relist the item." : "The next eligible bidder is being contacted; you were not charged."}</p></div>}
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          ))}

        {tab === "offers" && (offers?.length === 0
          ? <EmptyState icon={<Gift className="h-5 w-5" />} title="No offers">If a winner&apos;s payment fails and you were the next-highest bidder, you&apos;ll get a time-limited offer here.</EmptyState>
          : (
            <div className="grid gap-4 md:grid-cols-2">
              {offers?.map((offer) => (
                <Card key={offer.id} className="p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-brand">Second-chance offer</p>
                      <p className="mt-1 font-semibold">{offer.auction?.title}</p>
                      <p className="text-2xl font-bold tabular">{money(offer.amount)}</p>
                      <p className="text-xs text-muted">Your highest bid in this auction</p>
                    </div>
                    <Badge tone={offer.status === "pending" ? "brand" : offer.status === "accepted" ? "win" : "neutral"}>{offer.status.replace("_", " ")}</Badge>
                  </div>
                  {offer.status === "pending" && (
                    <>
                      <p className="mt-3 text-sm text-muted">Expires {new Date(offer.expiresAt).toLocaleTimeString()}. Accepting charges your saved card.</p>
                      <div className="mt-4 flex gap-2">
                        <Button variant="success" loading={busy === offer.id + "accept"} onClick={() => respond(offer.id, "accept")}>Accept & pay</Button>
                        <Button variant="secondary" loading={busy === offer.id + "decline"} onClick={() => respond(offer.id, "decline")}>Decline</Button>
                      </div>
                    </>
                  )}
                  {offer.status === "accepted" && <p className="mt-3 text-sm text-muted">You accepted this offer. We’re charging your saved card; the result will appear in the Won tab.</p>}
                  {offer.status === "payment_failed" && <p className="mt-3 text-sm text-live">Your card payment was declined. You were not charged, and the item is being offered to the next eligible bidder.</p>}
                  {offer.status === "declined" && <p className="mt-3 text-sm text-muted">You declined this offer and won’t be charged.</p>}
                  {offer.status === "expired" && <p className="mt-3 text-sm text-muted">This offer expired before it was accepted.</p>}
                </Card>
              ))}
            </div>
          ))}

        {tab === "payment" && <PaymentMethodPanel />}
      </div>
    </>
  );
}

export default function BidderDashboardPage() {
  return <Suspense><BidderDashboard /></Suspense>;
}
