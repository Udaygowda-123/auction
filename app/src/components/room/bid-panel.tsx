"use client";

import { AlertTriangle, CheckCircle2, Clock, CreditCard, Info, Lock, LogIn, ShieldCheck, Target, TimerReset, TrendingUp, Trophy, XCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/context/auth-context";
import { useServerNow } from "@/hooks/use-server-clock";
import type { RoomNotice } from "@/hooks/use-auction-room";
import { api } from "@/lib/api";
import type { Auction, BidOutcome, Viewer } from "@/lib/types";
import { bidIncrement, quickBids } from "@/lib/rules";
import { cn, formatDuration, money } from "@/lib/utils";
import { ReserveBadge, StatusBadge } from "../auction-bits";
import { Button, ButtonLink } from "../ui/button";
import { Alert, Card, Input } from "../ui/primitives";

interface Props {
  auction: Auction;
  viewer: Viewer | null;
  isLeading: boolean;
  notice: RoomNotice | null;
  onBid: (amount: number, kind: "manual" | "max") => Promise<BidOutcome>;
}

function BigCountdown({ auction }: { auction: Auction }) {
  const { now } = useServerNow(200);
  const start = new Date(auction.startTime).getTime();
  const end = new Date(auction.endTime).getTime();
  if (auction.status === "scheduled") {
    return (
      <div className="rounded-xl bg-soon-soft p-4 text-center">
        <p className="text-xs font-semibold uppercase tracking-wider text-soon">Opens in</p>
        <p className="mt-1 text-3xl font-extrabold tabular text-sky-900">{formatDuration(start - now)}</p>
      </div>
    );
  }
  if (auction.status !== "live") return null;
  const remaining = Math.max(0, end - now);
  const total = Math.max(1, end - start);
  const urgent = remaining <= auction.extensionWindowSeconds * 1000;
  return (
    <div className={cn("rounded-xl p-4", urgent ? "bg-live-soft" : "bg-slate-50")}>
      <div className="flex items-center justify-between">
        <p className={cn("text-xs font-semibold uppercase tracking-wider", urgent ? "text-live" : "text-muted")}>{urgent ? "Final seconds" : "Time left"}</p>
        {auction.extensionCount > 0 && <span className="flex items-center gap-1 text-xs font-semibold text-warn"><TimerReset className="h-3.5 w-3.5" />Extended {auction.extensionCount}/{auction.maximumExtensions}</span>}
      </div>
      <p className={cn("mt-1 text-4xl font-extrabold tabular tracking-tight", urgent ? "text-live" : "text-ink")}>{remaining > 0 ? formatDuration(remaining) : "Closing…"}</p>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-200">
        <div className={cn("h-full rounded-full transition-all", urgent ? "bg-live" : "bg-brand")} style={{ width: `${Math.min(100, (remaining / total) * 100)}%` }} />
      </div>
      {urgent && auction.extensionCount < auction.maximumExtensions && <p className="mt-2 text-xs text-rose-800">A bid now adds {auction.extensionSeconds}s to the clock (anti-sniping).</p>}
    </div>
  );
}

interface PaymentState { status: string; failureReason: string | null; amount: number; kind: string }

function ResultBox({ auction, viewer, payment }: { auction: Auction; viewer: Viewer | null; payment: PaymentState | null }) {
  const won = !!viewer && auction.leaderLabel === viewer.bidderLabel && auction.resultStatus === "sold";
  if (auction.status === "cancelled") return <Alert tone="neutral" icon={<XCircle className="h-5 w-5" />} title="Auction cancelled">{auction.cancelReason ?? "This auction was cancelled."}</Alert>;
  if (payment?.status === "failed") {
    const completedByNextBidder = auction.settlementStatus === "paid" && !auction.isWinner;
    return <Alert tone="live" icon={<XCircle className="h-5 w-5" />} title="Your card payment was declined">
      {completedByNextBidder
        ? "Another bidder accepted the second-chance offer and paid. You were not charged. Check your bidder dashboard for the full payment status."
        : "You were not charged. The item has been offered to the next eligible bidder. Check your bidder dashboard for updates."}
      {payment.failureReason && <span className="mt-1 block text-xs">Payment detail: {payment.failureReason}</span>}
    </Alert>;
  }
  if (payment?.status === "processing") return <Alert tone="soon" icon={<Clock className="h-5 w-5" />} title="Payment is processing">We’re checking the card payment. This panel will update automatically.</Alert>;
  if (payment?.status === "succeeded") return <Alert tone="win" icon={<CheckCircle2 className="h-5 w-5" />} title="Payment complete">Your card was charged successfully. The invoice was queued for email.</Alert>;
  if (auction.resultStatus === "sold") {
    return won
      ? <Alert tone="soon" icon={<Clock className="h-5 w-5" />} title={`You won for ${money(auction.finalPrice)}!`}>Your saved card is being charged. This panel will update with the payment result; the invoice appears in your dashboard and email inbox.</Alert>
      : <Alert tone="win" icon={<Trophy className="h-5 w-5" />} title={`Sold for ${money(auction.finalPrice)}`}>Won by {auction.leaderLabel}.</Alert>;
  }
  return <Alert tone="warn" icon={<Lock className="h-5 w-5" />} title="Not sold">{auction.bidCount ? "Bidding closed below the seller's reserve price." : "The auction closed without any bids."}</Alert>;
}

export function BidPanel({ auction, viewer, isLeading, notice, onBid }: Props) {
  const { user } = useAuth();
  const [custom, setCustom] = useState("");
  const [maximum, setMaximum] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [payment, setPayment] = useState<PaymentState | null>(null);
  const live = auction.status === "live";
  const options = quickBids(auction.minimumNextBid);

  useEffect(() => {
    setPayment(null);
    if (!user || user.role !== "bidder" || auction.status !== "ended") return;
    let active = true;
    const refresh = async () => {
      try {
        const result = await api<{ myPayment: PaymentState | null }>(`/payments/auctions/${auction.id}/settlement`);
        if (active) setPayment(result.myPayment);
      } catch {
        // A bidder who has not yet received an offer is not involved in settlement yet.
      }
    };
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 3_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [auction.id, auction.status, user]);

  useEffect(() => { setError(null); }, [auction.seq]);

  async function submit(amount: number, kind: "manual" | "max", key: string) {
    setBusy(key);
    setError(null);
    try {
      const outcome = await onBid(amount, kind);
      if (!outcome.accepted) setError(outcome.message);
      if (kind === "manual") setCustom(""); else setMaximum("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Bid failed");
    } finally { setBusy(null); }
  }

  const stateBanner = user?.role === "bidder" && live && viewer && auction.leaderLabel
    ? isLeading
      ? <div className="flex items-center gap-2 bg-win px-5 py-2.5 text-sm font-semibold text-white"><CheckCircle2 className="h-4 w-4" />You&apos;re the highest bidder</div>
      : (viewer.myMaximum != null) && <div className="flex items-center gap-2 bg-live px-5 py-2.5 text-sm font-semibold text-white"><AlertTriangle className="h-4 w-4" />You&apos;ve been outbid</div>
    : null;

  return (
    <Card className="overflow-hidden">
      {stateBanner}
      <div className="space-y-5 p-5">
        <div className="flex items-center justify-between">
          <StatusBadge auction={auction} />
          <ReserveBadge auction={auction} />
        </div>

        <div>
          <p className="text-sm text-muted">{auction.status === "ended" ? "Final price" : auction.bidCount ? "Current bid" : "Starting bid"}</p>
          <p key={auction.currentPrice} className="animate-slide-in text-5xl font-extrabold tabular tracking-tight text-ink">{money(auction.status === "ended" && auction.finalPrice ? auction.finalPrice : auction.currentPrice)}</p>
          <p className="mt-1.5 text-sm text-muted">
            {auction.bidCount} bids
            {auction.leaderLabel && <> · Leading: <span className={cn("font-semibold", isLeading ? "text-win" : "text-ink")}>{isLeading ? "You" : auction.leaderLabel}</span></>}
          </p>
        </div>

        <BigCountdown auction={auction} />

        {(auction.status === "ended" || auction.status === "cancelled") && <ResultBox auction={auction} viewer={viewer} payment={payment} />}

        {notice && Date.now() - notice.at < 8000 && (
          <Alert tone={notice.tone} icon={notice.tone === "win" ? <CheckCircle2 className="h-5 w-5" /> : notice.tone === "warn" ? <TimerReset className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />}>{notice.text}</Alert>
        )}
        {error && <Alert tone="live" icon={<XCircle className="h-5 w-5" />}>{error}</Alert>}

        {/* Who can bid */}
        {!user && (live || auction.status === "scheduled") && (
          <div className="rounded-xl border border-dashed border-slate-300 p-4 text-center">
            <p className="text-sm text-muted">Log in as a bidder to place bids.</p>
            <ButtonLink href={`/login?next=/auctions/${auction.id}`} className="mt-3 w-full"><LogIn className="h-4 w-4" />Log in to bid</ButtonLink>
          </div>
        )}
        {user && user.role !== "bidder" && live && (
          <Alert tone="neutral" icon={<Info className="h-5 w-5" />} title={viewer?.isSeller ? "This is your auction" : "Viewing as admin"}>
            {viewer?.isSeller ? "Sellers can't bid on their own items. You're seeing bids live as they arrive." : "Admins can watch but not bid."}
            {auction.reservePrice != null && <> Reserve: <b>{money(auction.reservePrice)}</b> (only you and admins can see this).</>}
          </Alert>
        )}
        {user?.role === "bidder" && user.requirePaymentMethod && !user.paymentMethod && live && (
          <Alert tone="warn" icon={<CreditCard className="h-5 w-5" />} title="Save a card to start bidding">
            Winners are charged automatically when the auction ends. <Link href="/dashboard/bidder?tab=payment" className="font-semibold underline">Add a test card</Link> (takes 10 seconds).
          </Alert>
        )}

        {/* Bidding controls */}
        {user?.role === "bidder" && live && (
          <div className="space-y-5">
            <div>
              <div className="mb-2 flex items-center justify-between">
                <p className="text-sm font-semibold">Quick bid</p>
                <p className="text-xs text-muted">Increment: {money(bidIncrement(auction.currentPrice))}</p>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {options.map((amount, index) => (
                  <Button key={amount} variant={index === 0 ? "primary" : "secondary"} className="h-12 tabular" loading={busy === `quick-${index}`} disabled={!!busy || isLeading} onClick={() => submit(amount, "manual", `quick-${index}`)}>
                    {money(amount)}
                  </Button>
                ))}
              </div>
              {isLeading && <p className="mt-2 text-xs text-win">You&apos;re leading. You can&apos;t outbid yourself, but you can raise your maximum below.</p>}
            </div>

            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const value = Number(custom); if (value > 0) void submit(value, "manual", "custom"); }}>
              <div className="relative flex-1">
                <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-muted">$</span>
                <Input type="number" inputMode="numeric" min={auction.minimumNextBid} step={1} placeholder={`${auction.minimumNextBid} or more`} value={custom} onChange={(e) => setCustom(e.target.value)} className="pl-7 tabular" disabled={isLeading} />
              </div>
              <Button type="submit" loading={busy === "custom"} disabled={!!busy || !custom || isLeading}><TrendingUp className="h-4 w-4" />Bid</Button>
            </form>

            <div className="rounded-xl border border-indigo-200 bg-brand-soft/60 p-4">
              <div className="mb-1 flex items-center gap-2"><Target className="h-4 w-4 text-brand" /><p className="text-sm font-semibold text-indigo-950">Automatic bidding</p></div>
              <p className="mb-3 text-xs leading-relaxed text-indigo-900/80">Set the most you&apos;re willing to pay. We bid for you only as much as needed to stay ahead. Your maximum stays private.</p>
              {viewer?.myMaximum != null && (
                <p className="mb-3 flex items-center gap-1.5 rounded-lg bg-white px-3 py-2 text-xs text-indigo-950"><ShieldCheck className="h-3.5 w-3.5 text-brand" />Your private maximum: <b className="tabular">{money(viewer.myMaximum)}</b> <span className="text-muted">(only you see this)</span></p>
              )}
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const value = Number(maximum); if (value > 0) void submit(value, "max", "max"); }}>
                <div className="relative flex-1">
                  <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-muted">$</span>
                  <Input type="number" inputMode="numeric" min={auction.minimumNextBid} placeholder="Your maximum" value={maximum} onChange={(e) => setMaximum(e.target.value)} className="pl-7 tabular" />
                </div>
                <Button type="submit" variant="secondary" loading={busy === "max"} disabled={!!busy || !maximum}>{viewer?.myMaximum != null ? "Raise max" : "Set max"}</Button>
              </form>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}
