"use client";

import { CalendarClock, Radio, Search, Trophy } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { AuctionCard, AuctionCardSkeleton } from "@/components/auction-card";
import { EmptyState, Input, LiveDot, Tabs } from "@/components/ui/primitives";
import { useAuctions } from "@/hooks/use-auctions";
import { useWatchlist } from "@/hooks/use-watchlist";
import { cn } from "@/lib/utils";

type StatusTab = "live" | "scheduled" | "ended";
const CATEGORIES = ["All", "Watches", "Cameras", "Electronics", "Furniture", "Art", "Jewelry", "Collectibles", "Fashion", "Musical Instruments", "Books", "Other"];
const HEADINGS: Record<StatusTab, { title: string; text: string }> = {
  live: { title: "Live auctions", text: "Bidding is open. Join a room to bid in real time." },
  scheduled: { title: "Upcoming auctions", text: "These open soon. Add them to your watchlist." },
  ended: { title: "Recent results", text: "Closed auctions and their final prices." },
};

function Marketplace() {
  const params = useSearchParams();
  const router = useRouter();
  const status = (["live", "scheduled", "ended"].includes(params.get("status") ?? "") ? params.get("status") : "live") as StatusTab;
  const [category, setCategory] = useState("All");
  const [search, setSearch] = useState("");
  const query = useMemo(() => {
    const q = new URLSearchParams({ status, limit: "60" });
    if (category !== "All") q.set("category", category);
    if (search.trim()) q.set("q", search.trim());
    return q.toString();
  }, [status, category, search]);
  const { auctions, error } = useAuctions(query);
  const { ids, toggle } = useWatchlist();

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-3 text-3xl font-extrabold tracking-tight">
            {status === "live" && <LiveDot className="text-live" />}{HEADINGS[status].title}
          </h1>
          <p className="mt-1 text-muted">{HEADINGS[status].text}</p>
        </div>
        <Tabs
          value={status}
          onChange={(value) => router.replace(`/auctions?status=${value}`)}
          items={[
            { value: "live", label: "Live", icon: <Radio className="h-4 w-4" /> },
            { value: "scheduled", label: "Upcoming", icon: <CalendarClock className="h-4 w-4" /> },
            { value: "ended", label: "Results", icon: <Trophy className="h-4 w-4" /> },
          ]}
        />
      </div>

      <div className="mb-8 space-y-4">
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by title…" className="pl-10" />
        </div>
        <div className="flex flex-wrap gap-2">
          {CATEGORIES.map((item) => (
            <button key={item} onClick={() => setCategory(item)} className={cn("rounded-full border px-3.5 py-1.5 text-sm font-medium transition", category === item ? "border-ink bg-ink text-white" : "border-line bg-white text-ink-soft hover:border-slate-400")}>
              {item}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="mb-6 rounded-xl bg-live-soft p-4 text-sm text-live">{error}</p>}
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {auctions === null
          ? Array.from({ length: 8 }, (_, i) => <AuctionCardSkeleton key={i} />)
          : auctions.map((auction) => <AuctionCard key={auction.id} auction={auction} watched={ids.has(auction.id)} onToggleWatch={() => toggle(auction.id)} />)}
      </div>
      {auctions?.length === 0 && (
        <EmptyState icon={<Search className="h-5 w-5" />} title="No auctions match">
          Try another category or tab. Sellers can create a 2-minute demo auction from their dashboard.
        </EmptyState>
      )}
    </div>
  );
}

export default function AuctionsPage() {
  return <Suspense><Marketplace /></Suspense>;
}
