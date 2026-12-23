"use client";

import { CheckCircle2, ChevronDown, CircleDollarSign, Eye, Gavel, ListChecks, Lock, Plus, Radio, RefreshCcw, Sparkles, Timer, XCircle, Zap } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { Countdown, ItemImage, StatusBadge } from "@/components/auction-bits";
import { DashboardHeader, PageLoading } from "@/components/dashboard-shell";
import { Button, ButtonLink } from "@/components/ui/button";
import { Alert, Badge, Card, EmptyState, Stat, Tabs } from "@/components/ui/primitives";
import { useRequireRole } from "@/context/auth-context";
import { api } from "@/lib/api";
import type { Auction } from "@/lib/types";
import { formatDateTime, money } from "@/lib/utils";

type SellerAuction = Auction & { reservePrice: number | null; payout: { gross: number; fee: number; net: number } | null; hasPendingOffer: boolean };
type Filter = "all" | "live" | "scheduled" | "ended";
interface Settlement { settlementStatus: string; timeline: Array<{ step: string; detail: string; at: string }>; payments: Array<{ kind: string; amount: number; status: string; provider: string; failureReason: string | null }> }

const SETTLEMENT: Record<string, { tone: "win" | "live" | "warn" | "soon" | "neutral" | "brand"; label: string }> = {
  pending: { tone: "soon", label: "Collecting payment" },
  processing: { tone: "soon", label: "Charging buyer" },
  offered: { tone: "brand", label: "Offered to next bidder" },
  paid: { tone: "win", label: "Paid" },
  failed: { tone: "live", label: "Payment failed" },
};

function SettlementTimeline({ auctionId }: { auctionId: string }) {
  const [data, setData] = useState<Settlement | null>(null);
  useEffect(() => { api<Settlement>(`/payments/auctions/${auctionId}/settlement`).then(setData).catch(() => undefined); }, [auctionId]);
  if (!data) return <p className="text-sm text-muted">Loading…</p>;
  if (!data.timeline.length) return <p className="text-sm text-muted">No settlement activity yet.</p>;
  return (
    <ol className="space-y-3 border-l-2 border-line pl-4">
      {data.timeline.map((entry, index) => (
        <li key={index} className="relative text-sm">
          <span className="absolute -left-[1.4rem] top-1.5 h-2.5 w-2.5 rounded-full bg-brand" />
          <p className="font-semibold capitalize">{entry.step.replace(/_/g, " ")} <span className="font-normal text-muted">· {formatDateTime(entry.at)}</span></p>
          <p className="text-muted">{entry.detail}</p>
        </li>
      ))}
    </ol>
  );
}

