"use client";

import { ArrowLeft, Heart, Sparkles, Users, Wifi, WifiOff } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { AiBadge, ItemImage } from "@/components/auction-bits";
import { BidPanel } from "@/components/room/bid-panel";
import { ClockDebug } from "@/components/room/clock-debug";
import { AuctioneerFeed, BidHistory, HowBiddingWorks } from "@/components/room/room-feeds";
import { Button } from "@/components/ui/button";
import { Card, EmptyState, Skeleton } from "@/components/ui/primitives";
import { useAuctionRoom } from "@/hooks/use-auction-room";
import { useWatchlist } from "@/hooks/use-watchlist";
import { cn, formatDateTime, money } from "@/lib/utils";

export default function AuctionRoomPage() {
  const { id } = useParams<{ id: string }>();
  const room = useAuctionRoom(id);
  const { ids, toggle } = useWatchlist();
  const [imageIndex, setImageIndex] = useState(0);
  const { auction, viewer } = room;

  if (room.error) {
    return <div className="mx-auto max-w-3xl px-4 py-20"><EmptyState icon={<Users className="h-5 w-5" />} title="Auction unavailable" action={<Link href="/auctions" className="font-semibold text-brand">Back to auctions</Link>}>{room.error}</EmptyState></div>;
  }
  if (!auction) {
    return (
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:px-6 lg:grid-cols-[1fr_420px]">
        <Skeleton className="aspect-[4/3] w-full" />
        <Skeleton className="h-[32rem] w-full" />
      </div>
    );
  }

  const watched = ids.has(auction.id);
  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Link href="/auctions" className="flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink"><ArrowLeft className="h-4 w-4" />All auctions</Link>
        <span className={cn("flex items-center gap-1.5 text-xs font-semibold", room.connected ? "text-win" : "text-warn")}>
          {room.connected ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
          {room.connected ? "Live connection" : "Reconnecting…"}
        </span>
      </div>

      <div className="grid gap-8 lg:grid-cols-[1fr_420px]">
        {/* Left: item */}
        <div className="min-w-0 space-y-6">
          <div>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-brand">{auction.category}</span>
              {auction.aiGenerated && <AiBadge />}
            </div>
            <div className="flex items-start justify-between gap-4">
              <h1 className="text-2xl font-extrabold leading-tight tracking-tight sm:text-3xl">{auction.title}</h1>
              <Button variant="secondary" size="sm" onClick={() => toggle(auction.id)} className={cn(watched && "text-live")}>
                <Heart className={cn("h-4 w-4", watched && "fill-current")} />{watched ? "Watching" : "Watch"}
              </Button>
            </div>
          </div>

          <Card className="overflow-hidden">
            <div className="aspect-[4/3] bg-slate-100"><ItemImage src={auction.images[imageIndex]} alt={auction.title} category={auction.category} /></div>
            {auction.images.length > 1 && (
              <div className="flex gap-2 border-t border-line p-3">
                {auction.images.map((src, index) => (
                  <button key={src.slice(-40) + index} onClick={() => setImageIndex(index)} className={cn("h-16 w-20 overflow-hidden rounded-lg border-2", index === imageIndex ? "border-brand" : "border-transparent opacity-70 hover:opacity-100")}>
                    <img src={src} alt="" className="h-full w-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </Card>

          {/* Mobile: bid panel right after the photo */}
          <div className="space-y-6 lg:hidden">
            <BidPanel auction={auction} viewer={viewer} isLeading={room.isLeading} notice={room.notice} onBid={room.placeBid} />
            <AuctioneerFeed lines={room.lines} />
          </div>

          <Card className="p-6">
            <h2 className="mb-3 text-lg font-bold">About this item</h2>
            <p className="whitespace-pre-line leading-relaxed text-ink-soft">{auction.description}</p>
            {auction.aiGenerated && <p className="mt-4 flex items-center gap-1.5 text-xs text-ai"><Sparkles className="h-3.5 w-3.5" />Drafted with AI from the seller&apos;s photos and reviewed by the seller.</p>}
            <dl className="mt-6 grid grid-cols-2 gap-4 border-t border-line pt-5 text-sm sm:grid-cols-4">
              <div><dt className="text-muted">Condition</dt><dd className="mt-0.5 font-semibold capitalize">{auction.condition?.split(/[-–]/)[0]?.trim() || "Not stated"}</dd></div>
              <div><dt className="text-muted">Starting bid</dt><dd className="mt-0.5 font-semibold tabular">{money(auction.startingPrice)}</dd></div>
              <div><dt className="text-muted">Started</dt><dd className="mt-0.5 font-semibold">{formatDateTime(auction.startTime)}</dd></div>
              <div><dt className="text-muted">Scheduled end</dt><dd className="mt-0.5 font-semibold">{formatDateTime(auction.endTime)}</dd></div>
            </dl>
          </Card>

          <HowBiddingWorks extensionSeconds={auction.extensionSeconds} windowSeconds={auction.extensionWindowSeconds} />
          <ClockDebug auction={auction} />
        </div>

        {/* Right: live panel */}
        <div className="hidden space-y-6 lg:block">
          <div className="space-y-6">
            <BidPanel auction={auction} viewer={viewer} isLeading={room.isLeading} notice={room.notice} onBid={room.placeBid} />
            <AuctioneerFeed lines={room.lines} />
            <BidHistory bids={room.bids} myLabel={viewer?.bidderLabel} freshBidId={room.freshBidId} />
          </div>
        </div>
        <div className="lg:hidden"><BidHistory bids={room.bids} myLabel={viewer?.bidderLabel} freshBidId={room.freshBidId} /></div>
      </div>
    </div>
  );
}
