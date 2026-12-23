import { Schema, model } from "mongoose";

/** A public, accepted bid in the auction's history (manual bids and automatic proxy bids). */
const bidSchema = new Schema({
  auctionId: { type: Schema.Types.ObjectId, ref: "Auction", required: true },
  bidderId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  amount: { type: Number, required: true, min: 0 },
  bidType: { type: String, enum: ["manual", "auto"], required: true },
  status: { type: String, enum: ["accepted", "cancelled"], default: "accepted", required: true },
  /** Auction version at which this bid was accepted: a total order of bids per auction. */
  seq: { type: Number, required: true },
  /** The request that produced this bid. Several bids can come from one request (manual + proxy response). */
  idempotencyKey: { type: String, required: true, maxlength: 160 },
  requestId: { type: Schema.Types.ObjectId, ref: "BidRequest", default: null },
  cancelledReason: { type: String, default: null },
  isSimulation: { type: Boolean, default: false },
}, { timestamps: { createdAt: true, updatedAt: false } });

bidSchema.index({ auctionId: 1, seq: 1, bidType: 1 }, { unique: true });
bidSchema.index({ auctionId: 1, createdAt: -1 });
export const Bid = model("Bid", bidSchema);

/**
 * Every bid request received (accepted or rejected), keyed by the client's idempotency key.
 * A retried request with the same key returns the stored outcome instead of bidding twice.
 */
const bidRequestSchema = new Schema({
  auctionId: { type: Schema.Types.ObjectId, ref: "Auction", required: true },
  bidderId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  idempotencyKey: { type: String, required: true, maxlength: 160 },
  kind: { type: String, enum: ["manual", "max"], required: true },
  amount: { type: Number, required: true },
  outcome: { type: String, enum: ["accepted", "rejected"], required: true },
  httpStatus: { type: Number, required: true },
  response: { type: Schema.Types.Mixed, required: true },
  servedBy: { type: String, default: null },
}, { timestamps: { createdAt: true, updatedAt: false } });

bidRequestSchema.index({ bidderId: 1, idempotencyKey: 1 }, { unique: true });
bidRequestSchema.index({ auctionId: 1, outcome: 1 });
export const BidRequest = model("BidRequest", bidRequestSchema);
