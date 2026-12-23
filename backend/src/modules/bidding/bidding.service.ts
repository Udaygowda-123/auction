import mongoose, { Types } from "mongoose";
import { env } from "../../config/env";
import { Auction } from "../auctions/auction.model";
import { kickOutbox, recordEvent } from "../auctions/auction.events";
import { minimumBid, reserveMet } from "../auctions/auction.rules";
import { User, bidderLabel } from "../users/user.model";
import { withAuctionLock } from "./auction-lock";
import { Bid, BidRequest } from "./bid.model";
import { applyBid, type EngineState } from "./bid-engine";
import { MaximumBid } from "./maximum-bid.model";

export class BidError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}

class VersionConflict extends Error {}

export interface BidOutcome {
  accepted: boolean;
  httpStatus: number;
  code: string;
  message: string;
  auctionId: string;
  kind: "manual" | "max";
  amount: number;
  currentPrice: number;
  minimumNextBid: number;
  endTime: string;
  leading: boolean;
  extended: boolean;
  reserveMet: boolean;
  bidIds: string[];
  seq: number;
  replayed: boolean;
  servedBy: string;
}

export interface SubmitBidInput {
  auctionId: string;
  bidderId: string;
  amount: number;
  kind: "manual" | "max";
  idempotencyKey: string;
}

const TXN_OPTIONS = { readConcern: { level: "snapshot" as const }, writeConcern: { w: "majority" as const }, readPreference: "primary" as const };

function replay(stored: { auctionId: Types.ObjectId; response: unknown }, auctionId: string): BidOutcome {
  if (stored.auctionId.toString() !== auctionId) throw new BidError(422, "key_reused", "This idempotency key was already used for a different auction");
  return { ...(stored.response as BidOutcome), replayed: true };
}

/**
 * Submit a manual bid or a maximum (proxy) bid.
 *
 * Correctness under concurrency, across both backend instances:
 *  1. Idempotency: the (bidder, key) pair is unique; a retry returns the stored outcome.
 *  2. A Redis per-auction lock serialises evaluation, so the engine sees a consistent state.
 *  3. A MongoDB transaction commits the auction update, bid rows, private maximum, the outbox
 *     event and the request log atomically; the auction update is fenced by `version`.
 *  Every request ends with a definite accepted/rejected outcome that is persisted.
 */
export async function submitBid(input: SubmitBidInput): Promise<BidOutcome> {
  if (!Types.ObjectId.isValid(input.auctionId) || !Types.ObjectId.isValid(input.bidderId)) throw new BidError(404, "not_found", "Auction not found");
  if (!input.idempotencyKey || input.idempotencyKey.length > 160) throw new BidError(400, "bad_key", "A valid Idempotency-Key is required");

  const prior = await BidRequest.findOne({ bidderId: input.bidderId, idempotencyKey: input.idempotencyKey }).lean();
  if (prior) return replay(prior, input.auctionId);

  try {
    const outcome = await withAuctionLock(input.auctionId, async () => {
      for (let attempt = 1; ; attempt += 1) {
        try {
          return await evaluateInTransaction(input);
        } catch (error) {
          if (error instanceof VersionConflict && attempt < 3) continue;
          throw error;
        }
      }
    });
    if (outcome.accepted) kickOutbox();
    return outcome;
  } catch (error) {
    // Two identical retries raced past the fast path: return whichever committed.
    if (error && typeof error === "object" && "code" in error && (error as { code: unknown }).code === 11000) {
      const stored = await BidRequest.findOne({ bidderId: input.bidderId, idempotencyKey: input.idempotencyKey }).lean();
      if (stored) return replay(stored, input.auctionId);
    }
    throw error;
  }
}

