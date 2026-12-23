import { randomUUID } from "node:crypto";
import { Router, type Response } from "express";
import mongoose, { Types } from "mongoose";
import { z } from "zod";
import { env } from "../../config/env";
import { AuctioneerMessage } from "../ai/auctioneer.service";
import { optionalAuth, requireAuth, requireRole, type AuthRequest } from "../auth/auth.middleware";
import { withAuctionLock } from "../bidding/auction-lock";
import { Bid } from "../bidding/bid.model";
import { BidError, submitBid, type BidOutcome } from "../bidding/bidding.service";
import { LockTimeoutError } from "../bidding/auction-lock";
import { MaximumBid } from "../bidding/maximum-bid.model";
import { bidderLabel } from "../users/user.model";
import { Auction } from "./auction.model";
import { kickOutbox, recordEvent } from "./auction.events";
import { serializeAuction } from "./auction.serializer";
import { Watchlist } from "./watchlist.model";

export const auctionRouter = Router();
export const FULL_FIELDS = "+reservePrice +highestBidderId +winnerId";

const imageSchema = z.union([
  z.string().url().max(2_000),
  z.string().max(3_000_000).regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/),
]);

export const listingSchema = z.object({
  title: z.string().trim().min(4).max(160),
  description: z.string().trim().min(10).max(10_000),
  category: z.string().trim().min(2).max(80),
  condition: z.string().trim().max(240).default(""),
  images: z.array(imageSchema).max(4).default([]),
  startingPrice: z.number().int().min(1).max(100_000_000),
  reservePrice: z.number().int().min(1).max(100_000_000).nullable().optional(),
  /** ISO start time; omitted = start now. */
  startTime: z.coerce.date().optional(),
  /** Duration in seconds; defaults to AUCTION_DEFAULT_DURATION_SECONDS (configurable, e.g. 120). */
  durationSeconds: z.number().int().min(30).max(30 * 24 * 3600).optional(),
  maximumExtensions: z.number().int().min(0).max(50).optional(),
  aiGenerated: z.boolean().default(false),
});

export async function createAuction(sellerId: string, input: z.infer<typeof listingSchema>, relistedFrom?: Types.ObjectId) {
  const now = new Date();
  const startTime = input.startTime && input.startTime > now ? input.startTime : now;
  const duration = input.durationSeconds ?? env.auction.defaultDurationSeconds;
  if (input.reservePrice != null && input.reservePrice < input.startingPrice) throw new BidError(422, "bad_reserve", "Reserve price cannot be below the starting price");
  return Auction.create({
    sellerId, title: input.title, description: input.description, category: input.category, condition: input.condition,
    images: input.images, startingPrice: input.startingPrice, currentPrice: input.startingPrice, reservePrice: input.reservePrice ?? null,
    status: startTime <= now ? "live" : "scheduled", startTime, endTime: new Date(startTime.getTime() + duration * 1_000),
    maximumExtensions: input.maximumExtensions ?? env.auction.maxExtensions, aiGenerated: input.aiGenerated, relistedFrom: relistedFrom ?? null,
  });
}

function validId(id: unknown): id is string {
  return typeof id === "string" && Types.ObjectId.isValid(id);
}