function SellerDashboard() {
  const { user, loading } = useRequireRole("seller");
  const params = useSearchParams();
  const [items, setItems] = useState<SellerAuction[] | null>(null);
  const [fee, setFee] = useState(10);
  const [filter, setFilter] = useState<Filter>("all");
  const [expanded, setExpanded] = useState<string | null>(params.get("relist"));
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "win" | "live"; text: string } | null>(null);

  const load = useCallback(async () => {
    const result = await api<{ items: SellerAuction[]; platformFeePercent: number }>("/me/selling");
    setItems(result.items); setFee(result.platformFeePercent);
  }, []);
  useEffect(() => {
    if (!user) return;
    void load();
    const timer = window.setInterval(() => { void load(); }, 5_000);
    return () => window.clearInterval(timer);
  }, [user, load]);

  async function run(key: string, action: () => Promise<unknown>, success: string) {
    setBusy(key); setMessage(null);
    try { await action(); setMessage({ tone: "win", text: success }); await load(); }
    catch (err) { setMessage({ tone: "live", text: err instanceof Error ? err.message : "Action failed" }); }
    finally { setBusy(null); }
  }

  if (loading || !user) return <PageLoading />;
  const list = items ?? [];
  const shown = filter === "all" ? list : list.filter((a) => a.status === filter || (filter === "ended" && a.status === "cancelled"));
  const revenue = list.reduce((sum, a) => sum + (a.payout?.net ?? 0), 0);

  return (
    <>
      <DashboardHeader eyebrow="Seller dashboard" title="Your auctions" description="Create listings with AI, watch bids live and track payouts."
        action={<div className="flex flex-wrap gap-2">
          <Button variant="secondary" loading={busy === "demo"} onClick={() => run("demo", () => api("/dev/demo-auction", { body: { durationSeconds: 120, withReserve: true } }), "Demo auction created: live now for 2 minutes.")}><Zap className="h-4 w-4" />Quick 2-min demo auction</Button>
          <ButtonLink href="/dashboard/seller/new" variant="ai"><Sparkles className="h-4 w-4" />New listing with AI</ButtonLink>
        </div>} />
      <div className="mx-auto max-w-7xl space-y-8 px-4 py-8 sm:px-6">
        {message && <Alert tone={message.tone}>{message.text}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Live now" value={list.filter((a) => a.status === "live").length} icon={<Radio className="h-5 w-5" />} tone="live" />
          <Stat label="Scheduled" value={list.filter((a) => a.status === "scheduled").length} icon={<Timer className="h-5 w-5" />} tone="brand" />
          <Stat label="Sold" value={list.filter((a) => a.resultStatus === "sold").length} icon={<CheckCircle2 className="h-5 w-5" />} tone="win" />
          <Stat label="Net payouts" value={money(revenue)} icon={<CircleDollarSign className="h-5 w-5" />} tone="warn" hint={`After ${fee}% platform fee`} />
        </div>

        <Tabs value={filter} onChange={setFilter} items={[
          { value: "all", label: "All", count: list.length },
          { value: "live", label: "Live", count: list.filter((a) => a.status === "live").length },
          { value: "scheduled", label: "Scheduled", count: list.filter((a) => a.status === "scheduled").length },
          { value: "ended", label: "Ended", count: list.filter((a) => a.status === "ended" || a.status === "cancelled").length },
        ]} />

        {items && shown.length === 0 ? (
          <EmptyState icon={<ListChecks className="h-5 w-5" />} title="Nothing here yet" action={<ButtonLink href="/dashboard/seller/new" variant="ai"><Plus className="h-4 w-4" />Create a listing</ButtonLink>}>
            Upload a photo and let AI draft the listing, or start a quick demo auction.
          </EmptyState>
        ) : (
          <Card className="divide-y divide-line overflow-hidden">
            {shown.map((auction) => {
              const open = expanded === auction.id;
              const canRelist = auction.status === "ended" && (auction.resultStatus === "unsold" || auction.settlementStatus === "failed");
              const settlement = SETTLEMENT[auction.settlementStatus];
              return (
                <div key={auction.id}>
                  <div className="flex flex-wrap items-center gap-4 p-4">
                    <div className="h-16 w-20 shrink-0 overflow-hidden rounded-lg bg-slate-100"><ItemImage src={auction.images[0]} alt={auction.title} category={auction.category} /></div>
                    <div className="min-w-[12rem] flex-1">
                      <Link href={`/auctions/${auction.id}`} className="line-clamp-1 font-semibold hover:text-brand">{auction.title}</Link>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <StatusBadge auction={auction} />
                        {auction.reservePrice != null
                          ? <Badge tone={auction.reserveMet ? "win" : "warn"}><Lock className="h-3 w-3" />Reserve {money(auction.reservePrice)} · {auction.reserveMet ? "met" : "not met"}</Badge>
                          : <Badge>No reserve</Badge>}
                        {settlement && auction.resultStatus === "sold" && <Badge tone={settlement.tone}>{settlement.label}</Badge>}
                        {auction.aiGenerated && <Badge tone="ai"><Sparkles className="h-3 w-3" />AI</Badge>}
                      </div>
                    </div>
                    <div className="w-28 text-right">
                      <p className="text-xs text-muted">{auction.status === "ended" ? "Final" : "Current"} · {auction.bidCount} bids</p>
                      <p className="text-lg font-bold tabular">{money(auction.finalPrice ?? auction.currentPrice)}</p>
                      {(auction.status === "live" || auction.status === "scheduled") && <Countdown auction={auction} compact className="text-xs" />}
                    </div>
                    <div className="flex items-center gap-2">
                      {auction.status === "live" && <ButtonLink href={`/auctions/${auction.id}`} size="sm" variant="danger"><Eye className="h-4 w-4" />Watch live</ButtonLink>}
                      {(auction.status === "scheduled" || (auction.status === "live" && auction.bidCount === 0)) && (
                        <Button size="sm" variant="dangerOutline" loading={busy === `cancel-${auction.id}`} onClick={() => run(`cancel-${auction.id}`, () => api(`/auctions/${auction.id}/cancel`, { body: { reason: "Cancelled by seller" } }), "Auction cancelled.")}><XCircle className="h-4 w-4" />Cancel</Button>
                      )}
                      {canRelist && <Button size="sm" variant="secondary" loading={busy === `relist-${auction.id}`} onClick={() => run(`relist-${auction.id}`, () => api(`/auctions/${auction.id}/relist`, { body: { durationSeconds: 120 } }), "Relisted as a new live auction.")}><RefreshCcw className="h-4 w-4" />Relist</Button>}
                      {auction.status === "ended" && <Button size="icon" variant="ghost" aria-label="Details" onClick={() => setExpanded(open ? null : auction.id)}><ChevronDown className={`h-4 w-4 transition ${open ? "rotate-180" : ""}`} /></Button>}
                    </div>
                  </div>
                  {open && (
                    <div className="grid gap-6 border-t border-line bg-slate-50/60 p-5 md:grid-cols-2">
                      <div>
                        <p className="mb-3 text-sm font-semibold">Settlement timeline</p>
                        <SettlementTimeline auctionId={auction.id} />
                      </div>
                      <div className="space-y-3">
                        {auction.payout && (
                          <div className="rounded-xl border border-emerald-200 bg-win-soft p-4 text-sm">
                            <p className="font-semibold text-emerald-950">Payout summary</p>
                            <div className="mt-2 space-y-1 tabular text-emerald-900">
                              <p className="flex justify-between"><span>Sale price</span><span>{money(auction.payout.gross)}</span></p>
                              <p className="flex justify-between"><span>Platform fee ({fee}%)</span><span>−{money(auction.payout.fee)}</span></p>
                              <p className="flex justify-between border-t border-emerald-200 pt-1 font-bold"><span>You receive</span><span>{money(auction.payout.net)}</span></p>
                            </div>
                          </div>
                        )}
                        {canRelist && <Alert tone="warn" icon={<Gavel className="h-5 w-5" />} title="Relisting tip">{auction.bidCount ? "Bids came in below your reserve. Consider a lower reserve or starting price when relisting." : "No bids. A lower starting price usually attracts the first bid."} A relist suggestion was also emailed to you.</Alert>}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </Card>
        )}
      </div>
    </>
  );
}

export default function SellerDashboardPage() {
  return <Suspense><SellerDashboard /></Suspense>;
}
