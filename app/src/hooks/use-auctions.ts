"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { getSocket } from "@/lib/socket";
import type { Auction } from "@/lib/types";

/** Auction list that refreshes itself when any auction changes (marketplace socket room). */
export function useAuctions(query: string) {
  const [auctions, setAuctions] = useState<Auction[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await api<{ auctions: Auction[] }>(`/auctions?${query}`);
      setAuctions(result.auctions);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load auctions");
    }
  }, [query]);

  useEffect(() => {
    void load();
    const socket = getSocket();
    let pending: number | undefined;
    const onUpdate = (event: { auctionId: string; type: string; payload: { currentPrice?: number; endTime?: string; bidCount?: number; leaderLabel?: string; reserveMet?: boolean } }) => {
      if (event.type === "bid.accepted") {
        setAuctions((list) => list?.map((a) => a.id === event.auctionId ? { ...a, currentPrice: event.payload.currentPrice ?? a.currentPrice, endTime: event.payload.endTime ?? a.endTime, bidCount: event.payload.bidCount ?? a.bidCount, reserveMet: event.payload.reserveMet ?? a.reserveMet } : a) ?? null);
      } else {
        window.clearTimeout(pending);
        pending = window.setTimeout(() => { void load(); }, 400);
      }
    };
    const join = () => socket.emit("marketplace:join");
    join();
    socket.on("connect", join);
    socket.on("marketplace:update", onUpdate);
    const timer = window.setInterval(() => { void load(); }, 30_000);
    return () => { socket.off("connect", join); socket.off("marketplace:update", onUpdate); window.clearInterval(timer); window.clearTimeout(pending); };
  }, [load]);

  return { auctions, error, reload: load };
}
