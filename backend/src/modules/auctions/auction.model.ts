import { Schema, model, type InferSchemaType } from "mongoose";

const auctionSchema = new Schema({
  sellerId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  description: { type: String, required: true, trim: true, maxlength: 10_000 },
  category: { type: String, required: true, trim: true, maxlength: 80 },
  condition: { type: String, default: "", maxlength: 240 },
  images: { type: [String], default: [] },
  startingPrice: { type: Number, required: true, min: 1 },
  currentPrice: { type: Number, required: true, min: 0 },
  /** Confidential. Never serialised to bidders; only reserveMet is public. */
  reservePrice: { type: Number, min: 0, default: null, select: false },
  status: { type: String, enum: ["scheduled", "live", "ended", "cancelled"], required: true, index: true },
  startTime: { type: Date, required: true },
  endTime: { type: Date, required: true },
  extensionCount: { type: Number, default: 0, min: 0 },
  maximumExtensions: { type: Number, default: 5, min: 0 },
  /** Confidential identity of the current leader; the public sees a pseudonymous label. */
  highestBidderId: { type: Schema.Types.ObjectId, ref: "User", default: null, select: false },
  bidCount: { type: Number, default: 0 },
  /** Optimistic-concurrency fence. Every state change increments it; events carry it as `seq`. */
  version: { type: Number, default: 0, min: 0 },
  resultStatus: { type: String, enum: ["pending", "sold", "unsold", "cancelled"], default: "pending" },
  winnerId: { type: Schema.Types.ObjectId, ref: "User", default: null, select: false },
  finalPrice: { type: Number, default: null },
  closedAt: { type: Date, default: null },
  closedBy: { type: String, default: null },
  settlementStatus: {
    type: String,
    enum: ["not_applicable", "pending", "processing", "offered", "paid", "failed"],
    default: "not_applicable",
    index: true,
  },
  aiGenerated: { type: Boolean, default: false },
  relistedFrom: { type: Schema.Types.ObjectId, ref: "Auction", default: null },
  isSimulation: { type: Boolean, default: false, index: true },
  cancelReason: { type: String, default: null },
}, { timestamps: true });

auctionSchema.index({ status: 1, startTime: 1 });
auctionSchema.index({ status: 1, endTime: 1 });

export type AuctionDocument = InferSchemaType<typeof auctionSchema>;
export const Auction = model("Auction", auctionSchema);