async function evaluateInTransaction(input: SubmitBidInput): Promise<BidOutcome> {
  const session = await mongoose.startSession();
  let outcome: BidOutcome | undefined;
  try {
    await session.withTransaction(async () => {
      outcome = undefined;
      const stored = await BidRequest.findOne({ bidderId: input.bidderId, idempotencyKey: input.idempotencyKey }).session(session).lean();
      if (stored) { outcome = replay(stored, input.auctionId); return; }

      const auction = await Auction.findById(input.auctionId).select("+reservePrice +highestBidderId").session(session);
      if (!auction || auction.isSimulation) throw new BidError(404, "not_found", "Auction not found");
      const now = new Date();
      const hasLeader = auction.highestBidderId != null;
      const base = {
        auctionId: auction.id as string,
        kind: input.kind,
        amount: input.amount,
        currentPrice: auction.currentPrice,
        minimumNextBid: minimumBid(auction.currentPrice, hasLeader),
        endTime: auction.endTime.toISOString(),
        leading: auction.highestBidderId?.toString() === input.bidderId,
        extended: false,
        reserveMet: reserveMet(auction.currentPrice, auction.reservePrice, hasLeader),
        bidIds: [] as string[],
        seq: auction.version,
        replayed: false,
        servedBy: env.instanceId,
      };

      const persistRejection = async (httpStatus: number, code: string, message: string) => {
        outcome = { ...base, accepted: false, httpStatus, code, message };
        await BidRequest.create([{ ...requestFields(input), outcome: "rejected", httpStatus, response: outcome, servedBy: env.instanceId }], { session });
      };

      const bidder = await User.findById(input.bidderId).select("role accountStatus paymentMethod").session(session).lean();
      if (!bidder || bidder.role !== "bidder") return persistRejection(403, "not_bidder", "Only bidder accounts can bid");
      if (bidder.accountStatus !== "active") return persistRejection(403, "suspended", "Your account is suspended");
      if (env.requirePaymentMethod && !bidder.paymentMethod) return persistRejection(402, "payment_method_required", "Save a payment card before bidding");

      const maxima = await MaximumBid.find({ auctionId: auction._id, active: true }).select("+maximumAmount +priority").session(session).lean();
      const state: EngineState = {
        status: auction.status,
        startTime: auction.startTime,
        endTime: auction.endTime,
        startingPrice: auction.startingPrice,
        currentPrice: auction.currentPrice,
        leaderId: auction.highestBidderId?.toString() ?? null,
        reservePrice: auction.reservePrice ?? null,
        extensionCount: auction.extensionCount,
        maximumExtensions: auction.maximumExtensions,
        version: auction.version,
        maxima: maxima.map((m) => ({ bidderId: m.bidderId.toString(), amount: m.maximumAmount, priority: m.priority })),
      };
      const result = applyBid(state, { bidderId: input.bidderId, amount: input.amount, kind: input.kind }, now, {
        extensionWindowSeconds: env.auction.extensionWindowSeconds,
        extensionSeconds: env.auction.extensionSeconds,
      });
      if (!result.ok) return persistRejection(result.status, result.code, result.message);

      const seq = auction.version + 1;
      const updated = await Auction.findOneAndUpdate(
        { _id: auction._id, version: auction.version, status: "live", endTime: { $gt: now } },
        {
          $set: { currentPrice: result.currentPrice, highestBidderId: result.leaderId, endTime: result.endTime, extensionCount: result.extensionCount },
          $inc: { version: 1, bidCount: result.records.length },
        },
        { new: true, session },
      ).select("+reservePrice");
      if (!updated) throw new VersionConflict();

      await MaximumBid.updateOne(
        { auctionId: auction._id, bidderId: input.bidderId },
        { $set: { maximumAmount: result.maximum.amount, priority: result.maximum.priority, active: true } },
        { upsert: true, session },
      );

      const requestId = new Types.ObjectId();
      const bids = result.records.length
        ? await Bid.create(result.records.map((record) => ({
          auctionId: auction._id,
          bidderId: record.bidderId,
          amount: record.amount,
          bidType: record.bidType,
          seq,
          idempotencyKey: record.bidType === "manual" ? input.idempotencyKey : `auto:${input.idempotencyKey}`,
          requestId,
        })), { session, ordered: true })
        : [];

      const isReserveMet = reserveMet(updated.currentPrice, updated.reservePrice, true);
      if (bids.length) {
        await recordEvent(session, auction._id, "bid.accepted", seq, {
          auctionId: auction.id,
          title: auction.title,
          extensionSeconds: env.auction.extensionSeconds,
          bids: bids.map((bid) => ({ id: bid.id, amount: bid.amount, bidType: bid.bidType, bidderLabel: bidderLabel(bid.bidderId), createdAt: bid.createdAt })),
          currentPrice: updated.currentPrice,
          minimumNextBid: minimumBid(updated.currentPrice, true),
          leaderLabel: bidderLabel(result.leaderId),
          endTime: updated.endTime,
          extended: result.extended,
          extensionCount: updated.extensionCount,
          maximumExtensions: updated.maximumExtensions,
          reserveMet: isReserveMet,
          reserveJustMet: isReserveMet && !base.reserveMet && updated.reservePrice != null,
          bidCount: updated.bidCount,
          serverTime: new Date(),
        });
      }

      outcome = {
        ...base,
        accepted: true,
        httpStatus: 201,
        code: result.leading ? "leading" : "outbid",
        message: result.leading
          ? (input.kind === "max" ? "Maximum bid saved. You are the highest bidder." : "Bid accepted. You are the highest bidder.")
          : (input.kind === "max" ? "Maximum bid saved, but another bidder's maximum is higher." : "Bid accepted, but another bidder's maximum outbid you."),
        currentPrice: updated.currentPrice,
        minimumNextBid: minimumBid(updated.currentPrice, true),
        endTime: updated.endTime.toISOString(),
        leading: result.leading,
        extended: result.extended,
        reserveMet: isReserveMet,
        bidIds: bids.map((bid) => bid.id as string),
        seq,
      };
      await BidRequest.create([{ _id: requestId, ...requestFields(input), outcome: "accepted", httpStatus: 201, response: outcome, servedBy: env.instanceId }], { session });
    }, TXN_OPTIONS);
  } finally {
    await session.endSession();
  }
  if (!outcome) throw new Error("Bid transaction finished without an outcome");
  return outcome;
}

function requestFields(input: SubmitBidInput) {
  return { auctionId: input.auctionId, bidderId: input.bidderId, idempotencyKey: input.idempotencyKey, kind: input.kind, amount: input.amount };
}
