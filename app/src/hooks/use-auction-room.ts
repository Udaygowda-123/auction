"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/context/auth-context";
import { api, ApiError } from "@/lib/api";
import { getSocket } from "@/lib/socket";
import type { Auction, AuctioneerLine, BidAcceptedEvent, BidOutcome, PublicBid, Viewer } from "@/lib/types";
import { newIdempotencyKey } from "@/lib/utils";

export interface RoomNotice { tone: "win" | "live" | "warn" | "brand"; text: string; at: number }

/**
 * Live auction room state. REST gives the initial snapshot; Socket.IO events then update it.
 * Events carry the auction version (`seq`); anything older than what we have is ignored, and
 * every (re)connect re-fetches the snapshot so a missed event can never leave the room stale.
 */
export function useAuctionRoom(auctionId: string) {
  const { user } = useAuth();
  const [auction, setAuction] = useState<Auction | null>(null);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [bids, setBids] = useState<PublicBid[]>([]);
  const [lines, setLines] = useState<AuctioneerLine[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [notice, setNotice] = useState<RoomNotice | null>(null);
  const [freshBidId, setFreshBidId] = useState<string | null>(null);
  const seqRef = useRef(-1);
  const wasLeading = useRef<boolean | null>(null);

  const load = useCallback(async () => {
    try {
      const [detail, history, commentary] = await Promise.all([
        api<{ auction: Auction; viewer: Viewer | null }>(`/auctions/${auctionId}`),
        api<{ bids: PublicBid[] }>(`/auctions/${auctionId}/bids?limit=50`),
        api<{ messages: AuctioneerLine[] }>(`/auctions/${auctionId}/commentary`),
      ]);
      seqRef.current = detail.auction.seq;
      setAuction(detail.auction);
      setViewer(detail.viewer);
      setBids(history.bids);
      setLines(commentary.messages);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError && err.status === 404 ? "This auction does not exist." : err instanceof Error ? err.message : "Could not load the auction");
    }
  }, [auctionId]);

  useEffect(() => { void load(); }, [load, user?.id]);

  // Settlement completes after the auction closes. Refresh the authoritative winner/status while
  // the room is open so the original winner sees a decline and the fallback buyer sees their win.
  useEffect(() => {
    if (auction?.status !== "ended") return;
    let active = true;
    const refresh = async () => {
      try {
        const detail = await api<{ auction: Auction; viewer: Viewer | null }>(`/auctions/${auctionId}`);
        if (active) { setAuction(detail.auction); setViewer(detail.viewer); }
      } catch { /* Keep the last known auction state while the API reconnects. */ }
    };
    const timer = window.setInterval(() => { void refresh(); }, 3_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [auction?.status, auctionId]);

  useEffect(() => {
    const socket = getSocket();
    const join = () => { socket.emit("auction:join", auctionId); setConnected(true); void load(); };
    const onDisconnect = () => setConnected(false);
    const onBid = (event: BidAcceptedEvent) => {
      if (event.seq <= seqRef.current) return;
      seqRef.current = event.seq;
      setAuction((current) => current && {
        ...current,
        currentPrice: event.currentPrice,
        minimumNextBid: event.minimumNextBid,
        leaderLabel: event.leaderLabel,
        endTime: event.endTime,
        extensionCount: event.extensionCount,
        reserveMet: event.reserveMet,
        bidCount: event.bidCount,
        seq: event.seq,
      });
      setBids((current) => {
        const known = new Set(current.map((bid) => bid.id));
        const incoming = [...event.bids].reverse().filter((bid) => !known.has(bid.id));
        return [...incoming, ...current].slice(0, 100);
      });
      setFreshBidId(event.bids.at(-1)?.id ?? null);
      if (event.extended) setNotice({ tone: "warn", text: "Late bid! The auction was extended by 30 seconds.", at: Date.now() });
    };
    const onStateChange = () => { void load(); };
    const onLine = (line: AuctioneerLine) => setLines((current) => current.some((l) => l.id === line.id) ? current : [line, ...current].slice(0, 30));

    if (socket.connected) join();
    socket.on("connect", join);
    socket.on("disconnect", onDisconnect);
    socket.on("bid.accepted", onBid);
    socket.on("auction.started", onStateChange);
    socket.on("auction.closed", onStateChange);
    socket.on("auction.updated", onStateChange);
    socket.on("auctioneer", onLine);
    return () => {
      socket.emit("auction:leave", auctionId);
      socket.off("connect", join);
      socket.off("disconnect", onDisconnect);
      socket.off("bid.accepted", onBid);
      socket.off("auction.started", onStateChange);
      socket.off("auction.closed", onStateChange);
      socket.off("auction.updated", onStateChange);
      socket.off("auctioneer", onLine);
    };
  }, [auctionId, load]);

  const isLeading = !!auction && !!viewer && auction.leaderLabel === viewer.bidderLabel;

  // Tell the bidder the moment they lose the lead.
  useEffect(() => {
    if (!auction || !viewer || user?.role !== "bidder") return;
    if (wasLeading.current === true && !isLeading && auction.status === "live") setNotice({ tone: "live", text: "You've been outbid! Place a higher bid to get back in front.", at: Date.now() });
    wasLeading.current = isLeading;
  }, [isLeading, auction, viewer, user?.role]);

  /** Submit a bid with an idempotency key; a network failure is retried once with the SAME key. */
  const placeBid = useCallback(async (amount: number, kind: "manual" | "max"): Promise<BidOutcome> => {
    const key = newIdempotencyKey();
    const path = `/auctions/${auctionId}/${kind === "max" ? "max-bid" : "bids"}`;
    let result: { bid: BidOutcome };
    try {
      result = await api<{ bid: BidOutcome }>(path, { body: { amount }, headers: { "Idempotency-Key": key } });
    } catch (err) {
      if (err instanceof ApiError && (err.status === 0 || err.status === 503)) {
        result = await api<{ bid: BidOutcome }>(path, { body: { amount }, headers: { "Idempotency-Key": key } });
      } else throw err;
    }
    const outcome = result.bid;
    if (kind === "max") setViewer((current) => current && { ...current, myMaximum: amount });
    setNotice({ tone: outcome.leading ? "win" : "live", text: outcome.message, at: Date.now() });
    if (outcome.leading) wasLeading.current = true;
    return outcome;
  }, [auctionId]);

  return { auction, viewer, bids, lines, error, connected, notice, setNotice, freshBidId, isLeading, placeBid, reload: load };
}
