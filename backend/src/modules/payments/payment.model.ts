import { Schema, model } from "mongoose";

/** One charge attempt for one (auction, bidder). The unique index prevents duplicate charges. */
const paymentSchema = new Schema({
  auctionId: { type: Schema.Types.ObjectId, ref: "Auction", required: true },
  bidderId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  sellerId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  amount: { type: Number, required: true },
  kind: { type: String, enum: ["winner", "second_chance"], required: true },
  provider: { type: String, enum: ["stripe", "simulated"], required: true },
  status: { type: String, enum: ["processing", "succeeded", "failed"], required: true, index: true },
  providerReference: { type: String, default: null, index: true },
  failureReason: { type: String, default: null },
  idempotencyKey: { type: String, required: true },
}, { timestamps: true });
paymentSchema.index({ auctionId: 1, bidderId: 1 }, { unique: true });
export const Payment = model("Payment", paymentSchema);

/** Offer to the next-highest bidder after the winner's payment fails. */
const offerSchema = new Schema({
  auctionId: { type: Schema.Types.ObjectId, ref: "Auction", required: true, index: true },
  bidderId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  amount: { type: Number, required: true },
  rank: { type: Number, required: true },
  status: { type: String, enum: ["pending", "accepted", "declined", "expired", "payment_failed"], default: "pending", index: true },
  expiresAt: { type: Date, required: true },
  respondedAt: { type: Date, default: null },
}, { timestamps: true });
offerSchema.index({ auctionId: 1, bidderId: 1 }, { unique: true });
export const SecondChanceOffer = model("SecondChanceOffer", offerSchema);

/** Audit trail of the settlement workflow, shown to the seller and admin. */
const settlementLogSchema = new Schema({
  auctionId: { type: Schema.Types.ObjectId, ref: "Auction", required: true, index: true },
  step: { type: String, required: true },
  detail: { type: String, required: true },
}, { timestamps: { createdAt: true, updatedAt: false } });
export const SettlementLog = model("SettlementLog", settlementLogSchema);
