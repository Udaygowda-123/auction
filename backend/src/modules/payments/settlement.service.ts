import { Types } from "mongoose";
import { env } from "../../config/env";
import { enqueue } from "../../jobs/queue";
import { Auction } from "../auctions/auction.model";
import { Bid } from "../bidding/bid.model";
import { queueEmail } from "../notifications/notification.service";
import { templates } from "../notifications/templates";
import { User } from "../users/user.model";
import { Payment, SecondChanceOffer, SettlementLog } from "./payment.model";
import { charge } from "./payment.provider";

const FULL = "+reservePrice +highestBidderId +winnerId";

async function log(auctionId: Types.ObjectId | string, step: string, detail: string) {
  await SettlementLog.create({ auctionId, step, detail });
  console.log(`[settlement] ${auctionId} ${step}: ${detail}`);
}

/** Worker entry point after an auction closes (exactly once per auction via jobId). */
export async function handleAuctionClosed(auctionId: string) {
  const auction = await Auction.findById(auctionId).select(FULL).lean();
  if (!auction || auction.status !== "ended") return;
  const seller = await User.findById(auction.sellerId).lean();

  if (auction.resultStatus === "sold" && auction.winnerId) {
    const winner = await User.findById(auction.winnerId).lean();
    if (winner) await queueEmail(`winner-${auctionId}`, winner.email, templates.winner({ name: winner.name, title: auction.title, amount: auction.finalPrice!, auctionId }));
    if (seller) await queueEmail(`seller-sold-${auctionId}`, seller.email, templates.sellerSoldPending({ name: seller.name, title: auction.title, amount: auction.finalPrice! }));
    await log(auctionId, "closed", `Sold at $${auction.finalPrice}. Charging the winner.`);
    await enqueue("settle-auction", { auctionId, bidderId: auction.winnerId.toString(), amount: auction.finalPrice, kind: "winner" }, { jobId: `settle-${auctionId}-${auction.winnerId}` });
    return;
  }

  // Unsold: reserve not met or no bids. Suggest a relist with a data-driven starting price.
  const top = await Bid.findOne({ auctionId, status: "accepted" }).sort({ amount: -1 }).lean();
  await log(auctionId, "closed", top ? `Unsold: highest bid $${top.amount} did not meet the reserve.` : "Unsold: no bids.");
  if (seller) await sendRelistSuggestion(auction, seller, top?.amount ?? null, top ? "The reserve price was not met." : "The auction closed without any bids.");
}

async function sendRelistSuggestion(auction: Record<string, any>, seller: { email: string; name: string }, highestBid: number | null, reason: string) {
  const suggestions: string[] = [];
  let suggestedStart = Math.max(10, Math.round((auction.startingPrice * 0.8) / 10) * 10);
  if (highestBid != null && auction.reservePrice) {
    suggestions.push(`The highest bid reached $${highestBid.toLocaleString("en-US")}, ${Math.round((highestBid / auction.reservePrice) * 100)}% of your reserve. Consider lowering the reserve towards that level.`);
    suggestedStart = Math.max(10, Math.round((highestBid * 0.7) / 10) * 10);
  } else {
    suggestions.push("No bids were placed. A lower starting price usually attracts the first bid, which then draws in other bidders.");
  }
  suggestions.push("Add more photos (front, back, close-ups of markings and any wear) and an honest condition report.");
  suggestions.push("Schedule the auction to end in the evening, when more bidders are online.");
  await queueEmail(`relist-${auction._id}`, seller.email, templates.relist({ name: seller.name, title: auction.title, reason, suggestions, suggestedStart, auctionId: auction._id.toString() }));
}

/**
 * Charge one candidate (winner or second-chance buyer). Idempotent: the Payment row is unique per
 * (auction, bidder) and the provider call uses a deterministic idempotency key, so retries of
 * this job can never double-charge.
 */
