import mongoose, { Types } from "mongoose";
import { Auction } from "../auctions/auction.model";
import { kickOutbox, recordEvent } from "../auctions/auction.events";
import { minimumBid, reserveMet } from "../auctions/auction.rules";
import { bidderLabel } from "../users/user.model";
import { withAuctionLock } from "./auction-lock";
import { Bid } from "./bid.model";
import { recomputeState } from "./bid-engine";
import { MaximumBid } from "./maximum-bid.model";

/**
 * Admin action: invalidate every bid (and the private maximum) of one bidder in a live auction,
 * then recompute price and leader from what remains. Same lock + transaction + version fence as bidding.
 */
export async function cancelBidderInAuction(bidId: string, reason: string) {
  if (!Types.ObjectId.isValid(bidId)) throw Object.assign(new Error("Bid not found"), { status: 404 });
  const target = await Bid.findById(bidId).lean();
  if (!target) throw Object.assign(new Error("Bid not found"), { status: 404 });
  const auctionId = target.auctionId.toString();
  const bidderId = target.bidderId.toString();

  await withAuctionLock(auctionId, async () => {
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const auction = await Auction.findById(auctionId).select("+reservePrice +highestBidderId").session(session);
        if (!auction) throw Object.assign(new Error("Auction not found"), { status: 404 });
        if (auction.status !== "live") throw Object.assign(new Error("Bids can only be cancelled while the auction is live"), { status: 409 });

        const cancelled = await Bid.updateMany({ auctionId, bidderId, status: "accepted" }, { $set: { status: "cancelled", cancelledReason: reason } }, { session });
        await MaximumBid.updateOne({ auctionId, bidderId }, { $set: { active: false } }, { session });

        const maxima = await MaximumBid.find({ auctionId, active: true }).select("+maximumAmount +priority").session(session).lean();
        const remaining = await Bid.find({ auctionId, status: "accepted" }).session(session).lean();
        const highestFirmBid = new Map<string, number>();
        for (const bid of remaining) {
          const key = bid.bidderId.toString();
          highestFirmBid.set(key, Math.max(highestFirmBid.get(key) ?? 0, bid.amount));
        }
        const next = recomputeState({
          startingPrice: auction.startingPrice,
          reservePrice: auction.reservePrice ?? null,
          maxima: maxima.map((m) => ({ bidderId: m.bidderId.toString(), amount: m.maximumAmount, priority: m.priority })),
          highestFirmBid,
        });
        const seq = auction.version + 1;
        let addedBid = 0;
        const newBids = [];
        if (next.leaderId && (highestFirmBid.get(next.leaderId) ?? -1) !== next.currentPrice) {
          const [bid] = await Bid.create([{ auctionId, bidderId: next.leaderId, amount: next.currentPrice, bidType: "auto", seq, idempotencyKey: `recompute:${auctionId}:${seq}` }], { session });
          newBids.push(bid!);
          addedBid = 1;
        }
        const updated = await Auction.findOneAndUpdate(
          { _id: auction._id, version: auction.version },
          { $set: { currentPrice: next.currentPrice, highestBidderId: next.leaderId }, $inc: { version: 1, bidCount: addedBid - cancelled.modifiedCount } },
          { new: true, session },
        ).select("+reservePrice");
        if (!updated) throw new Error("Auction changed during cancellation; retry");
        await recordEvent(session, auction._id, "auction.updated", seq, {
          auctionId, title: updated.title, reason: "bids_cancelled", currentPrice: updated.currentPrice,
          minimumNextBid: minimumBid(updated.currentPrice, next.leaderId !== null),
          leaderLabel: next.leaderId ? bidderLabel(next.leaderId) : null,
          reserveMet: reserveMet(updated.currentPrice, updated.reservePrice, next.leaderId !== null),
          bidCount: updated.bidCount, endTime: updated.endTime, serverTime: new Date(),
          bids: newBids.map((b) => ({ id: b.id, amount: b.amount, bidType: b.bidType, bidderLabel: bidderLabel(b.bidderId), createdAt: b.createdAt })),
        });
      });
    } finally { await session.endSession(); }
  });
  kickOutbox();
  return { auctionId, bidderId };
}
