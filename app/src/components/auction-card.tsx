"use client";

import { Gavel, Heart } from "lucide-react";
import Link from "next/link";
import type { Auction } from "@/lib/types";
import { cn, money } from "@/lib/utils";
import { AiBadge, Countdown, ItemImage, StatusBadge } from "./auction-bits";
import { Badge } from "./ui/primitives";

export function AuctionCard({ auction, watched, onToggleWatch }: { auction: Auction; watched?: boolean; onToggleWatch?: () => void }) {
  const ended = auction.status === "ended" || auction.status === "cancelled";
  const priceLabel = auction.status === "scheduled" ? "Starting bid" : ended ? (auction.resultStatus === "sold" ? "Sold for" : "Final bid") : auction.bidCount ? "Current bid" : "Starting bid";
  return (
    <article className="group relative flex flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-card transition hover:-translate-y-0.5 hover:shadow-lift">
      <Link href={`/auctions/${auction.id}`} className="relative block aspect-[4/3] overflow-hidden bg-slate-100">
        <ItemImage src={auction.images[0]} alt={auction.title} category={auction.category} className="transition duration-500 group-hover:scale-105" />
        <div className="absolute left-3 top-3 flex gap-1.5"><StatusBadge auction={auction} /></div>
        {auction.isLeading && !ended && <Badge tone="win" className="absolute bottom-3 left-3 shadow">You&apos;re winning</Badge>}
      </Link>
      {onToggleWatch && (
        <button
          onClick={onToggleWatch}
          aria-label={watched ? "Remove from watchlist" : "Add to watchlist"}
          className={cn("absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-white/90 shadow backdrop-blur transition hover:scale-110", watched ? "text-live" : "text-slate-500")}
        >
          <Heart className={cn("h-4 w-4", watched && "fill-current")} />
        </button>
      )}
      <div className="flex flex-1 flex-col p-4">
        <div className="mb-1.5 flex items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted">{auction.category}</span>
          {auction.aiGenerated && <AiBadge />}
        </div>
        <Link href={`/auctions/${auction.id}`} className="line-clamp-2 font-semibold leading-snug text-ink hover:text-brand">{auction.title}</Link>
        <div className="mt-auto flex items-end justify-between gap-3 pt-4">
          <div>
            <p className="text-xs text-muted">{priceLabel}</p>
            <p className="text-xl font-bold tabular text-ink">{money(ended && auction.finalPrice ? auction.finalPrice : auction.currentPrice)}</p>
          </div>
          <div className="text-right text-sm">
            <Countdown auction={auction} compact />
            <p className="mt-0.5 flex items-center justify-end gap-1 text-xs text-muted"><Gavel className="h-3 w-3" />{auction.bidCount} bids</p>
          </div>
        </div>
      </div>
    </article>
  );
}

export function AuctionCardSkeleton() {
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-white">
      <div className="aspect-[4/3] animate-pulse bg-slate-200/70" />
      <div className="space-y-3 p-4"><div className="h-3 w-20 animate-pulse rounded bg-slate-200" /><div className="h-4 w-3/4 animate-pulse rounded bg-slate-200" /><div className="h-6 w-24 animate-pulse rounded bg-slate-200" /></div>
    </div>
  );
}
