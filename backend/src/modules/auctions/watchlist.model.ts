import { Schema, model } from "mongoose";

const watchlistSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  auctionId: { type: Schema.Types.ObjectId, ref: "Auction", required: true },
}, { timestamps: { createdAt: true, updatedAt: false } });

watchlistSchema.index({ userId: 1, auctionId: 1 }, { unique: true });
export const Watchlist = model("Watchlist", watchlistSchema);
