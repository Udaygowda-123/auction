import mongoose from "mongoose";
import { env } from "../../config/env";
import { getRedis } from "../../config/redis";
import { enqueue } from "../../jobs/queue";
import { announce } from "../ai/auctioneer.service";
import { withAuctionLock } from "../bidding/auction-lock";
import { scanAuctionForFraud } from "../fraud/fraud.service";
import { bidderLabel } from "../users/user.model";
import { Auction } from "./auction.model";
import { kickOutbox, recordEvent } from "./auction.events";
import { reserveMet } from "./auction.rules";

const TXN_OPTIONS = { readConcern: { level: "snapshot" as const }, writeConcern: { w: "majority" as const }, readPreference: "primary" as const };

/** Scheduled -> live, exactly once (conditional update + version fence inside a transaction). */
export async function startAuction(auctionId: string): Promise<boolean> {
  const session = await mongoose.startSession();
  let started = false;
  try {
    await session.withTransaction(async () => {
      const now = new Date();
      const auction = await Auction.findOneAndUpdate(
        { _id: auctionId, status: "scheduled", startTime: { $lte: now }, endTime: { $gt: now } },
        { $set: { status: "live" }, $inc: { version: 1 } },
        { new: true, session },
      );
      if (!auction) return;
      await recordEvent(session, auction._id, "auction.started", auction.version, {
        auctionId: auction.id, title: auction.title, status: "live", currentPrice: auction.currentPrice,
        startTime: auction.startTime, endTime: auction.endTime, serverTime: now,
      });
      started = true;
    }, TXN_OPTIONS);
  } finally { await session.endSession(); }
  if (started) kickOutbox();
  return started;
}

/**
 * Close an auction whose end time has passed. Takes the same per-auction lock as bidding, and the
 * update is conditioned on `version` and `endTime <= now`, so a bid and the closure can never both
 * win, and two instances can never both close it: exactly one auction.closed event is recorded.
 */
export async function closeAuction(auctionId: string): Promise<"sold" | "unsold" | null> {
  const result = await withAuctionLock(auctionId, async () => {
    const session = await mongoose.startSession();
    let outcome: { status: "sold" | "unsold"; winnerId: string | null } | null = null;
    try {
      await session.withTransaction(async () => {
        outcome = null;
        const now = new Date();
        const auction = await Auction.findById(auctionId).select("+highestBidderId +reservePrice").session(session);
        if (!auction || !["scheduled", "live"].includes(auction.status) || auction.endTime > now) return;
        const hasLeader = auction.highestBidderId != null;
        const sold = hasLeader && reserveMet(auction.currentPrice, auction.reservePrice, true);
        const winnerId = sold ? auction.highestBidderId! : null;
        const updated = await Auction.findOneAndUpdate(
          { _id: auction._id, version: auction.version, status: auction.status, endTime: { $lte: now } },
          {
            $set: {
              status: "ended", resultStatus: sold ? "sold" : "unsold", winnerId, finalPrice: sold ? auction.currentPrice : null,
              closedAt: now, closedBy: env.instanceId, settlementStatus: sold ? "pending" : "not_applicable",
            },
            $inc: { version: 1 },
          },
          { new: true, session },
        );
        if (!updated) return;
        await recordEvent(session, auction._id, "auction.closed", updated.version, {
          auctionId: auction.id, title: auction.title, status: "ended", resultStatus: updated.resultStatus,
          currentPrice: updated.currentPrice, finalPrice: updated.finalPrice, bidCount: updated.bidCount,
          reserveMet: hasLeader && reserveMet(updated.currentPrice, auction.reservePrice, true),
          winnerLabel: winnerId ? bidderLabel(winnerId) : null, endTime: updated.endTime, serverTime: now,
        });
        outcome = { status: sold ? "sold" : "unsold", winnerId: winnerId?.toString() ?? null };
      }, TXN_OPTIONS);
    } finally { await session.endSession(); }
    return outcome as { status: "sold" | "unsold"; winnerId: string | null } | null;
  });
  if (!result) return null;
  kickOutbox();
  // Post-auction automation runs in the worker. The deterministic jobId makes this exactly-once.
  await enqueue("auction-closed", { auctionId }, { jobId: `auction-closed-${auctionId}` }).catch((error) => console.error("Enqueue failed; recovery sweep will retry", error));
  void scanAuctionForFraud(auctionId).catch((error) => console.error("Fraud scan failed", error));
  return result.status;
}

async function announceClosingPhases() {
  const now = Date.now();
  const closing = await Auction.find({ status: "live", isSimulation: false, endTime: { $gt: new Date(now), $lte: new Date(now + 20_500) } })
    .select("title currentPrice endTime version bidCount").lean();
  for (const auction of closing) {
    if (auction.bidCount === 0) continue;
    const remaining = auction.endTime.getTime() - now;
    const phase = remaining <= 10_500 ? "going_twice" : "going_once";
    // One announcement per phase per price (version), across both instances.
    const fresh = await getRedis().set(`auctioneer:phase:${auction._id}:${auction.version}:${phase}`, "1", "EX", 300, "NX");
    if (fresh !== "OK") continue;
    await announce(auction._id.toString(), auction.version, { kind: phase, title: auction.title, price: auction.currentPrice });
  }
}

async function scanLiveAuctionsForFraud() {
  const live = await Auction.find({ status: "live", isSimulation: false, bidCount: { $gt: 3 } }).select("_id").limit(50).lean();
  for (const auction of live) await scanAuctionForFraud(auction._id.toString());
}

/**
 * Runs on both API instances. A Redis lease elects one active ticker to avoid duplicate work;
 * correctness does not depend on it because every transition is conditional and idempotent.
 */
export function startAuctionLifecycle() {
  let active = true;
  let running = false;
  let ticks = 0;
  const redis = getRedis();
  const leaseKey = "lifecycle:leader";

  async function isLeader(): Promise<boolean> {
    const acquired = await redis.set(leaseKey, env.instanceId, "PX", 4_000, "NX");
    if (acquired === "OK") return true;
    if ((await redis.get(leaseKey)) === env.instanceId) { await redis.pexpire(leaseKey, 4_000); return true; }
    return false;
  }

  async function tick() {
    if (!active || running) return;
    running = true;
    try {
      if (!(await isLeader())) return;
      ticks += 1;
      const now = new Date();
      const due = await Auction.find({ status: "scheduled", startTime: { $lte: now }, endTime: { $gt: now } }).select("_id").limit(50).lean();
      for (const item of due) await startAuction(item._id.toString());
      const expired = await Auction.find({ status: { $in: ["scheduled", "live"] }, endTime: { $lte: now } }).select("_id").sort({ endTime: 1 }).limit(50).lean();
      for (const item of expired) await closeAuction(item._id.toString());
      await announceClosingPhases();
      if (ticks % 20 === 0) await scanLiveAuctionsForFraud();
    } catch (error) {
      console.error("Auction lifecycle tick failed", error);
    } finally { running = false; }
  }

  const timer = setInterval(() => { void tick(); }, 500);
  timer.unref();
  void tick();
  return () => { active = false; clearInterval(timer); };
}
