import { Router } from "express";
import { Types } from "mongoose";
import { z } from "zod";
import { Auction } from "../auctions/auction.model";
import { FULL_FIELDS } from "../auctions/auction.routes";
import { serializeAuction } from "../auctions/auction.serializer";
import { AuctionEvent } from "../auctions/auction-event.model";
import { requireAuth, requireRole, type AuthRequest } from "../auth/auth.middleware";
import { cancelBidderInAuction } from "../bidding/bid-cancellation.service";
import { Bid, BidRequest } from "../bidding/bid.model";
import { FraudAlert } from "../fraud/fraud-alert.model";
import { scanAuctionForFraud } from "../fraud/fraud.service";
import { User, bidderLabel } from "../users/user.model";

export const adminRouter = Router();
adminRouter.use(requireAuth, requireRole("admin"));

const validId = (id: unknown): id is string => typeof id === "string" && Types.ObjectId.isValid(id);

adminRouter.get("/overview", async (_request, response, next) => {
  try {
    const real = { isSimulation: false };
    const [liveAuctions, scheduledAuctions, endedAuctions, users, bidsLastHour, pendingAlerts] = await Promise.all([
      Auction.countDocuments({ ...real, status: "live" }),
      Auction.countDocuments({ ...real, status: "scheduled" }),
      Auction.countDocuments({ ...real, status: { $in: ["ended", "cancelled"] } }),
      User.countDocuments({ isSimulation: false }),
      Bid.countDocuments({ isSimulation: { $ne: true }, createdAt: { $gte: new Date(Date.now() - 3_600_000) } }),
      FraudAlert.countDocuments({ reviewStatus: "pending" }),
    ]);
    response.json({ stats: { liveAuctions, scheduledAuctions, endedAuctions, users, bidsLastHour, pendingAlerts } });
  } catch (error) { next(error); }
});

adminRouter.get("/fraud-alerts", async (request, response, next) => {
  try {
    const query = z.object({
      status: z.enum(["pending", "dismissed", "confirmed"]).default("pending"),
      simulation: z.enum(["include", "exclude"]).default("include"),
    }).parse(request.query);
    const alerts = await FraudAlert.find({ reviewStatus: query.status, ...(query.simulation === "exclude" ? { isSimulation: false } : {}) })
      .sort({ riskScore: -1, detectedAt: -1 }).limit(100)
      .populate("userId", "name email accountStatus flaggedSuspicious").populate("auctionId", "title status").lean();
    response.json({ alerts: alerts.map((alert) => ({
      id: alert._id.toString(),
      auction: alert.auctionId ? { id: (alert.auctionId as any)._id.toString(), title: (alert.auctionId as any).title, status: (alert.auctionId as any).status } : null,
      user: alert.userId ? { id: (alert.userId as any)._id.toString(), name: (alert.userId as any).name, email: (alert.userId as any).email, accountStatus: (alert.userId as any).accountStatus, flaggedSuspicious: (alert.userId as any).flaggedSuspicious } : null,
      category: alert.category, riskScore: alert.riskScore, signals: alert.signals, explanation: alert.explanation,
      detectedAt: alert.detectedAt, reviewStatus: alert.reviewStatus, isSimulation: alert.isSimulation,
    })) });
  } catch (error) { next(error); }
});

adminRouter.patch("/fraud-alerts/:alertId", async (request: AuthRequest, response, next) => {
  try {
    const { alertId } = request.params;
    if (!validId(alertId)) { response.status(404).json({ error: "Alert not found" }); return; }
    const { action, note } = z.object({ action: z.enum(["dismiss", "confirm", "confirm_and_suspend"]), note: z.string().max(500).optional() }).parse(request.body);
    const alert = await FraudAlert.findById(alertId);
    if (!alert) { response.status(404).json({ error: "Alert not found" }); return; }
    if (action !== "dismiss") {
      await User.updateOne({ _id: alert.userId, role: { $ne: "admin" } }, { $set: { flaggedSuspicious: true, ...(action === "confirm_and_suspend" ? { accountStatus: "suspended" } : {}) } });
    }
    alert.reviewStatus = action === "dismiss" ? "dismissed" : "confirmed";
    alert.reviewNote = note ?? null;
    alert.reviewedAt = new Date();
    alert.reviewedBy = new Types.ObjectId(request.auth!.userId);
    await alert.save();
    response.json({ ok: true });
  } catch (error) { next(error); }
});

adminRouter.get("/users", async (request, response, next) => {
  try {
    const q = z.string().max(100).default("").parse(request.query.q ?? "");
    const filter: Record<string, unknown> = { isSimulation: false };
    if (q) {
      const pattern = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
      filter.$or = [{ name: pattern }, { email: pattern }];
    }
    const users = await User.find(filter).sort({ isBot: 1, createdAt: 1 }).limit(200).lean();
    response.json({ users: users.map((u) => ({ id: u._id.toString(), name: u.name, email: u.email, role: u.role, accountStatus: u.accountStatus, flaggedSuspicious: u.flaggedSuspicious, isBot: u.isBot, createdAt: u.createdAt })) });
  } catch (error) { next(error); }
});

