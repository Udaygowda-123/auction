"use client";

import { Bot, ChevronDown, History, Mic, Sparkles, Zap } from "lucide-react";
import { useState } from "react";
import type { AuctioneerLine, PublicBid } from "@/lib/types";
import { INCREMENT_TIERS } from "@/lib/rules";
import { cn, formatTime, money } from "@/lib/utils";
import { Badge, Card } from "../ui/primitives";

export function AuctioneerFeed({ lines }: { lines: AuctioneerLine[] }) {
  const [latest, ...older] = lines;
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between border-b border-line bg-gradient-to-r from-violet-600 to-indigo-600 px-5 py-3 text-white">
        <div className="flex items-center gap-2"><Mic className="h-4 w-4" /><p className="font-semibold">AI Auctioneer</p></div>
        <span className="text-xs text-violet-100">Announces verified events only</span>
      </div>
      <div className="p-5">
        {latest ? (
          <div key={latest.id} className="animate-slide-in rounded-xl bg-ai-soft p-4">
            <p className="text-lg font-semibold leading-snug text-violet-950">“{latest.text}”</p>
            <div className="mt-2 flex items-center gap-2 text-xs text-violet-700">
              {latest.source === "gemini" ? <><Sparkles className="h-3.5 w-3.5" />Phrased by Gemini · verified</> : <><Bot className="h-3.5 w-3.5" />Standard announcement</>}
              <span className="text-violet-400">·</span>{formatTime(latest.createdAt)}
            </div>
          </div>
        ) : (
          <p className="rounded-xl bg-slate-50 p-4 text-sm text-muted">The auctioneer will call out new high bids, “going once”, “going twice” and the result.</p>
        )}
        {older.length > 0 && (
          <ul className="mt-3 max-h-40 space-y-2 overflow-y-auto pr-1">
            {older.slice(0, 8).map((line) => (
              <li key={line.id} className="flex gap-3 text-sm text-ink-soft">
                <span className="shrink-0 tabular text-xs text-muted">{formatTime(line.createdAt)}</span>
                <span>{line.text}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

export function BidHistory({ bids, myLabel, freshBidId }: { bids: PublicBid[]; myLabel?: string; freshBidId: string | null }) {
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between border-b border-line px-5 py-3">
        <div className="flex items-center gap-2"><History className="h-4 w-4 text-muted" /><p className="font-semibold">Bid history</p></div>
        <span className="text-xs text-muted">{bids.length} shown · newest first</span>
      </div>
      {bids.length === 0 ? (
        <p className="p-5 text-sm text-muted">No bids yet. Be the first!</p>
      ) : (
        <ul className="max-h-[22rem] divide-y divide-line overflow-y-auto">
          {bids.map((bid, index) => {
            const mine = bid.bidderLabel === myLabel;
            return (
              <li key={bid.id} className={cn("flex items-center justify-between px-5 py-3", bid.id === freshBidId && "animate-flash")}>
                <div className="flex items-center gap-3">
                  <div className={cn("flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold", mine ? "bg-win-soft text-win" : "bg-slate-100 text-ink-soft")}>{mine ? "You" : bid.bidderLabel.slice(-2)}</div>
                  <div>
                    <p className="text-sm font-semibold">{mine ? "You" : bid.bidderLabel}{index === 0 && <Badge tone="win" className="ml-2 py-0.5">Leading</Badge>}</p>
                    <p className="flex items-center gap-1 text-xs text-muted">
                      {bid.bidType === "auto" ? <><Zap className="h-3 w-3 text-brand" />Automatic bid</> : "Bid"} · {formatTime(bid.createdAt)}
                    </p>
                  </div>
                </div>
                <p className={cn("font-bold tabular", index === 0 ? "text-ink" : "text-muted")}>{money(bid.amount)}</p>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

export function HowBiddingWorks({ extensionSeconds, windowSeconds }: { extensionSeconds: number; windowSeconds: number }) {
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <button onClick={() => setOpen(!open)} className="flex w-full items-center justify-between px-5 py-4 text-left">
        <span className="font-semibold">How bidding works</span>
        <ChevronDown className={cn("h-5 w-5 text-muted transition", open && "rotate-180")} />
      </button>
      {open && (
        <div className="space-y-4 border-t border-line px-5 py-4 text-sm leading-relaxed text-ink-soft">
          <div><p className="font-semibold text-ink">Bid increments</p>
            <p className="mb-2">Each new bid must beat the current price by at least the increment for that price range:</p>
            <table className="w-full text-xs">
              <tbody>{INCREMENT_TIERS.map((tier) => (
                <tr key={tier.from} className="border-b border-line last:border-0"><td className="py-1.5">{money(tier.from)}{tier.to ? ` – ${money(tier.to)}` : " and up"}</td><td className="py-1.5 text-right font-semibold">+{money(tier.increment)}</td></tr>
              ))}</tbody>
            </table>
          </div>
          <div><p className="font-semibold text-ink">Automatic (maximum) bidding</p><p>Tell us your limit. If someone outbids you, the system raises your bid by the smallest step needed, up to your limit. If two people set the same maximum, the one who set it first wins.</p></div>
          <div><p className="font-semibold text-ink">Anti-sniping</p><p>A bid in the last {windowSeconds} seconds adds {extensionSeconds} seconds to the clock (up to a limit), so nobody wins by bidding at the last instant.</p></div>
          <div><p className="font-semibold text-ink">Reserve price</p><p>Some sellers set a secret minimum. You can see whether it has been met, but not the amount. If it isn&apos;t met, the item doesn&apos;t sell.</p></div>
          <div><p className="font-semibold text-ink">Fair timing</p><p>The countdown uses the server&apos;s clock, and the server decides the order of bids and the winner.</p></div>
        </div>
      )}
    </Card>
  );
}