auctionRouter.get("/", optionalAuth, async (request: AuthRequest, response, next) => {
  try {
    const query = z.object({
      status: z.enum(["scheduled", "live", "ended", "cancelled", "active"]).default("active"),
      category: z.string().max(80).optional(),
      q: z.string().max(100).optional(),
      limit: z.coerce.number().int().min(1).max(100).default(48),
    }).parse(request.query);
    const filter: Record<string, unknown> = { isSimulation: false };
    filter.status = query.status === "active" ? { $in: ["scheduled", "live"] } : query.status;
    if (query.category) filter.category = query.category;
    if (query.q) filter.title = { $regex: query.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
    const sort: Record<string, 1 | -1> = query.status === "ended" || query.status === "cancelled" ? { endTime: -1 } : query.status === "scheduled" ? { startTime: 1 } : { endTime: 1 };
    const auctions = await Auction.find(filter).select(FULL_FIELDS).sort(sort).limit(query.limit).lean();
    response.json({ auctions: auctions.map((auction) => serializeAuction(auction, { viewerId: request.auth?.userId })), serverTime: new Date() });
  } catch (error) { next(error); }
});

auctionRouter.get("/:auctionId", optionalAuth, async (request: AuthRequest, response, next) => {
  try {
    const { auctionId } = request.params;
    if (!validId(auctionId)) { response.status(404).json({ error: "Auction not found" }); return; }
    const auction = await Auction.findById(auctionId).select(FULL_FIELDS).lean();
    if (!auction || auction.isSimulation) { response.status(404).json({ error: "Auction not found" }); return; }
    const viewerId = request.auth?.userId;
    const privileged = request.auth?.role === "admin" || auction.sellerId.toString() === viewerId;
    let viewer: Record<string, unknown> | null = null;
    if (viewerId) {
      const [maximum, watched] = await Promise.all([
        MaximumBid.findOne({ auctionId, bidderId: viewerId, active: true }).select("+maximumAmount").lean(),
        Watchlist.exists({ userId: viewerId, auctionId }),
      ]);
      // A bidder may see their OWN maximum; nobody else's is ever returned.
      viewer = { myMaximum: maximum?.maximumAmount ?? null, watched: !!watched, bidderLabel: bidderLabel(viewerId), isSeller: auction.sellerId.toString() === viewerId };
    }
    response.json({ auction: serializeAuction(auction, { viewerId, privileged }), viewer });
  } catch (error) { next(error); }
});

auctionRouter.get("/:auctionId/bids", async (request, response, next) => {
  try {
    const { auctionId } = request.params;
    if (!validId(auctionId)) { response.status(404).json({ error: "Auction not found" }); return; }
    const limit = z.coerce.number().int().min(1).max(200).default(50).parse(request.query.limit);
    const bids = await Bid.find({ auctionId, status: "accepted" }).sort({ seq: -1, bidType: 1 }).limit(limit).lean();
    response.json({ bids: bids.map((bid) => ({ id: bid._id.toString(), amount: bid.amount, bidType: bid.bidType, bidderLabel: bidderLabel(bid.bidderId), seq: bid.seq, createdAt: bid.createdAt })) });
  } catch (error) { next(error); }
});

auctionRouter.get("/:auctionId/commentary", async (request, response, next) => {
  try {
    const { auctionId } = request.params;
    if (!validId(auctionId)) { response.status(404).json({ error: "Auction not found" }); return; }
    const messages = await AuctioneerMessage.find({ auctionId }).sort({ createdAt: -1 }).limit(20).lean();
    response.json({ messages: messages.map((m) => ({ id: m._id.toString(), kind: m.kind, text: m.text, source: m.source, seq: m.seq, createdAt: m.createdAt })) });
  } catch (error) { next(error); }
});

auctionRouter.post("/", requireAuth, requireRole("seller"), async (request: AuthRequest, response, next) => {
  try {
    const auction = await createAuction(request.auth!.userId, listingSchema.parse(request.body));
    response.status(201).json({ auction: serializeAuction(auction.toObject(), { viewerId: request.auth!.userId, privileged: true }) });
  } catch (error) {
    if (error instanceof BidError) { response.status(error.status).json({ error: error.message }); return; }
    next(error);
  }
});

auctionRouter.patch("/:auctionId", requireAuth, requireRole("seller"), async (request: AuthRequest, response, next) => {
  try {
    const { auctionId } = request.params;
    if (!validId(auctionId)) { response.status(404).json({ error: "Auction not found" }); return; }
    const input = listingSchema.partial().parse(request.body);
    const auction = await Auction.findOne({ _id: auctionId, sellerId: request.auth!.userId }).select(FULL_FIELDS);
    if (!auction) { response.status(404).json({ error: "Auction not found" }); return; }
    if (auction.status !== "scheduled") { response.status(409).json({ error: "Only scheduled auctions can be edited" }); return; }
    const { durationSeconds, startTime, ...fields } = input;
    Object.assign(auction, fields);
    if (fields.startingPrice) auction.currentPrice = fields.startingPrice;
    if (startTime) {
      const duration = durationSeconds ?? (auction.endTime.getTime() - auction.startTime.getTime()) / 1_000;
      auction.startTime = startTime;
      auction.endTime = new Date(startTime.getTime() + duration * 1_000);
    } else if (durationSeconds) auction.endTime = new Date(auction.startTime.getTime() + durationSeconds * 1_000);
    if (auction.reservePrice != null && auction.reservePrice < auction.startingPrice) { response.status(422).json({ error: "Reserve price cannot be below the starting price" }); return; }
    auction.version += 1;
    await auction.save();
    response.json({ auction: serializeAuction(auction.toObject(), { viewerId: request.auth!.userId, privileged: true }) });
  } catch (error) { next(error); }
});

/** Seller (scheduled or live without bids) or admin (any open auction) can cancel. */
auctionRouter.post("/:auctionId/cancel", requireAuth, requireRole("seller", "admin"), async (request: AuthRequest, response, next) => {
  try {
    const { auctionId } = request.params;
    if (!validId(auctionId)) { response.status(404).json({ error: "Auction not found" }); return; }
    const reason = z.object({ reason: z.string().trim().max(300).default("") }).parse(request.body ?? {}).reason;
    const result = await cancelAuction(auctionId, request.auth!, reason);
    if ("error" in result) { response.status(result.status).json({ error: result.error }); return; }
    response.json({ auction: result.auction });
  } catch (error) { next(error); }
});

export async function cancelAuction(auctionId: string, actor: { userId: string; role: string }, reason: string) {
  return withAuctionLock(auctionId, async () => {
    const session = await mongoose.startSession();
    type Outcome = { status: number; error: string } | { auction: ReturnType<typeof serializeAuction> };
    let outcome = { status: 404, error: "Auction not found" } as Outcome;
    try {
      await session.withTransaction(async () => {
        const auction = await Auction.findById(auctionId).select(FULL_FIELDS).session(session);
        if (!auction) { outcome = { status: 404, error: "Auction not found" }; return; }
        const isAdmin = actor.role === "admin";
        if (!isAdmin && auction.sellerId.toString() !== actor.userId) { outcome = { status: 404, error: "Auction not found" }; return; }
        if (!["scheduled", "live"].includes(auction.status)) { outcome = { status: 409, error: "Only open auctions can be cancelled" }; return; }
        if (!isAdmin && auction.bidCount > 0) { outcome = { status: 409, error: "Auctions with bids can only be cancelled by an admin" }; return; }
        const updated = await Auction.findOneAndUpdate(
          { _id: auction._id, version: auction.version },
          { $set: { status: "cancelled", resultStatus: "cancelled", cancelReason: reason || (isAdmin ? "Cancelled by admin" : "Cancelled by seller"), closedAt: new Date() }, $inc: { version: 1 } },
          { new: true, session },
        ).select(FULL_FIELDS);
        if (!updated) throw new Error("Auction changed during cancellation");
        await recordEvent(session, auction._id, "auction.closed", updated.version, { auctionId, title: updated.title, status: "cancelled", resultStatus: "cancelled", currentPrice: updated.currentPrice, bidCount: updated.bidCount, serverTime: new Date() });
        outcome = { auction: serializeAuction(updated.toObject(), { privileged: true }) };
      });
    } finally { await session.endSession(); }
    kickOutbox();
    return outcome as Outcome;
  });
}

auctionRouter.post("/:auctionId/relist", requireAuth, requireRole("seller"), async (request: AuthRequest, response, next) => {
  try {
    const { auctionId } = request.params;
    if (!validId(auctionId)) { response.status(404).json({ error: "Auction not found" }); return; }
    const original = await Auction.findOne({ _id: auctionId, sellerId: request.auth!.userId }).select(FULL_FIELDS).lean();
    if (!original) { response.status(404).json({ error: "Auction not found" }); return; }
    if (original.status !== "ended" || original.resultStatus === "sold" && original.settlementStatus !== "failed") {
      response.status(409).json({ error: "Only unsold auctions (or sales whose payment failed) can be relisted" }); return;
    }
    const overrides = listingSchema.pick({ startingPrice: true, reservePrice: true, durationSeconds: true, startTime: true }).partial().parse(request.body ?? {});
    const auction = await createAuction(request.auth!.userId, {
      title: original.title, description: original.description, category: original.category, condition: original.condition ?? "",
      images: original.images, startingPrice: overrides.startingPrice ?? original.startingPrice,
      reservePrice: overrides.reservePrice !== undefined ? overrides.reservePrice : original.reservePrice ?? null,
      durationSeconds: overrides.durationSeconds, startTime: overrides.startTime, aiGenerated: original.aiGenerated,
    }, original._id);
    response.status(201).json({ auction: serializeAuction(auction.toObject(), { viewerId: request.auth!.userId, privileged: true }) });
  } catch (error) {
    if (error instanceof BidError) { response.status(error.status).json({ error: error.message }); return; }
    next(error);
  }
});

// ---- Bidding ----------------------------------------------------------------------------------

const amountSchema = z.object({ amount: z.number().int().positive().max(100_000_000) });

function sendOutcome(response: Response, outcome: BidOutcome) {
  response.setHeader("X-Served-By", env.instanceId);
  if (outcome.accepted) response.status(outcome.replayed ? 200 : 201).json({ bid: outcome });
  else response.status(outcome.httpStatus).json({ error: outcome.message, code: outcome.code, bid: outcome });
}

function bidHandler(kind: "manual" | "max") {
  return async (request: AuthRequest, response: Response, next: (error: unknown) => void) => {
    try {
      const { amount } = amountSchema.parse(request.body);
      const outcome = await submitBid({
        auctionId: String(request.params.auctionId),
        bidderId: request.auth!.userId,
        amount,
        kind,
        idempotencyKey: request.header("idempotency-key") ?? randomUUID(),
      });
      sendOutcome(response, outcome);
    } catch (error) {
      response.setHeader("X-Served-By", env.instanceId);
      if (error instanceof BidError) { response.status(error.status).json({ error: error.message, code: error.code }); return; }
      if (error instanceof LockTimeoutError) { response.setHeader("Retry-After", "1"); response.status(503).json({ error: error.message, code: "busy" }); return; }
      next(error);
    }
  };
}

auctionRouter.post("/:auctionId/bids", requireAuth, requireRole("bidder"), bidHandler("manual"));
auctionRouter.post("/:auctionId/max-bid", requireAuth, requireRole("bidder"), bidHandler("max"));