adminRouter.patch("/users/:userId", async (request, response, next) => {
  try {
    const { userId } = request.params;
    if (!validId(userId)) { response.status(404).json({ error: "User not found" }); return; }
    const { accountStatus } = z.object({ accountStatus: z.enum(["active", "suspended"]) }).parse(request.body);
    const result = await User.updateOne({ _id: userId, role: { $ne: "admin" } }, { $set: { accountStatus } });
    if (!result.matchedCount) { response.status(404).json({ error: "User not found" }); return; }
    response.json({ ok: true });
  } catch (error) { next(error); }
});

adminRouter.get("/auctions", async (_request, response, next) => {
  try {
    const auctions = await Auction.find({ isSimulation: false }).select(FULL_FIELDS).sort({ createdAt: -1 }).limit(200).populate("sellerId", "name").lean();
    response.json({ auctions: auctions.map((a) => ({ ...serializeAuction({ ...a, sellerId: (a.sellerId as any)?._id ?? a.sellerId }, { privileged: true }), sellerName: (a.sellerId as any)?.name ?? "?" })) });
  } catch (error) { next(error); }
});

adminRouter.get("/auctions/:auctionId/bids", async (request, response, next) => {
  try {
    const { auctionId } = request.params;
    if (!validId(auctionId)) { response.status(404).json({ error: "Auction not found" }); return; }
    const auction = await Auction.findById(auctionId).select(FULL_FIELDS).lean();
    if (!auction) { response.status(404).json({ error: "Auction not found" }); return; }
    const [bids, accepted, rejected] = await Promise.all([
      Bid.find({ auctionId }).sort({ seq: -1, bidType: 1 }).limit(300).populate("bidderId", "name email accountStatus").lean(),
      BidRequest.countDocuments({ auctionId, outcome: "accepted" }),
      BidRequest.countDocuments({ auctionId, outcome: "rejected" }),
    ]);
    response.json({
      auction: serializeAuction(auction, { privileged: true }),
      requests: { accepted, rejected },
      bids: bids.map((bid) => {
        const bidder = bid.bidderId as any;
        return {
          id: bid._id.toString(), amount: bid.amount, bidType: bid.bidType, status: bid.status, seq: bid.seq, createdAt: bid.createdAt, cancelledReason: bid.cancelledReason,
          bidder: { id: bidder?._id?.toString(), name: bidder?.name ?? "?", email: bidder?.email ?? "", label: bidderLabel(bidder?._id ?? bid.bidderId), accountStatus: bidder?.accountStatus ?? "active" },
        };
      }),
    });
  } catch (error) { next(error); }
});

adminRouter.post("/bids/:bidId/cancel", async (request, response, next) => {
  try {
    const { reason } = z.object({ reason: z.string().trim().max(300).default("Cancelled by admin") }).parse(request.body ?? {});
    const result = await cancelBidderInAuction(String(request.params.bidId), reason);
    response.json({ ok: true, ...result });
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status) { response.status(status).json({ error: (error as Error).message }); return; }
    next(error);
  }
});

adminRouter.post("/auctions/:auctionId/fraud-scan", async (request, response, next) => {
  try {
    const { auctionId } = request.params;
    if (!validId(auctionId)) { response.status(404).json({ error: "Auction not found" }); return; }
    const findings = await scanAuctionForFraud(auctionId);
    response.json({ findings: findings.length });
  } catch (error) { next(error); }
});

/** Ground truth for the load test: what was actually persisted. */
adminRouter.get("/auctions/:auctionId/audit", async (request, response, next) => {
  try {
    const { auctionId } = request.params;
    if (!validId(auctionId)) { response.status(404).json({ error: "Auction not found" }); return; }
    const auction = await Auction.findById(auctionId).select(FULL_FIELDS).lean();
    if (!auction) { response.status(404).json({ error: "Auction not found" }); return; }
    const [bids, requests, closedEvents, bidEvents] = await Promise.all([
      Bid.find({ auctionId }).sort({ seq: 1, bidType: -1 }).lean(),
      BidRequest.find({ auctionId }).select("bidderId idempotencyKey outcome kind amount servedBy response.bidIds").lean(),
      AuctionEvent.countDocuments({ auctionId, type: "auction.closed" }),
      AuctionEvent.countDocuments({ auctionId, type: "bid.accepted" }),
    ]);
    response.json({
      auction: { id: auctionId, status: auction.status, resultStatus: auction.resultStatus, currentPrice: auction.currentPrice, finalPrice: auction.finalPrice, reservePrice: auction.reservePrice, winnerId: auction.winnerId?.toString() ?? null, highestBidderId: auction.highestBidderId?.toString() ?? null, version: auction.version, bidCount: auction.bidCount, extensionCount: auction.extensionCount, maximumExtensions: auction.maximumExtensions, endTime: auction.endTime, closedBy: auction.closedBy },
      bids: bids.map((b) => ({ id: b._id.toString(), bidderId: b.bidderId.toString(), amount: b.amount, bidType: b.bidType, status: b.status, seq: b.seq, idempotencyKey: b.idempotencyKey })),
      requests: requests.map((r) => ({ bidderId: r.bidderId.toString(), idempotencyKey: r.idempotencyKey, outcome: r.outcome, kind: r.kind, amount: r.amount, servedBy: r.servedBy, bidIds: (r.response as any)?.bidIds ?? [] })),
      events: { closed: closedEvents, bidAccepted: bidEvents },
    });
  } catch (error) { next(error); }
});
