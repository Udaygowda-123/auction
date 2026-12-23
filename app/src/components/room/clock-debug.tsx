"use client";

import { Clock4, Wrench } from "lucide-react";
import { useState } from "react";
import { useServerNow } from "@/hooks/use-server-clock";
import { setDevClockSkew } from "@/lib/clock";
import type { Auction } from "@/lib/types";
import { cn, formatDuration } from "@/lib/utils";
import { Card } from "../ui/primitives";

/**
 * Developer check for the "countdown matches even when device clocks are wrong" requirement.
 * Shift this browser's clock by ±2 minutes and compare a naive countdown (device clock) with
 * the real one (server-synchronised). The synced value doesn't move.
 */
export function ClockDebug({ auction }: { auction: Auction }) {
  const [open, setOpen] = useState(false);
  const clock = useServerNow(250);
  const end = new Date(auction.endTime).getTime();
  const synced = end - clock.now;
  const naive = end - clock.deviceNow;
  const options = [{ label: "−2 min", value: -120_000 }, { label: "Correct", value: 0 }, { label: "+2 min", value: 120_000 }];
  const fmt = (ms: number) => (ms < 0 ? `-${formatDuration(-ms)}` : formatDuration(ms));

  return (
    <Card className="border-dashed">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center justify-between px-5 py-3 text-left text-sm">
        <span className="flex items-center gap-2 font-semibold text-ink-soft"><Wrench className="h-4 w-4" />Developer: clock check</span>
        {clock.skew !== 0 && <span className="rounded-full bg-warn-soft px-2 py-0.5 text-xs font-semibold text-warn">Device clock shifted {clock.skew > 0 ? "+" : "−"}{Math.abs(clock.skew) / 60000} min</span>}
      </button>
      {open && (
        <div className="space-y-4 border-t border-line px-5 py-4 text-sm">
          <p className="text-muted">Shift this browser&apos;s clock to simulate a phone with the wrong time. Open the same auction in another window to compare: the synced countdown stays identical.</p>
          <div className="flex gap-2">
            {options.map((option) => (
              <button key={option.value} onClick={() => setDevClockSkew(option.value)} className={cn("flex-1 rounded-lg border px-3 py-2 text-sm font-semibold transition", clock.skew === option.value ? "border-brand bg-brand-soft text-brand" : "border-line hover:bg-slate-50")}>{option.label}</button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-win-soft p-3">
              <p className="text-xs font-semibold text-win">Synced countdown (used)</p>
              <p className="text-2xl font-bold tabular text-emerald-900">{auction.status === "live" ? fmt(synced) : "—"}</p>
            </div>
            <div className="rounded-xl bg-live-soft p-3">
              <p className="text-xs font-semibold text-live">Naive (device clock)</p>
              <p className="text-2xl font-bold tabular text-rose-900">{auction.status === "live" ? fmt(naive) : "—"}</p>
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-muted">
            <dt className="flex items-center gap-1"><Clock4 className="h-3 w-3" />Device clock</dt><dd className="text-right tabular">{new Date(clock.deviceNow).toLocaleTimeString()}</dd>
            <dt>Server clock (estimated)</dt><dd className="text-right tabular">{new Date(clock.now).toLocaleTimeString()}</dd>
            <dt>Measured offset</dt><dd className="text-right tabular">{(clock.offset / 1000).toFixed(2)} s</dd>
            <dt>Round trip</dt><dd className="text-right tabular">{Math.round(clock.rtt)} ms</dd>
          </dl>
        </div>
      )}
    </Card>
  );
}
