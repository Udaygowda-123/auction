import { Types } from "mongoose";
import { Auction } from "../auctions/auction.model";
import { Bid } from "../bidding/bid.model";
import { User } from "../users/user.model";
import { FraudAlert } from "./fraud-alert.model";
import { evaluateAuction, type BidderInput, type FraudFinding } from "./fraud-rules";

/**
 * Gather the context the rules need from the database (bids, participants' recent history,
 * registration IP relationships), evaluate, and upsert one alert per (auction, user).
 */
export async function scanAuctionForFraud(auctionId: string): Promise<FraudFinding[]> {
  if (!Types.ObjectId.isValid(auctionId)) return [];
  const auction = await Auction.findById(auctionId).select("sellerId startTime endTime status winnerId startingPrice isSimulation +winnerId").lean();
  if (!auction) return [];
  const bids = await Bid.find({ auctionId: auction._id, status: "accepted" }).sort({ seq: 1, bidType: -1 }).lean();
  if (!bids.length) return [];

  const participantIds = [...new Set(bids.map((bid) => bid.bidderId.toString()))];
  const users = await User.find({ _id: { $in: [...participantIds, auction.sellerId] } }).select("+signupIp").lean();
  const ipOf = new Map(users.map((user) => [user._id.toString(), user.signupIp ?? null]));
  const sellerIp = ipOf.get(auction.sellerId.toString()) ?? null;

  // Recent history for every participant: which auctions they bid in, whose they were, who won.
  const since = new Date(Date.now() - 60 * 24 * 3600 * 1_000);
  const history = await Bid.aggregate<{ _id: { bidder: Types.ObjectId; auction: Types.ObjectId } }>([
    { $match: { bidderId: { $in: participantIds.map((id) => new Types.ObjectId(id)) }, status: "accepted", ...(auction.isSimulation ? {} : { createdAt: { $gte: since } }) } },
    { $group: { _id: { bidder: "$bidderId", auction: "$auctionId" } } },
  ]);
  const historyAuctionIds = [...new Set(history.map((row) => row._id.auction.toString()))];
  const historyAuctions = await Auction.find({ _id: { $in: historyAuctionIds } }).select("sellerId status +winnerId").lean();
  const auctionInfo = new Map(historyAuctions.map((item) => [item._id.toString(), item]));

  const bidders = new Map<string, BidderInput>();
  for (const userId of participantIds) {
    const mine = history.filter((row) => row._id.bidder.toString() === userId).map((row) => auctionInfo.get(row._id.auction.toString())).filter(Boolean);
    const withSeller = mine.filter((item) => item!.sellerId.toString() === auction.sellerId.toString());
    const endedWithSeller = withSeller.filter((item) => item!.status === "ended");
    const ip = ipOf.get(userId) ?? null;
    bidders.set(userId, {
      userId,
      sharesSignupIpWithSeller: ip !== null && ip === sellerIp,
      linkedParticipants: participantIds.filter((other) => other !== userId && ip !== null && ipOf.get(other) === ip),
      auctionsTotal: mine.length,
      auctionsWithSeller: withSeller.length,
      endedAuctionsWithSeller: endedWithSeller.length,
      winsWithSeller: endedWithSeller.filter((item) => item!.winnerId?.toString() === userId).length,
    });
  }

  const findings = evaluateAuction({
    auctionId,
    sellerId: auction.sellerId.toString(),
    startTime: auction.startTime,
    endTime: auction.endTime,
    ended: auction.status === "ended",
    winnerId: auction.winnerId?.toString() ?? null,
    startingPrice: auction.startingPrice,
    bids: bids.map((bid) => ({ bidderId: bid.bidderId.toString(), amount: bid.amount, bidType: bid.bidType, createdAt: bid.createdAt })),
  }, bidders);

  const now = new Date();
  for (const finding of findings) {
    const fields = { category: finding.category, riskScore: finding.riskScore, signals: finding.signals, explanation: finding.explanation };
    const existing = await FraudAlert.findOne({ auctionId: auction._id, userId: finding.userId }).select("reviewStatus").lean();
    if (!existing) {
      try {
        await FraudAlert.create({ auctionId: auction._id, userId: finding.userId, ...fields, detectedAt: now, isSimulation: auction.isSimulation });
      } catch (error) {
        // Another instance created it concurrently; that is fine.
        if (!(error && typeof error === "object" && "code" in error && (error as { code: unknown }).code === 11000)) throw error;
      }
    } else if (existing.reviewStatus === "pending") {
      // Refresh evidence only while the alert is awaiting review; never reopen a reviewed alert.
      await FraudAlert.updateOne({ _id: existing._id, reviewStatus: "pending" }, { $set: fields });
    }
  }
  return findings;
}
