"use client";

import { CalendarClock, CheckCircle2, CircleSlash, Clock, Flame, Lock, ShieldCheck, Sparkles, Trophy } from "lucide-react";
import { useServerNow } from "@/hooks/use-server-clock";
import type { Auction } from "@/lib/types";
import { cn, formatDuration } from "@/lib/utils";
import { Badge, LiveDot } from "./ui/primitives";

/** Single source of truth for how an auction's state is shown (colour = meaning). */
export function StatusBadge({ auction, now, className }: { auction: Pick<Auction, "status" | "resultStatus" | "endTime" | "startTime">; now?: number; className?: string }) {
  if (auction.status === "live") {
    const endingSoon = now != null && new Date(auction.endTime).getTime() - now < 60_000;
    return <Badge tone="solidLive" className={className}><LiveDot />{endingSoon ? "Ending soon" : "Live"}</Badge>;
  }
  if (auction.status === "scheduled") return <Badge tone="soon" className={className}><CalendarClock className="h-3.5 w-3.5" />Upcoming</Badge>;
  if (auction.status === "cancelled") return <Badge tone="neutral" className={className}><CircleSlash className="h-3.5 w-3.5" />Cancelled</Badge>;
  if (auction.resultStatus === "sold") return <Badge tone="win" className={className}><Trophy className="h-3.5 w-3.5" />Sold</Badge>;
  return <Badge tone="warn" className={className}><CircleSlash className="h-3.5 w-3.5" />Unsold</Badge>;
}

export function ReserveBadge({ auction }: { auction: Pick<Auction, "hasReserve" | "reserveMet"> }) {
  if (!auction.hasReserve) return <Badge tone="neutral"><ShieldCheck className="h-3.5 w-3.5" />No reserve</Badge>;
  return auction.reserveMet
    ? <Badge tone="win"><CheckCircle2 className="h-3.5 w-3.5" />Reserve met</Badge>
    : <Badge tone="warn"><Lock className="h-3.5 w-3.5" />Reserve not met</Badge>;
}

export function AiBadge() {
  return <Badge tone="ai"><Sparkles className="h-3.5 w-3.5" />AI listing</Badge>;
}

export function HotBadge() {
  return <Badge tone="live"><Flame className="h-3.5 w-3.5" />Hot</Badge>;
}

/** Countdown driven by the server-synchronised clock (never the raw device clock). */
export function Countdown({ auction, className, compact = false }: { auction: Pick<Auction, "status" | "startTime" | "endTime">; className?: string; compact?: boolean }) {
  const { now } = useServerNow(compact ? 1000 : 250);
  const target = auction.status === "scheduled" ? new Date(auction.startTime).getTime() : new Date(auction.endTime).getTime();
  const remaining = target - now;
  if (auction.status === "ended" || auction.status === "cancelled") {
    return <span className={cn("inline-flex items-center gap-1.5 text-muted", className)}><Clock className="h-4 w-4" />Ended</span>;
  }
  const urgent = auction.status === "live" && remaining < 30_000;
  return (
    <span className={cn("inline-flex items-center gap-1.5 tabular font-semibold", urgent ? "text-live" : auction.status === "scheduled" ? "text-soon" : "text-ink", className)}>
      <Clock className="h-4 w-4" />
      {auction.status === "scheduled" ? (compact ? "Starts in " : "Starts in ") : ""}
      {remaining > 0 ? formatDuration(remaining) : auction.status === "live" ? "Closing…" : "Starting…"}
    </span>
  );
}

export function ItemImage({ src, alt, className, category }: { src?: string; alt: string; className?: string; category?: string }) {
  if (src) return <img src={src} alt={alt} className={cn("h-full w-full object-cover", className)} loading="lazy" />;
  return (
    <div className={cn("flex h-full w-full items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200 text-sm font-semibold text-slate-400", className)}>
      {category ?? "No photo"}
    </div>
  );
}