export async function settleAuction(data: { auctionId: string; bidderId: string; amount: number; kind: "winner" | "second_chance" }) {
  const auction = await Auction.findById(data.auctionId).select(FULL).lean();
  if (!auction || auction.status !== "ended") return;
  if (auction.settlementStatus === "paid" || auction.settlementStatus === "failed") return;

  const bidder = await User.findById(data.bidderId).select("+stripeCustomerId").lean();
  const idempotencyKey = `pay-${data.auctionId}-${data.bidderId}`;
  let payment = await Payment.findOne({ auctionId: data.auctionId, bidderId: data.bidderId });
  if (payment && payment.status !== "processing") return; // already settled for this candidate
  if (!payment) {
    try {
      payment = await Payment.create({
        auctionId: data.auctionId, bidderId: data.bidderId, sellerId: auction.sellerId, amount: data.amount, kind: data.kind,
        provider: bidder?.paymentMethod?.provider ?? "simulated", status: "processing", idempotencyKey,
      });
    } catch (error) {
      if ((error as { code?: number }).code === 11000) return; // another worker took it
      throw error;
    }
  }
  await Auction.updateOne({ _id: auction._id, settlementStatus: { $in: ["pending", "offered"] } }, { $set: { settlementStatus: "processing" } });

  const result = bidder?.paymentMethod
    ? await charge({
      provider: bidder.paymentMethod.provider,
      reference: bidder.paymentMethod.reference,
      customerId: bidder.stripeCustomerId,
      amount: data.amount,
      idempotencyKey,
      description: `Auction ${auction.title}`,
      metadata: { auctionId: data.auctionId, bidderId: data.bidderId },
    })
    : { status: "failed" as const, reference: null, failureReason: "No saved payment card" };

  payment.status = result.status;
  payment.providerReference = result.reference;
  payment.failureReason = result.failureReason ?? null;
  await payment.save();

  if (result.status === "succeeded") {
    await Auction.updateOne({ _id: auction._id }, { $set: { settlementStatus: "paid", resultStatus: "sold", winnerId: data.bidderId, finalPrice: data.amount } });
    await log(auction._id, "paid", `${data.kind === "winner" ? "Winner" : "Second-chance buyer"} charged $${data.amount} (${payment.provider} ${result.reference}).`);
    const seller = await User.findById(auction.sellerId).lean();
    if (bidder) await queueEmail(`invoice-${data.auctionId}`, bidder.email, templates.invoice({ name: bidder.name, title: auction.title, amount: data.amount, auctionId: data.auctionId, paymentRef: result.reference ?? "-", paidAt: new Date(), provider: payment.provider }));
    if (seller) await queueEmail(`payout-${data.auctionId}`, seller.email, templates.payout({ name: seller.name, title: auction.title, amount: data.amount, feePercent: env.settlement.platformFeePercent }));
    return;
  }

  await log(auction._id, "payment_failed", `Charge of $${data.amount} to ${data.kind} failed: ${result.failureReason}`);
  if (bidder) await queueEmail(`payfail-${data.auctionId}-${data.bidderId}`, bidder.email, templates.paymentFailed({ name: bidder.name, title: auction.title, amount: data.amount, reason: result.failureReason ?? "declined" }));
  if (data.kind === "second_chance") await SecondChanceOffer.updateOne({ auctionId: data.auctionId, bidderId: data.bidderId }, { $set: { status: "payment_failed" } });
  await offerToNextBidder(data.auctionId);
}

/**
 * Offer the item to the next-highest eligible bidder: ranked by their highest accepted bid,
 * skipping anyone already charged or offered, suspended accounts, and bids below the reserve.
 */
export async function offerToNextBidder(auctionId: string) {
  const auction = await Auction.findById(auctionId).select(FULL).lean();
  if (!auction || auction.status !== "ended" || auction.settlementStatus === "paid") return;
  const [paid, offered] = await Promise.all([
    Payment.find({ auctionId }).distinct("bidderId"),
    SecondChanceOffer.find({ auctionId }).distinct("bidderId"),
  ]);
  const excluded = new Set([...paid, ...offered].map((id) => id.toString()));
  const ranking = await Bid.aggregate<{ _id: Types.ObjectId; amount: number; firstAt: Date }>([
    { $match: { auctionId: new Types.ObjectId(auctionId), status: "accepted" } },
    { $group: { _id: "$bidderId", amount: { $max: "$amount" }, firstAt: { $min: "$createdAt" } } },
    { $sort: { amount: -1, firstAt: 1 } },
  ]);
  for (const [index, candidate] of ranking.entries()) {
    if (excluded.has(candidate._id.toString())) continue;
    if (auction.reservePrice != null && candidate.amount < auction.reservePrice) break;
    const user = await User.findById(candidate._id).lean();
    if (!user || user.accountStatus !== "active") continue;
    const expiresAt = new Date(Date.now() + env.settlement.offerTtlSeconds * 1_000);
    let offer;
    try {
      offer = await SecondChanceOffer.create({ auctionId, bidderId: candidate._id, amount: candidate.amount, rank: index + 1, expiresAt });
    } catch (error) {
      if ((error as { code?: number }).code === 11000) return; // a concurrent run already offered
      throw error;
    }
    await Auction.updateOne({ _id: auctionId, settlementStatus: { $ne: "paid" } }, { $set: { settlementStatus: "offered" } });
    await log(auctionId, "offered", `Offered to bidder ranked #${index + 1} at their highest bid $${candidate.amount}, expires ${expiresAt.toISOString()}.`);
    await queueEmail(`offer-${offer.id}`, user.email, templates.offer({ name: user.name, title: auction.title, amount: candidate.amount, expiresAt }));
    await enqueue("expire-offer", { offerId: offer.id }, { jobId: `expire-${offer.id}`, delay: env.settlement.offerTtlSeconds * 1_000 });
    return;
  }

  await Auction.updateOne({ _id: auctionId, settlementStatus: { $ne: "paid" } }, { $set: { settlementStatus: "failed" } });
  await log(auctionId, "failed", "No eligible bidder left to offer the item to.");
  const seller = await User.findById(auction.sellerId).lean();
  const top = ranking[0]?.amount ?? null;
  if (seller) await sendRelistSuggestion(auction, seller, top, "The winning payment failed and no other eligible bidder could buy the item.");
}

export async function expireOffer(offerId: string) {
  const offer = await SecondChanceOffer.findOneAndUpdate({ _id: offerId, status: "pending", expiresAt: { $lte: new Date() } }, { $set: { status: "expired", respondedAt: new Date() } }, { new: true });
  if (!offer) return; // already answered
  await log(offer.auctionId, "offer_expired", `Offer to bidder ranked #${offer.rank} expired.`);
  await offerToNextBidder(offer.auctionId.toString());
}
