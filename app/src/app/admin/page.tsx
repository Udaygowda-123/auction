"use client";

import { Ban, CheckCircle2, FlaskConical, Gavel, Radar, Search, ShieldAlert, ShieldCheck, Undo2, UserCheck, Users, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { StatusBadge } from "@/components/auction-bits";
import { DashboardHeader, PageLoading } from "@/components/dashboard-shell";
import { Button } from "@/components/ui/button";
import { Alert, Badge, Card, EmptyState, Input, Select, Stat, Tabs } from "@/components/ui/primitives";
import { useRequireRole } from "@/context/auth-context";
import { api } from "@/lib/api";
import type { Auction, FraudAlert } from "@/lib/types";
import { cn, formatDateTime, formatTime, money } from "@/lib/utils";

type Tab = "alerts" | "auctions" | "bids" | "users" | "simulation";
interface AdminUser { id: string; name: string; email: string; role: string; accountStatus: string; flaggedSuspicious: boolean; isBot: boolean; createdAt: string }
interface InvestigatedBid { id: string; amount: number; bidType: string; status: string; seq: number; createdAt: string; cancelledReason: string | null; bidder: { id: string; name: string; email: string; label: string; accountStatus: string } }
interface Overview { liveAuctions: number; scheduledAuctions: number; endedAuctions: number; users: number; bidsLastHour: number; pendingAlerts: number }
interface SimReport { seed: number; auctions: number; bids: number; plantedSuspiciousUsers: number; detectedUsers: number; truePositives: number; falsePositives: number; falseNegatives: number; precision: number; recall: number; f1: number; alertsRaised: number; plantedBreakdown: Array<{ name: string; kind: string; caught: boolean; maxRisk: number; categories: string[] }>; falseAlarms: Array<{ name: string; maxRisk: number; reasons: string[] }>; note: string }

const CATEGORY_LABEL: Record<string, string> = { shill_bidding: "Shill bidding", rapid_bidding: "Rapid bidding", collusion: "Collusion", last_second_pattern: "Last-second pattern" };

function RiskMeter({ score }: { score: number }) {
  const tone = score >= 75 ? "bg-live" : score >= 60 ? "bg-warn" : "bg-amber-400";
  return (
    <div className="w-28">
      <div className="flex justify-between text-xs"><span className="text-muted">Risk</span><span className="font-bold tabular">{score}/100</span></div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-200"><div className={cn("h-full rounded-full", tone)} style={{ width: `${score}%` }} /></div>
    </div>
  );
}

function AdminConsole() {
  const { user, loading } = useRequireRole("admin");
  const params = useSearchParams();
  const router = useRouter();
  const tab = (params.get("tab") as Tab) || "alerts";
  const go = (value: Tab, extra = "") => router.replace(`/admin?tab=${value}${extra}`);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [alerts, setAlerts] = useState<FraudAlert[] | null>(null);
  const [alertStatus, setAlertStatus] = useState("pending");
  const [includeSim, setIncludeSim] = useState(true);
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [userQuery, setUserQuery] = useState("");
  const [auctions, setAuctions] = useState<Array<Auction & { sellerName: string }> | null>(null);
  const [investigate, setInvestigate] = useState<{ auction: Auction; bids: InvestigatedBid[]; requests: { accepted: number; rejected: number } } | null>(null);
  const [sim, setSim] = useState<SimReport | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "win" | "live"; text: string } | null>(null);
  const auctionParam = params.get("auction");

  const loadOverview = useCallback(() => api<{ stats: Overview }>("/admin/overview").then((r) => setOverview(r.stats)), []);
  const loadAlerts = useCallback(() => api<{ alerts: FraudAlert[] }>(`/admin/fraud-alerts?status=${alertStatus}&simulation=${includeSim ? "include" : "exclude"}`).then((r) => setAlerts(r.alerts)), [alertStatus, includeSim]);
  const loadUsers = useCallback(() => api<{ users: AdminUser[] }>(`/admin/users?q=${encodeURIComponent(userQuery)}`).then((r) => setUsers(r.users)), [userQuery]);
  const loadAuctions = useCallback(() => api<{ auctions: Array<Auction & { sellerName: string }> }>("/admin/auctions").then((r) => setAuctions(r.auctions)), []);
  const loadInvestigation = useCallback((id: string) => api<{ auction: Auction; bids: InvestigatedBid[]; requests: { accepted: number; rejected: number } }>(`/admin/auctions/${id}/bids`).then(setInvestigate), []);

  useEffect(() => { if (user) void loadOverview(); }, [user, loadOverview, tab]);
  useEffect(() => { if (user && tab === "alerts") void loadAlerts(); }, [user, tab, loadAlerts]);
  useEffect(() => { if (user && tab === "users") void loadUsers(); }, [user, tab, loadUsers]);
  useEffect(() => { if (user && (tab === "auctions" || tab === "bids")) void loadAuctions(); }, [user, tab, loadAuctions]);
  useEffect(() => { if (user && tab === "bids" && auctionParam) void loadInvestigation(auctionParam); }, [user, tab, auctionParam, loadInvestigation]);

  async function run(key: string, action: () => Promise<unknown>, success: string, after?: () => unknown) {
    setBusy(key); setMessage(null);
    try { await action(); setMessage({ tone: "win", text: success }); await after?.(); void loadOverview(); }
    catch (err) { setMessage({ tone: "live", text: err instanceof Error ? err.message : "Action failed" }); }
    finally { setBusy(null); }
  }

  if (loading || !user) return <PageLoading />;

  return (
    <>
      <DashboardHeader eyebrow="Admin console" title="Trust & safety" description="Review fraud alerts, investigate bids, and manage users and auctions." />
      <div className="mx-auto max-w-7xl space-y-8 px-4 py-8 sm:px-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Alerts awaiting review" value={overview?.pendingAlerts ?? "—"} icon={<ShieldAlert className="h-5 w-5" />} tone="live" />
          <Stat label="Live auctions" value={overview?.liveAuctions ?? "—"} icon={<Gavel className="h-5 w-5" />} tone="brand" hint={overview ? `${overview.scheduledAuctions} scheduled · ${overview.endedAuctions} ended` : undefined} />
          <Stat label="Bids in the last hour" value={overview?.bidsLastHour ?? "—"} icon={<Radar className="h-5 w-5" />} tone="warn" />
          <Stat label="Users" value={overview?.users ?? "—"} icon={<Users className="h-5 w-5" />} tone="win" />
        </div>
        {message && <Alert tone={message.tone}>{message.text}</Alert>}

        <Tabs value={tab} onChange={(value) => go(value)} items={[
          { value: "alerts", label: "Fraud alerts", count: overview?.pendingAlerts, icon: <ShieldAlert className="h-4 w-4" /> },
          { value: "auctions", label: "Auctions", icon: <Gavel className="h-4 w-4" /> },
          { value: "bids", label: "Bid investigation", icon: <Search className="h-4 w-4" /> },
          { value: "users", label: "Users", icon: <Users className="h-4 w-4" /> },
          { value: "simulation", label: "Fraud test", icon: <FlaskConical className="h-4 w-4" /> },
        ]} />

        {/* Fraud alerts */}
        {tab === "alerts" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <Select value={alertStatus} onChange={(e) => setAlertStatus(e.target.value)} className="w-44"><option value="pending">Awaiting review</option><option value="confirmed">Confirmed</option><option value="dismissed">Dismissed</option></Select>
              <label className="flex items-center gap-2 text-sm text-ink-soft"><input type="checkbox" checked={includeSim} onChange={(e) => setIncludeSim(e.target.checked)} className="accent-indigo-600" />Include simulated test auctions</label>
              <p className="text-xs text-muted">Alerts are advisory: a person decides. Single unusual behaviours don&apos;t trigger an alert.</p>
            </div>
            {alerts?.length === 0 && <EmptyState icon={<ShieldCheck className="h-5 w-5" />} title="Nothing to review">No alerts with this status. Run the fraud test to generate example alerts.</EmptyState>}
            {alerts?.map((alert) => (
              <Card key={alert.id} className="overflow-hidden">
                <div className="flex flex-wrap items-start justify-between gap-4 p-5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="live"><ShieldAlert className="h-3.5 w-3.5" />{CATEGORY_LABEL[alert.category] ?? alert.category}</Badge>
                      {alert.isSimulation && <Badge tone="ai"><FlaskConical className="h-3.5 w-3.5" />Simulation</Badge>}
                      {alert.user?.accountStatus === "suspended" && <Badge tone="neutral"><Ban className="h-3.5 w-3.5" />Suspended</Badge>}
                    </div>
                    <p className="mt-2 font-semibold">{alert.user?.name} <span className="font-normal text-muted">· {alert.user?.email}</span></p>
                    <p className="text-sm text-muted">in <button className="font-medium text-brand hover:underline" onClick={() => alert.auction && go("bids", `&auction=${alert.auction.id}`)}>{alert.auction?.title}</button> · detected {formatDateTime(alert.detectedAt)}</p>
                  </div>
                  <RiskMeter score={alert.riskScore} />
                </div>
                <div className="border-t border-line bg-slate-50/70 px-5 py-4">
                  <p className="mb-2 text-xs font-bold uppercase tracking-wider text-muted">Why this was flagged</p>
                  <ul className="space-y-1.5">
                    {alert.signals.map((signal) => (
                      <li key={signal.code} className="flex gap-3 text-sm">
                        <span className="mt-0.5 w-10 shrink-0 rounded bg-white px-1.5 text-center text-xs font-bold tabular text-warn ring-1 ring-amber-200">+{signal.weight}</span>
                        <span className="text-ink-soft">{signal.detail}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                {alert.reviewStatus === "pending" && (
                  <div className="flex flex-wrap gap-2 border-t border-line px-5 py-3">
                    <Button size="sm" variant="secondary" loading={busy === `d-${alert.id}`} onClick={() => run(`d-${alert.id}`, () => api(`/admin/fraud-alerts/${alert.id}`, { method: "PATCH", body: { action: "dismiss" } }), "Alert dismissed.", loadAlerts)}><CheckCircle2 className="h-4 w-4" />Dismiss (looks fine)</Button>
                    <Button size="sm" variant="secondary" loading={busy === `c-${alert.id}`} onClick={() => run(`c-${alert.id}`, () => api(`/admin/fraud-alerts/${alert.id}`, { method: "PATCH", body: { action: "confirm" } }), "Account marked as suspicious.", loadAlerts)}><ShieldAlert className="h-4 w-4" />Mark suspicious</Button>
                    <Button size="sm" variant="danger" loading={busy === `s-${alert.id}`} onClick={() => run(`s-${alert.id}`, () => api(`/admin/fraud-alerts/${alert.id}`, { method: "PATCH", body: { action: "confirm_and_suspend" } }), "Account suspended. They can no longer log in or bid.", loadAlerts)}><Ban className="h-4 w-4" />Suspend account</Button>
                    {alert.auction && <Button size="sm" variant="ghost" onClick={() => go("bids", `&auction=${alert.auction!.id}`)}><Search className="h-4 w-4" />Investigate bids</Button>}
                  </div>
                )}
              </Card>
            ))}
          </div>
        )}

        {/* Auctions */}
        {tab === "auctions" && (
          <Card className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-line bg-slate-50 text-left text-xs uppercase tracking-wider text-muted">
                <tr><th className="px-4 py-3">Auction</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Price</th><th className="px-4 py-3 text-right">Bids</th><th className="px-4 py-3">Reserve</th><th className="px-4 py-3 text-right">Actions</th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {auctions?.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3"><Link href={`/auctions/${a.id}`} className="font-semibold hover:text-brand">{a.title}</Link><p className="text-xs text-muted">by {a.sellerName} · ends {formatDateTime(a.endTime)}</p></td>
                    <td className="px-4 py-3"><StatusBadge auction={a} /></td>
                    <td className="px-4 py-3 text-right font-semibold tabular">{money(a.finalPrice ?? a.currentPrice)}</td>
                    <td className="px-4 py-3 text-right tabular">{a.bidCount}</td>
                    <td className="px-4 py-3 text-xs">{a.reservePrice != null ? <span className={a.reserveMet ? "text-win" : "text-warn"}>{money(a.reservePrice)} · {a.reserveMet ? "met" : "not met"}</span> : <span className="text-muted">none</span>}</td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-2">
                        <Button size="sm" variant="ghost" onClick={() => go("bids", `&auction=${a.id}`)}>Bids</Button>
                        <Button size="sm" variant="ghost" loading={busy === `scan-${a.id}`} onClick={() => run(`scan-${a.id}`, () => api(`/admin/auctions/${a.id}/fraud-scan`, { method: "POST" }), "Fraud scan complete. New alerts appear under Fraud alerts.")}><Radar className="h-4 w-4" />Scan</Button>
                        {(a.status === "live" || a.status === "scheduled") && <Button size="sm" variant="dangerOutline" loading={busy === `cancel-${a.id}`} onClick={() => run(`cancel-${a.id}`, () => api(`/auctions/${a.id}/cancel`, { body: { reason: "Cancelled by admin" } }), "Auction cancelled.", loadAuctions)}>Cancel</Button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}

        {/* Bid investigation */}
        {tab === "bids" && (
          <div className="space-y-4">
            <Select value={auctionParam ?? ""} onChange={(e) => go("bids", e.target.value ? `&auction=${e.target.value}` : "")} className="max-w-md">
              <option value="">Choose an auction to investigate…</option>
              {auctions?.map((a) => <option key={a.id} value={a.id}>{a.title} ({a.status}, {a.bidCount} bids)</option>)}
            </Select>
            {investigate && auctionParam && (
              <Card className="overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-5">
                  <div>
                    <p className="font-semibold">{investigate.auction.title}</p>
                    <p className="text-sm text-muted">{investigate.requests.accepted} accepted requests · {investigate.requests.rejected} rejected · real identities shown to admins only</p>
                  </div>
                  <StatusBadge auction={investigate.auction} />
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 text-left text-xs uppercase tracking-wider text-muted"><tr><th className="px-4 py-2">#</th><th className="px-4 py-2">Time</th><th className="px-4 py-2">Bidder</th><th className="px-4 py-2">Type</th><th className="px-4 py-2 text-right">Amount</th><th className="px-4 py-2">Status</th><th className="px-4 py-2 text-right">Action</th></tr></thead>
                    <tbody className="divide-y divide-line">
                      {investigate.bids.map((bid) => (
                        <tr key={bid.id} className={cn(bid.status === "cancelled" && "bg-slate-50 text-muted line-through decoration-slate-300")}>
                          <td className="px-4 py-2 tabular text-muted">{bid.seq}</td>
                          <td className="px-4 py-2 tabular">{formatTime(bid.createdAt)}</td>
                          <td className="px-4 py-2"><p className="font-medium">{bid.bidder.name}</p><p className="text-xs text-muted">{bid.bidder.label} · {bid.bidder.email}{bid.bidder.accountStatus === "suspended" ? " · suspended" : ""}</p></td>
                          <td className="px-4 py-2">{bid.bidType === "auto" ? <Badge tone="brand">auto</Badge> : <Badge>manual</Badge>}</td>
                          <td className="px-4 py-2 text-right font-semibold tabular">{money(bid.amount)}</td>
                          <td className="px-4 py-2 text-xs">{bid.status}{bid.cancelledReason ? `: ${bid.cancelledReason}` : ""}</td>
                          <td className="px-4 py-2 text-right">
                            {bid.status === "accepted" && investigate.auction.status === "live" && (
                              <Button size="sm" variant="dangerOutline" loading={busy === `bid-${bid.id}`} onClick={() => run(`bid-${bid.id}`, () => api(`/admin/bids/${bid.id}/cancel`, { body: { reason: "Cancelled by admin after review" } }), "Bidder's bids cancelled and the price recalculated.", () => loadInvestigation(auctionParam))}><Undo2 className="h-3.5 w-3.5" />Cancel</Button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="border-t border-line p-4 text-xs text-muted">Cancelling a bid removes all of that bidder&apos;s bids and their maximum in this auction, then recalculates the price and leader from the remaining bids. Only possible while the auction is live.</p>
              </Card>
            )}
          </div>
        )}

        {/* Users */}
        {tab === "users" && (
          <div className="space-y-4">
            <div className="relative max-w-md"><Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><Input placeholder="Search name or email" className="pl-10" value={userQuery} onChange={(e) => setUserQuery(e.target.value)} /></div>
            <Card className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-line bg-slate-50 text-left text-xs uppercase tracking-wider text-muted"><tr><th className="px-4 py-3">User</th><th className="px-4 py-3">Role</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Joined</th><th className="px-4 py-3 text-right">Action</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {users?.map((u) => (
                    <tr key={u.id}>
                      <td className="px-4 py-3"><p className="font-semibold">{u.name}{u.isBot && <Badge className="ml-2">bot</Badge>}</p><p className="text-xs text-muted">{u.email}</p></td>
                      <td className="px-4 py-3 capitalize">{u.role}</td>
                      <td className="px-4 py-3">
                        <div className="flex gap-1.5">
                          {u.accountStatus === "suspended" ? <Badge tone="live"><Ban className="h-3 w-3" />Suspended</Badge> : <Badge tone="win">Active</Badge>}
                          {u.flaggedSuspicious && <Badge tone="warn">Suspicious</Badge>}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-muted">{formatDateTime(u.createdAt)}</td>
                      <td className="px-4 py-3 text-right">
                        {u.role !== "admin" && (u.accountStatus === "active"
                          ? <Button size="sm" variant="dangerOutline" loading={busy === `u-${u.id}`} onClick={() => run(`u-${u.id}`, () => api(`/admin/users/${u.id}`, { method: "PATCH", body: { accountStatus: "suspended" } }), `${u.name} suspended.`, loadUsers)}><Ban className="h-3.5 w-3.5" />Suspend</Button>
                          : <Button size="sm" variant="secondary" loading={busy === `u-${u.id}`} onClick={() => run(`u-${u.id}`, () => api(`/admin/users/${u.id}`, { method: "PATCH", body: { accountStatus: "active" } }), `${u.name} reactivated.`, loadUsers)}><UserCheck className="h-3.5 w-3.5" />Reactivate</Button>)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>
        )}

        {/* Fraud simulation */}
        {tab === "simulation" && (
          <div className="space-y-6">
            <Card className="flex flex-wrap items-center justify-between gap-4 p-6">
              <div className="max-w-2xl">
                <p className="font-semibold">Fraud detection test</p>
                <p className="mt-1 text-sm text-muted">Generates 40 simulated auctions with 40 normal bidders and 8 planted fraudsters (shill bidders, rapid-fire bots and a colluding pair), plays every bid through the real bid engine, runs the production fraud scanner, and compares what it caught. Same as <code className="rounded bg-slate-100 px-1">npm run fraud-test</code>.</p>
              </div>
              <Button variant="ai" size="lg" loading={busy === "sim"} onClick={() => run("sim", async () => setSim((await api<{ report: SimReport }>("/dev/fraud-simulation", { body: { seed: 42 } })).report), "Fraud test finished.")}><FlaskConical className="h-4 w-4" />Run fraud test</Button>
            </Card>
            {sim && (
              <>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <Stat label="Planted fraudsters caught" value={`${sim.truePositives} / ${sim.plantedSuspiciousUsers}`} tone="win" icon={<CheckCircle2 className="h-5 w-5" />} hint={`Recall ${(sim.recall * 100).toFixed(0)}%`} />
                  <Stat label="False alarms" value={sim.falsePositives} tone={sim.falsePositives ? "warn" : "win"} icon={<XCircle className="h-5 w-5" />} hint={`Precision ${(sim.precision * 100).toFixed(0)}%`} />
                  <Stat label="Missed" value={sim.falseNegatives} tone={sim.falseNegatives ? "live" : "win"} icon={<ShieldAlert className="h-5 w-5" />} />
                  <Stat label="Data" value={`${sim.auctions} auctions`} tone="brand" icon={<Gavel className="h-5 w-5" />} hint={`${sim.bids} bids · ${sim.alertsRaised} alerts · seed ${sim.seed}`} />
                </div>
                <div className="grid gap-6 lg:grid-cols-2">
                  <Card className="p-5">
                    <p className="mb-3 font-semibold">Planted fraudsters</p>
                    <ul className="space-y-2 text-sm">{sim.plantedBreakdown.map((p) => (
                      <li key={p.name} className="flex items-center justify-between gap-3">
                        <span>{p.name}</span>
                        {p.caught ? <Badge tone="win"><CheckCircle2 className="h-3.5 w-3.5" />Caught · risk {p.maxRisk}</Badge> : <Badge tone="live"><XCircle className="h-3.5 w-3.5" />Missed</Badge>}
                      </li>
                    ))}</ul>
                  </Card>
                  <Card className="p-5">
                    <p className="mb-3 font-semibold">False alarms (honest bidders flagged)</p>
                    {sim.falseAlarms.length === 0 ? <p className="text-sm text-muted">None.</p> : (
                      <ul className="space-y-2 text-sm">{sim.falseAlarms.map((f) => <li key={f.name} className="flex justify-between gap-3"><span>{f.name}</span><span className="text-xs text-muted">risk {f.maxRisk} · {f.reasons.join(", ")}</span></li>)}</ul>
                    )}
                  </Card>
                </div>
                <p className="text-xs text-muted">{sim.note}</p>
              </>
            )}
          </div>
        )}
      </div>
    </>
  );
}

export default function AdminPage() {
  return <Suspense><AdminConsole /></Suspense>;
}
