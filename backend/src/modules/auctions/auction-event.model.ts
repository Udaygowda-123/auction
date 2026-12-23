import { Schema, model } from "mongoose";

export type AuctionEventType = "bid.accepted" | "auction.started" | "auction.closed" | "auction.updated";

/**
 * Transactional outbox. Rows are written in the same MongoDB transaction as the state
 * change they describe, then published to Socket.IO by whichever instance claims them.
 */
const auctionEventSchema = new Schema({
  auctionId: { type: Schema.Types.ObjectId, ref: "Auction", required: true, index: true },
  type: { type: String, enum: ["bid.accepted", "auction.started", "auction.closed", "auction.updated"], required: true },
  seq: { type: Number, required: true },
  payload: { type: Schema.Types.Mixed, required: true },
  dispatchedAt: { type: Date, default: null },
  lockedUntil: { type: Date, default: null },
}, { timestamps: { createdAt: true, updatedAt: false } });

auctionEventSchema.index({ dispatchedAt: 1, lockedUntil: 1, createdAt: 1 });
auctionEventSchema.index({ auctionId: 1, type: 1 });
export const AuctionEvent = model("AuctionEvent", auctionEventSchema);
