import { Schema, model } from "mongoose";

/**
 * Private maximum (proxy) bids. Stored apart from public bids, and the amount is excluded
 * from default projections so it cannot leak through a careless query.
 */
const maximumBidSchema = new Schema({
  auctionId: { type: Schema.Types.ObjectId, ref: "Auction", required: true },
  bidderId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  maximumAmount: { type: Number, required: true, min: 0, select: false },
  /** Auction version when this maximum amount was set. Lower wins ties ("earlier maximum wins"). */
  priority: { type: Number, required: true, select: false },
  active: { type: Boolean, default: true },
}, { timestamps: true });

maximumBidSchema.index({ auctionId: 1, bidderId: 1 }, { unique: true });
export const MaximumBid = model("MaximumBid", maximumBidSchema);
