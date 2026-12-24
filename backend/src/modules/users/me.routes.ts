import { Router } from "express";
import { Types } from "mongoose";
import { Auction } from "../auctions/auction.model";
import { FULL_FIELDS } from "../auctions/auction.routes";
import { serializeAuction } from "../auctions/auction.serializer";
import { Watchlist } from "../auctions/watchlist.model";
import { requireAuth, requireRole, type AuthRequest } from "../auth/auth.middleware";
import { Bid, BidRequest } from "../bidding/bid.model";
import { MaximumBid } from "../bidding/maximum-bid.model";
import { Payment, SecondChanceOffer } from "../payments/payment.model";
import { env } from "../../config/env";

export const meRouter = Router();
meRouter.use(requireAuth);

/** Every auction the bidder has taken part in, with their own highest bid and private maximum. */
meRouter.get("/bids", requireRole("bidder"), async (request: AuthRequest, response, next) => {
  try {
    const userId = new Types.ObjectId(request.auth!.userId);
    const auctionIds = await BidRequest.find({ bidderId: userId, outcome: "accepted" }).distinct("auctionId");
    const [auctions, myBids, maxima] = await Promise.all([
      Auction.find({ _id: { $in: auctionIds } }).select(FULL_FIELDS).sort({ endTime: -1 }).limit(100).lean(),
      Bid.aggregate<{ _id: Types.ObjectId; highest: number; count: number }>([
        { $match: { bidderId: userId, auctionId: { $in: auctionIds }, status: "accepted" } },
        { $group: { _id: "$auctionId", highest: { $max: "$amount" }, count: { $sum: 1 } } },
      ]),
      MaximumBid.find({ bidderId: userId, auctionId: { $in: auctionIds }, active: true }).select("+maximumAmount").lean(),
    ]);
    const highest = new Map(myBids.map((row) => [row._id.toString(), row]));
    const maxOf = new Map(maxima.map((row) => [row.auctionId.toString(), row.maximumAmount]));
    response.json({ items: auctions.map((auction) => ({
      auction: serializeAuction(auction, { viewerId: request.auth!.userId }),
      myHighestBid: highest.get(auction._id.toString())?.highest ?? null,
      myBidCount: highest.get(auction._id.toString())?.count ?? 0,
      myMaximum: maxOf.get(auction._id.toString()) ?? null,
    })) });
  } catch (error) { next(error); }
});

meRouter.get("/won", requireRole("bidder"), async (request: AuthRequest, response, next) => {
  try {
    const userId = request.auth!.userId;
    // Keep a declined winner's record visible even after a second-chance buyer becomes the final winner.
    const paidOrFailedAuctionIds = await Payment.find({ bidderId: userId }).distinct("auctionId");
    const auctions = await Auction.find({
      status: "ended",
      $or: [{ winnerId: userId }, { _id: { $in: paidOrFailedAuctionIds } }],
    }).select(FULL_FIELDS).sort({ endTime: -1 }).limit(100).lean();
    const payments = await Payment.find({ bidderId: userId, auctionId: { $in: auctions.map((a) => a._id) } }).lean();
    const paymentOf = new Map(payments.map((p) => [p.auctionId.toString(), p]));
    response.json({ items: auctions.map((auction) => {
      const payment = paymentOf.get(auction._id.toString());
      return { auction: serializeAuction(auction, { viewerId: userId }), payment: payment ? { status: payment.status, amount: payment.amount, provider: payment.provider, failureReason: payment.failureReason, kind: payment.kind } : null };
    }) });
  } catch (error) { next(error); }
});

meRouter.get("/watchlist", async (request: AuthRequest, response, next) => {
  try {
    const entries = await Watchlist.find({ userId: request.auth!.userId }).sort({ createdAt: -1 }).lean();
    const auctions = await Auction.find({ _id: { $in: entries.map((e) => e.auctionId) } }).select(FULL_FIELDS).lean();
    response.json({ auctions: auctions.map((auction) => serializeAuction(auction, { viewerId: request.auth!.userId })), ids: entries.map((e) => e.auctionId.toString()) });
  } catch (error) { next(error); }
});

meRouter.post("/watchlist/:auctionId", async (request: AuthRequest, response, next) => {
  try {
    const { auctionId } = request.params;
    if (!Types.ObjectId.isValid(String(auctionId)) || !(await Auction.exists({ _id: auctionId }))) { response.status(404).json({ error: "Auction not found" }); return; }
    await Watchlist.updateOne({ userId: request.auth!.userId, auctionId }, { $setOnInsert: { userId: request.auth!.userId, auctionId } }, { upsert: true });
    response.status(201).json({ watched: true });
  } catch (error) { next(error); }
});

meRouter.delete("/watchlist/:auctionId", async (request: AuthRequest, response, next) => {
  try {
    await Watchlist.deleteOne({ userId: request.auth!.userId, auctionId: request.params.auctionId });
    response.json({ watched: false });
  } catch (error) { next(error); }
});

/** Seller dashboard: own auctions with reserve, results, settlement and payout. */
meRouter.get("/selling", requireRole("seller"), async (request: AuthRequest, response, next) => {
  try {
    const auctions = await Auction.find({ sellerId: request.auth!.userId }).select(FULL_FIELDS).sort({ createdAt: -1 }).limit(100).lean();
    const pendingOffers = await SecondChanceOffer.find({ auctionId: { $in: auctions.map((a) => a._id) }, status: "pending" }).distinct("auctionId");
    const fee = env.settlement.platformFeePercent;
    response.json({
      platformFeePercent: fee,
      items: auctions.map((auction) => ({
        ...serializeAuction(auction, { viewerId: request.auth!.userId, privileged: true }),
        payout: auction.settlementStatus === "paid" && auction.finalPrice ? { gross: auction.finalPrice, fee: Math.round(auction.finalPrice * fee) / 100, net: auction.finalPrice - Math.round(auction.finalPrice * fee) / 100 } : null,
        hasPendingOffer: pendingOffers.some((id) => id.toString() === auction._id.toString()),
      })),
    });
  } catch (error) { next(error); }
});
